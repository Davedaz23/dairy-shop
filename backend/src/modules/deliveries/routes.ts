import { Router } from "express";
import { z } from "zod";
import { db } from "../../database/db.js";
import type { DeliveryStatus } from "../../generated/prisma/client.js";
import { requireStaff } from "../../middleware/auth.js";
import { recordAudit } from "../../utils/audit.js";
import { HttpError, ok } from "../../utils/http.js";
import { clientIp } from "../../utils/ip.js";
import { formatOrderNumber, fromCents, toCents } from "../../utils/money.js";
import { flushPendingNotifications, queueNotification } from "../notifications/service.js";
import { syncOrderPaymentStatus } from "../payments/routes.js";

export const deliveriesRouter = Router();

deliveriesRouter.get("/staff", requireStaff(["deliveries.manage", "orders.manage"]), async (_req, res) => {
  const users = await db.adminUser.findMany({
    where: {
      isActive: true,
      role: {
        permissions: { some: { permission: { code: { in: ["deliveries.own", "deliveries.manage"] } } } },
      },
    },
    select: { id: true, username: true, fullName: true, role: { select: { name: true } } },
    orderBy: { fullName: "asc" },
  });
  res.json(ok(users.map((u) => ({ id: u.id, username: u.username, fullName: u.fullName, role: u.role.name }))));
});

deliveriesRouter.get("/", requireStaff(["deliveries.manage", "deliveries.own", "orders.manage"]), async (req, res) => {
  const staff = res.locals.staff;
  const canManageAll = staff.permissions.includes("deliveries.manage") || staff.permissions.includes("orders.manage");

  const buildingId = typeof req.query.buildingId === "string" && req.query.buildingId
    ? z.string().uuid().parse(req.query.buildingId)
    : undefined;
  const status = typeof req.query.status === "string" && req.query.status
    ? z.enum(["UNASSIGNED", "ASSIGNED", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED", "CANCELLED"]).parse(req.query.status)
    : undefined;

  const rows = await db.delivery.findMany({
    where: {
      ...(buildingId ? { buildingId } : {}),
      ...(status ? { status } : {}),
      ...(!canManageAll ? { assignments: { some: { staffId: staff.id, unassignedAt: null } } } : {}),
    },
    include: {
      order: {
        include: {
          items: true,
          customer: { select: { firstName: true, lastName: true, phone: true, username: true } },
          paymentMethod: { select: { id: true, code: true, name: true } },
        },
      },
      assignments: { where: { unassignedAt: null }, take: 1 },
      history: { orderBy: { changedAt: "asc" } },
    },
    orderBy: [{ buildingId: "asc" }, { order: { createdAt: "desc" } }],
    take: 200,
  });

  const buildings = await db.apartmentBuilding.findMany({ select: { id: true, name: true } });
  const buildingNames = new Map(buildings.map((b) => [b.id, b.name]));
  const staffIds = [...new Set(rows.map((r) => r.assignments[0]?.staffId).filter((x): x is string => Boolean(x)))];
  const staffRows = staffIds.length
    ? await db.adminUser.findMany({ where: { id: { in: staffIds } }, select: { id: true, fullName: true, username: true } })
    : [];
  const staffNames = new Map(staffRows.map((u) => [u.id, u.fullName]));

  const items = rows.map((d) => {
    const activeAssign = d.assignments[0] ?? null;
    const snap = (d.order.addressSnapshot ?? {}) as Record<string, unknown>;
    return {
      id: d.id,
      orderId: d.orderId,
      orderNumber: formatOrderNumber(d.order.orderNumber),
      orderStatus: d.order.status,
      paymentStatus: d.order.paymentStatus,
      paymentMethod: d.order.paymentMethod,
      total: d.order.total.toString(),
      scheduledSlot: d.order.scheduledSlot,
      buildingId: d.buildingId,
      buildingName: String(snap.buildingName ?? buildingNames.get(d.buildingId) ?? "Unknown Building"),
      addressSnapshot: d.order.addressSnapshot,
      customerName: d.order.customer
        ? [d.order.customer.firstName, d.order.customer.lastName].filter(Boolean).join(" ")
        : "Customer",
      customerPhone: String(snap.phone ?? d.order.customer?.phone ?? ""),
      items: d.order.items.map((i) => ({
        productName: i.productName,
        unitLabel: i.unitLabel,
        quantity: i.quantity.toString(),
      })),
      status: d.status,
      deliveredAt: d.deliveredAt?.toISOString() ?? null,
      assignedTo: activeAssign
        ? { id: activeAssign.staffId, fullName: staffNames.get(activeAssign.staffId) ?? "Staff" }
        : null,
      history: d.history.map((h) => ({
        id: h.id,
        previousStatus: h.previousStatus,
        newStatus: h.newStatus,
        note: h.note,
        changedAt: h.changedAt.toISOString(),
      })),
    };
  });

  // Group deliveries by apartment building for multi-order trip planning.
  const groupMap = new Map<string, { buildingId: string; buildingName: string; deliveries: typeof items }>();
  for (const item of items) {
    let g = groupMap.get(item.buildingId);
    if (!g) {
      g = { buildingId: item.buildingId, buildingName: item.buildingName, deliveries: [] };
      groupMap.set(item.buildingId, g);
    }
    g.deliveries.push(item);
  }

  res.json(ok({ deliveries: items, groups: [...groupMap.values()] }));
});

deliveriesRouter.post("/:id/assign", requireStaff("deliveries.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = z.strictObject({ staffId: z.string().uuid(), note: z.string().trim().max(250).optional() }).parse(req.body);

  const assignee = await db.adminUser.findFirst({
    where: { id: body.staffId, isActive: true },
    include: { role: { include: { permissions: { include: { permission: true } } } } },
  });
  if (!assignee) throw new HttpError(404, "NOT_FOUND", "Delivery staff user not found");
  const assigneePerms = assignee.role.permissions.map((p) => p.permission.code);
  if (!assigneePerms.includes("deliveries.own") && !assigneePerms.includes("deliveries.manage")) {
    throw new HttpError(400, "VALIDATION", "Selected user cannot be assigned deliveries");
  }

  const updated = await db.$transaction(async (tx) => {
    const delivery = await tx.delivery.findUnique({ where: { id }, include: { order: true } });
    if (!delivery) throw new HttpError(404, "NOT_FOUND", "Delivery not found");
    if (delivery.status === "DELIVERED" || delivery.status === "CANCELLED") {
      throw new HttpError(409, "INVALID_STATE", `Cannot assign a ${delivery.status.toLowerCase()} delivery`);
    }

    await tx.deliveryAssignment.updateMany({
      where: { deliveryId: id, unassignedAt: null },
      data: { unassignedAt: new Date() },
    });

    await tx.deliveryAssignment.create({
      data: { deliveryId: id, staffId: assignee.id, assignedById: res.locals.staff.id },
    });

    const nextStatus: DeliveryStatus =
      delivery.status === "UNASSIGNED" || delivery.status === "FAILED" ? "ASSIGNED" : delivery.status;

    const row = await tx.delivery.update({ where: { id }, data: { status: nextStatus } });

    if (nextStatus !== delivery.status) {
      await tx.deliveryStatusHistory.create({
        data: {
          deliveryId: id,
          previousStatus: delivery.status,
          newStatus: nextStatus,
          changedById: res.locals.staff.id,
          note: body.note ?? `Assigned to ${assignee.fullName}`,
        },
      });
    }

    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "DELIVERY_ASSIGNED",
      entity: "Delivery",
      entityId: id,
      details: { orderId: delivery.orderId, staffId: assignee.id, staffName: assignee.fullName },
      ip: clientIp(req),
    });

    if (assignee.telegramId !== null) {
      await queueNotification(tx, {
        dedupeKey: `delivery:assign:${id}:${assignee.id}:${Date.now()}`,
        chatId: assignee.telegramId,
        text: `You have been assigned delivery for order ${formatOrderNumber(delivery.order.orderNumber)}.`,
      });
    }

    return row;
  });

  await flushPendingNotifications().catch(() => {});
  res.json(ok({ id: updated.id, status: updated.status, assignedTo: { id: assignee.id, fullName: assignee.fullName } }));
});

const deliveryStatusSchema = z.strictObject({
  status: z.enum(["OUT_FOR_DELIVERY", "DELIVERED", "FAILED"]),
  note: z.string().trim().max(250).optional(),
  cashCollected: z.boolean().optional(),
});

deliveriesRouter.patch("/:id/status", requireStaff(["deliveries.manage", "deliveries.own"]), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = deliveryStatusSchema.parse(req.body);
  const staff = res.locals.staff;
  const canManageAll = staff.permissions.includes("deliveries.manage");

  const result = await db.$transaction(async (tx) => {
    const delivery = await tx.delivery.findUnique({
      where: { id },
      include: {
        order: { include: { customer: true, paymentMethod: true, payments: true } },
        assignments: { where: { unassignedAt: null } },
      },
    });
    if (!delivery) throw new HttpError(404, "NOT_FOUND", "Delivery not found");

    if (!canManageAll && !delivery.assignments.some((a) => a.staffId === staff.id)) {
      throw new HttpError(403, "FORBIDDEN", "You can only update deliveries assigned to you");
    }

    if (delivery.status === "DELIVERED" || delivery.status === "CANCELLED") {
      throw new HttpError(409, "INVALID_TRANSITION", `Delivery is already ${delivery.status}`);
    }

    if (body.status === "OUT_FOR_DELIVERY") {
      if (delivery.order.status !== "PREPARING" && delivery.order.status !== "OUT_FOR_DELIVERY") {
        throw new HttpError(409, "INVALID_TRANSITION", "Order must be in Preparing status before going out for delivery");
      }
      if (delivery.order.status === "PREPARING") {
        await tx.order.update({ where: { id: delivery.orderId }, data: { status: "OUT_FOR_DELIVERY" } });
        await tx.orderStatusHistory.create({
          data: {
            orderId: delivery.orderId,
            previousStatus: "PREPARING",
            newStatus: "OUT_FOR_DELIVERY",
            changedBy: staff.username,
            note: body.note ?? null,
          },
        });
        if (delivery.order.customer) {
          await queueNotification(tx, {
            dedupeKey: `order:status:${delivery.orderId}:OUT_FOR_DELIVERY`,
            chatId: delivery.order.customer.telegramId,
            text: `Order ${formatOrderNumber(delivery.order.orderNumber)} is out for delivery to your apartment.`,
          });
        }
      }
    } else if (body.status === "DELIVERED") {
      if (delivery.order.status !== "OUT_FOR_DELIVERY") {
        throw new HttpError(409, "INVALID_TRANSITION", "Delivery must be Out for Delivery before marking Delivered");
      }
      const now = new Date();
      await tx.order.update({
        where: { id: delivery.orderId },
        data: { status: "DELIVERED", completedAt: now },
      });
      await tx.orderStatusHistory.create({
        data: {
          orderId: delivery.orderId,
          previousStatus: "OUT_FOR_DELIVERY",
          newStatus: "DELIVERED",
          changedBy: staff.username,
          note: body.note ?? null,
        },
      });
      if (body.cashCollected && delivery.order.paymentMethod.code === "CASH") {
        const verifiedPaidCents = delivery.order.payments
          .filter((p) => p.status === "VERIFIED")
          .reduce((acc, p) => acc + (p.kind === "PAYMENT" ? toCents(p.amount) : -toCents(p.amount)), 0);
        const remainingCents = toCents(delivery.order.total) - verifiedPaidCents;
        if (remainingCents > 0) {
          await tx.payment.create({
            data: {
              orderId: delivery.orderId,
              paymentMethodId: delivery.order.paymentMethodId,
              kind: "PAYMENT",
              amount: fromCents(remainingCents),
              status: "VERIFIED",
              verifiedById: staff.id,
              verifiedAt: now,
            },
          });
          await syncOrderPaymentStatus(tx, delivery.orderId);
        }
      }
      if (delivery.order.customer) {
        await queueNotification(tx, {
          dedupeKey: `order:status:${delivery.orderId}:DELIVERED`,
          chatId: delivery.order.customer.telegramId,
          text: `Order ${formatOrderNumber(delivery.order.orderNumber)} has been delivered. Thank you for shopping with us!`,
        });
      }
    }

    const updated = await tx.delivery.update({
      where: { id },
      data: {
        status: body.status,
        ...(body.status === "DELIVERED" ? { deliveredAt: new Date() } : {}),
      },
    });

    await tx.deliveryStatusHistory.create({
      data: {
        deliveryId: id,
        previousStatus: delivery.status,
        newStatus: body.status,
        changedById: staff.id,
        note: body.note ?? null,
      },
    });

    await recordAudit(tx, {
      actorId: staff.id,
      action: "DELIVERY_STATUS_CHANGED",
      entity: "Delivery",
      entityId: id,
      details: { orderId: delivery.orderId, previousStatus: delivery.status, newStatus: body.status, note: body.note },
      ip: clientIp(req),
    });

    return updated;
  });

  await flushPendingNotifications().catch(() => {});
  res.json(ok({ id: result.id, status: result.status, deliveredAt: result.deliveredAt?.toISOString() ?? null }));
});
