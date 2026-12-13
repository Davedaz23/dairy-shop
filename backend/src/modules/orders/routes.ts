import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../database/db.js";
import type { OrderStatus, Prisma } from "../../generated/prisma/client.js";
import { requireCaller, requireCustomer, requireStaff } from "../../middleware/auth.js";
import { recordAudit } from "../../utils/audit.js";
import { HttpError, ok } from "../../utils/http.js";
import { clientIp } from "../../utils/ip.js";
import { formatEtb, formatOrderNumber, formatQty, fromCents, fromMilli, lineTotalCents, toCents, toMilli } from "../../utils/money.js";
import { deductStock, restoreOrderStock } from "../inventory/service.js";
import { flushPendingNotifications, notifyAdmins, queueNotification } from "../notifications/service.js";
import { syncOrderPaymentStatus } from "../payments/routes.js";
import { assertValidOrderTransition } from "./stateMachine.js";

export const ordersRouter = Router();

const inlineAddressSchema = z.strictObject({
  buildingId: z.string().uuid(),
  blockId: z.string().uuid().nullable().optional(),
  floor: z.string().trim().min(1).max(20),
  apartment: z.string().trim().min(1).max(30),
  phone: z.string().trim().min(7).max(25),
  instructions: z.string().trim().max(250).nullable().optional(),
  saveAddress: z.boolean().optional(),
});

const createOrderSchema = z.strictObject({
  idempotencyKey: z.string().trim().min(8).max(80),
  items: z
    .array(
      z.strictObject({
        productId: z.string().uuid(),
        quantity: z.coerce.number().positive().max(10_000),
      }),
    )
    .min(1)
    .max(50),
  fulfillment: z.enum(["PICKUP", "DELIVERY"]),
  addressId: z.string().uuid().optional(),
  address: inlineAddressSchema.optional(),
  scheduledSlot: z.string().trim().max(80).nullable().optional(),
  paymentMethodId: z.string().uuid(),
  paymentReference: z.string().trim().max(120).nullable().optional(),
  note: z.string().trim().max(300).nullable().optional(),
});

const walkInSchema = z.strictObject({
  idempotencyKey: z.string().trim().min(8).max(80).optional(),
  items: z
    .array(
      z.strictObject({
        productId: z.string().uuid(),
        quantity: z.coerce.number().positive().max(10_000),
      }),
    )
    .min(1)
    .max(50),
  paymentMethodId: z.string().uuid(),
  paidAmount: z.coerce.number().min(0).max(10_000_000).optional(),
  paymentReference: z.string().trim().max(120).nullable().optional(),
  note: z.string().trim().max(300).nullable().optional(),
});

const orderInclude = {
  items: true,
  history: { orderBy: { changedAt: "asc" as const } },
  paymentMethod: { select: { id: true, code: true, name: true, requiresVerification: true, instructions: true } },
  payments: {
    include: { paymentMethod: { select: { code: true, name: true } } },
    orderBy: { createdAt: "asc" as const },
  },
  customer: { select: { id: true, firstName: true, lastName: true, username: true, phone: true } },
  delivery: {
    include: {
      assignments: { where: { unassignedAt: null }, take: 1 },
    },
  },
} satisfies Prisma.OrderInclude;

type FullOrder = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

export function serializeOrder(o: FullOrder) {
  return {
    id: o.id,
    orderNumber: formatOrderNumber(o.orderNumber),
    rawOrderNumber: o.orderNumber,
    channel: o.channel,
    fulfillment: o.fulfillment,
    status: o.status,
    paymentStatus: o.paymentStatus,
    subtotal: fromCents(toCents(o.subtotal)),
    deliveryFee: fromCents(toCents(o.deliveryFee)),
    total: fromCents(toCents(o.total)),
    addressSnapshot: o.addressSnapshot,
    scheduledSlot: o.scheduledSlot,
    note: o.note,
    paymentMethod: o.paymentMethod,
    customer: o.customer
      ? {
          id: o.customer.id,
          name: [o.customer.firstName, o.customer.lastName].filter(Boolean).join(" "),
          username: o.customer.username,
          phone: o.customer.phone,
        }
      : null,
    items: o.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      productName: i.productName,
      unitLabel: i.unitLabel,
      categoryName: i.categoryName,
      unitPrice: fromCents(toCents(i.unitPrice)),
      quantity: fromMilli(toMilli(i.quantity)),
      lineTotal: fromCents(toCents(i.lineTotal)),
    })),
    payments: o.payments.map((p) => ({
      id: p.id,
      kind: p.kind,
      amount: fromCents(toCents(p.amount)),
      reference: p.reference,
      status: p.status,
      methodName: p.paymentMethod.name,
      verifiedAt: p.verifiedAt?.toISOString() ?? null,
      createdAt: p.createdAt.toISOString(),
    })),
    history: o.history.map((h) => ({
      id: h.id,
      previousStatus: h.previousStatus,
      newStatus: h.newStatus,
      changedBy: h.changedBy,
      note: h.note,
      changedAt: h.changedAt.toISOString(),
    })),
    delivery: o.delivery
      ? {
          id: o.delivery.id,
          buildingId: o.delivery.buildingId,
          status: o.delivery.status,
          deliveredAt: o.delivery.deliveredAt?.toISOString() ?? null,
          assignedStaffId: o.delivery.assignments[0]?.staffId ?? null,
        }
      : null,
    createdAt: o.createdAt.toISOString(),
    completedAt: o.completedAt?.toISOString() ?? null,
  };
}

function mergeQuantities(items: Array<{ productId: string; quantity: number }>) {
  const map = new Map<string, number>();
  for (const item of items) {
    map.set(item.productId, (map.get(item.productId) ?? 0) + toMilli(item.quantity));
  }
  return [...map.entries()].map(([productId, quantityMilli]) => ({ productId, quantityMilli }));
}

function statusNotificationText(orderNumber: string, status: OrderStatus, fulfillment: string): string | null {
  switch (status) {
    case "CONFIRMED":
      return `Order ${orderNumber} has been confirmed! We are getting your dairy items ready.`;
    case "PREPARING":
      return `Order ${orderNumber} is now being prepared.`;
    case "READY_FOR_PICKUP":
      return `Order ${orderNumber} is ready for pickup at our dairy shop!`;
    case "OUT_FOR_DELIVERY":
      return `Order ${orderNumber} is out for delivery to your apartment.`;
    case "DELIVERED":
      return fulfillment === "PICKUP"
        ? `Order ${orderNumber} has been picked up. Thank you for shopping with us!`
        : `Order ${orderNumber} has been delivered. Thank you for shopping with us!`;
    case "CANCELLED":
      return `Order ${orderNumber} has been cancelled.`;
    default:
      return null;
  }
}

ordersRouter.post("/", requireCustomer, async (req, res) => {
  const body = createOrderSchema.parse(req.body);
  const customerId = res.locals.customerId;

  const existing = await db.order.findUnique({
    where: { idempotencyKey: body.idempotencyKey },
    include: orderInclude,
  });
  if (existing) {
    if (existing.customerId !== customerId) {
      throw new HttpError(409, "CONFLICT", "Idempotency key already used");
    }
    res.json(ok(serializeOrder(existing)));
    return;
  }

  const mergedItems = mergeQuantities(body.items);

  const created = await db.$transaction(async (tx) => {
    const customer = await tx.customer.findUniqueOrThrow({ where: { id: customerId } });
    const paymentMethod = await tx.paymentMethod.findFirst({
      where: { id: body.paymentMethodId, isActive: true },
    });
    if (!paymentMethod) throw new HttpError(400, "VALIDATION", "Selected payment method is not available");

    const products = await tx.product.findMany({
      where: { id: { in: mergedItems.map((i) => i.productId) } },
      include: { category: true, unit: true },
    });
    const byId = new Map(products.map((p) => [p.id, p]));

    let subtotalCents = 0;
    const itemSnapshots: Array<{
      productId: string;
      quantityMilli: number;
      productName: string;
      unitLabel: string;
      categoryName: string;
      unitPrice: string;
      quantity: string;
      lineTotal: string;
    }> = [];

    for (const { productId, quantityMilli } of mergedItems) {
      const p = byId.get(productId);
      if (!p || !p.isActive || !p.isAvailable || !p.category.isActive) {
        throw new HttpError(409, "PRODUCT_UNAVAILABLE", `${p?.name ?? "Product"} is unavailable`);
      }
      if (quantityMilli < toMilli(p.minOrderQuantity)) {
        throw new HttpError(400, "VALIDATION", `Minimum order for ${p.name} is ${p.minOrderQuantity.toString()}`);
      }
      const qtyNum = quantityMilli / 1000;
      const lineCents = lineTotalCents(p.price, qtyNum);
      subtotalCents += lineCents;
      itemSnapshots.push({
        productId: p.id,
        quantityMilli,
        productName: p.name,
        unitLabel: `${formatQty(p.unitSize)} ${p.unit.symbol}`,
        categoryName: p.category.name,
        unitPrice: p.price.toString(),
        quantity: qtyNum.toFixed(3),
        lineTotal: fromCents(lineCents),
      });
    }

    let deliveryFeeCents = 0;
    let buildingId: string | null = null;
    let buildingName: string | null = null;
    let addressSnapshot: Prisma.InputJsonValue | undefined;

    if (body.fulfillment === "DELIVERY") {
      if (body.addressId) {
        const saved = await tx.customerAddress.findFirst({
          where: { id: body.addressId, customerId, isArchived: false },
          include: { building: true, block: true },
        });
        if (!saved) throw new HttpError(404, "NOT_FOUND", "Saved address not found");
        if (!saved.building.isActive || !saved.building.deliveryEnabled) {
          throw new HttpError(400, "VALIDATION", "Delivery is currently unavailable for this building");
        }
        buildingId = saved.building.id;
        buildingName = saved.building.name;
        deliveryFeeCents = toCents(saved.building.deliveryFee);
        addressSnapshot = {
          buildingId: saved.building.id,
          buildingName: saved.building.name,
          blockId: saved.blockId,
          blockName: saved.block?.name ?? null,
          floor: saved.floor,
          apartment: saved.apartment,
          phone: saved.phone,
          instructions: saved.instructions,
        };
      } else if (body.address) {
        const building = await tx.apartmentBuilding.findFirst({
          where: { id: body.address.buildingId, isActive: true, deliveryEnabled: true },
        });
        if (!building) throw new HttpError(400, "VALIDATION", "Delivery is not available for selected building");
        let blockName: string | null = null;
        if (body.address.blockId) {
          const block = await tx.apartmentBlock.findFirst({
            where: { id: body.address.blockId, buildingId: building.id, isActive: true },
          });
          if (!block) throw new HttpError(400, "VALIDATION", "Selected block does not belong to this building");
          blockName = block.name;
        }
        if (body.address.saveAddress !== false) {
          await tx.customerAddress.create({
            data: {
              customerId,
              buildingId: building.id,
              blockId: body.address.blockId ?? null,
              floor: body.address.floor,
              apartment: body.address.apartment,
              phone: body.address.phone,
              instructions: body.address.instructions ?? null,
            },
          });
        }
        buildingId = building.id;
        buildingName = building.name;
        deliveryFeeCents = toCents(building.deliveryFee);
        addressSnapshot = {
          buildingId: building.id,
          buildingName: building.name,
          blockId: body.address.blockId ?? null,
          blockName,
          floor: body.address.floor,
          apartment: body.address.apartment,
          phone: body.address.phone,
          instructions: body.address.instructions ?? null,
        };
      } else {
        throw new HttpError(400, "VALIDATION", "Delivery address is required");
      }
    }

    const totalCents = subtotalCents + deliveryFeeCents;
    const orderId = randomUUID();
    const initialPaymentStatus = paymentMethod.requiresVerification ? "PENDING_VERIFICATION" : "UNPAID";

    const order = await tx.order.create({
      data: {
        id: orderId,
        idempotencyKey: body.idempotencyKey,
        channel: "TELEGRAM",
        fulfillment: body.fulfillment,
        status: "PENDING",
        paymentStatus: initialPaymentStatus,
        customerId,
        paymentMethodId: paymentMethod.id,
        subtotal: fromCents(subtotalCents),
        deliveryFee: fromCents(deliveryFeeCents),
        total: fromCents(totalCents),
        addressSnapshot: addressSnapshot ?? undefined,
        scheduledSlot: body.fulfillment === "DELIVERY" ? (body.scheduledSlot ?? null) : null,
        note: body.note ?? null,
        items: {
          create: itemSnapshots.map((s) => ({
            productId: s.productId,
            productName: s.productName,
            unitLabel: s.unitLabel,
            categoryName: s.categoryName,
            unitPrice: s.unitPrice,
            quantity: s.quantity,
            lineTotal: s.lineTotal,
          })),
        },
        history: {
          create: {
            previousStatus: null,
            newStatus: "PENDING",
            changedBy: customer.firstName,
            note: body.note ?? null,
          },
        },
      },
    });

    for (const item of itemSnapshots) {
      await deductStock(tx, {
        productId: item.productId,
        quantityMilli: item.quantityMilli,
        movementType: "TELEGRAM_ORDER",
        orderId: order.id,
        requireAvailable: true,
      });
    }

    if (paymentMethod.requiresVerification) {
      await tx.payment.create({
        data: {
          orderId: order.id,
          paymentMethodId: paymentMethod.id,
          kind: "PAYMENT",
          amount: fromCents(totalCents),
          reference: body.paymentReference ?? null,
          status: "PENDING_VERIFICATION",
        },
      });
    }

    if (body.fulfillment === "DELIVERY" && buildingId) {
      await tx.delivery.create({
        data: {
          orderId: order.id,
          buildingId,
          status: "UNASSIGNED",
          history: {
            create: {
              previousStatus: null,
              newStatus: "UNASSIGNED",
              changedById: customerId,
            },
          },
        },
      });
    }

    const orderNo = formatOrderNumber(order.orderNumber);
    const itemsLines = itemSnapshots.map((i) => `- ${i.productName} (${i.unitLabel}) x ${formatQty(i.quantity)}`).join("\n");
    const fulfillmentLine =
      body.fulfillment === "PICKUP"
        ? "Pickup: Dairy Shop"
        : `Delivery: ${buildingName}`;

    await queueNotification(tx, {
      dedupeKey: `order:created:${order.id}`,
      chatId: customer.telegramId,
      text:
        `Your order has been received!\n\n` +
        `Order No: ${orderNo}\n\n` +
        `Items:\n${itemsLines}\n\n` +
        `Total: ${formatEtb(fromCents(totalCents))}\n` +
        `${fulfillmentLine}\n` +
        `Status: Pending Confirmation`,
    });

    await notifyAdmins(tx, {
      dedupeKeyPrefix: `admin:new_order:${order.id}`,
      text:
        `New Telegram order ${orderNo}\n` +
        `Customer: ${customer.firstName}\n` +
        `${fulfillmentLine}\n` +
        `Total: ${formatEtb(fromCents(totalCents))}\n` +
        `Payment: ${paymentMethod.name}${paymentMethod.requiresVerification ? " (Awaiting Verification)" : ""}`,
    });

    return tx.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude });
  });

  await flushPendingNotifications().catch(() => {});
  res.status(201).json(ok(serializeOrder(created)));
});

ordersRouter.post("/walk-in", requireStaff(["sales.walkin", "orders.manage"]), async (req, res) => {
  const body = walkInSchema.parse(req.body);
  const idempotencyKey = body.idempotencyKey ?? `walkin-${randomUUID()}`;

  const existing = await db.order.findUnique({ where: { idempotencyKey }, include: orderInclude });
  if (existing) {
    res.json(ok(serializeOrder(existing)));
    return;
  }

  const mergedItems = mergeQuantities(body.items);

  const created = await db.$transaction(async (tx) => {
    const paymentMethod = await tx.paymentMethod.findFirst({
      where: { id: body.paymentMethodId, isActive: true },
    });
    if (!paymentMethod) throw new HttpError(400, "VALIDATION", "Payment method not available");

    const products = await tx.product.findMany({
      where: { id: { in: mergedItems.map((i) => i.productId) } },
      include: { category: true, unit: true },
    });
    const byId = new Map(products.map((p) => [p.id, p]));

    let subtotalCents = 0;
    const itemSnapshots = [];
    for (const { productId, quantityMilli } of mergedItems) {
      const p = byId.get(productId);
      if (!p || !p.isActive) throw new HttpError(409, "PRODUCT_UNAVAILABLE", `${p?.name ?? "Product"} is unavailable`);
      const qtyNum = quantityMilli / 1000;
      const lineCents = lineTotalCents(p.price, qtyNum);
      subtotalCents += lineCents;
      itemSnapshots.push({
        productId: p.id,
        quantityMilli,
        productName: p.name,
        unitLabel: `${formatQty(p.unitSize)} ${p.unit.symbol}`,
        categoryName: p.category.name,
        unitPrice: p.price.toString(),
        quantity: qtyNum.toFixed(3),
        lineTotal: fromCents(lineCents),
      });
    }

    const totalCents = subtotalCents;
    const paidCents = body.paidAmount !== undefined ? toCents(body.paidAmount) : totalCents;
    const now = new Date();
    const orderId = randomUUID();

    const order = await tx.order.create({
      data: {
        id: orderId,
        idempotencyKey,
        channel: "WALK_IN",
        fulfillment: "IN_STORE",
        status: "DELIVERED",
        paymentStatus: "UNPAID",
        paymentMethodId: paymentMethod.id,
        subtotal: fromCents(subtotalCents),
        deliveryFee: "0.00",
        total: fromCents(totalCents),
        note: body.note ?? null,
        createdById: res.locals.staff.id,
        completedAt: now,
        items: {
          create: itemSnapshots.map((s) => ({
            productId: s.productId,
            productName: s.productName,
            unitLabel: s.unitLabel,
            categoryName: s.categoryName,
            unitPrice: s.unitPrice,
            quantity: s.quantity,
            lineTotal: s.lineTotal,
          })),
        },
        history: {
          create: {
            previousStatus: null,
            newStatus: "DELIVERED",
            changedBy: res.locals.staff.username,
            note: "Walk-in sale",
          },
        },
      },
    });

    for (const item of itemSnapshots) {
      await deductStock(tx, {
        productId: item.productId,
        quantityMilli: item.quantityMilli,
        movementType: "WALK_IN_SALE",
        orderId: order.id,
        actorId: res.locals.staff.id,
        requireAvailable: false,
      });
    }

    if (paidCents > 0) {
      await tx.payment.create({
        data: {
          orderId: order.id,
          paymentMethodId: paymentMethod.id,
          kind: "PAYMENT",
          amount: fromCents(paidCents),
          reference: body.paymentReference ?? null,
          status: "VERIFIED",
          verifiedById: res.locals.staff.id,
          verifiedAt: now,
        },
      });
    }
    await syncOrderPaymentStatus(tx, order.id);

    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "WALK_IN_SALE_CREATED",
      entity: "Order",
      entityId: order.id,
      details: { total: fromCents(totalCents), paid: fromCents(paidCents), method: paymentMethod.code },
      ip: clientIp(req),
    });

    return tx.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude });
  });

  res.status(201).json(ok(serializeOrder(created)));
});

ordersRouter.get("/", requireCaller, async (req, res) => {
  const caller = res.locals.caller;
  if (caller.kind === "customer") {
    const rows = await db.order.findMany({
      where: { customerId: caller.customerId },
      include: orderInclude,
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json(ok(rows.map(serializeOrder)));
    return;
  }

  const perms = caller.staff.permissions;
  const allowed = ["orders.manage", "sales.walkin", "dashboard.view", "reports.view", "payments.verify", "deliveries.manage"];
  if (!allowed.some((p) => perms.includes(p))) {
    throw new HttpError(403, "FORBIDDEN", "Not allowed");
  }

  const status = typeof req.query.status === "string" && req.query.status
    ? z.enum(["PENDING", "CONFIRMED", "PREPARING", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]).parse(req.query.status)
    : undefined;
  const channel = typeof req.query.channel === "string" && req.query.channel
    ? z.enum(["TELEGRAM", "WALK_IN"]).parse(req.query.channel)
    : undefined;
  const fulfillment = typeof req.query.fulfillment === "string" && req.query.fulfillment
    ? z.enum(["PICKUP", "DELIVERY", "IN_STORE"]).parse(req.query.fulfillment)
    : undefined;

  const rows = await db.order.findMany({
    where: {
      ...(status ? { status } : {}),
      ...(channel ? { channel } : {}),
      ...(fulfillment ? { fulfillment } : {}),
    },
    include: orderInclude,
    orderBy: { createdAt: "desc" },
    take: 150,
  });

  res.json(ok(rows.map(serializeOrder)));
});

ordersRouter.get("/:id", requireCaller, async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const order = await db.order.findUnique({ where: { id }, include: orderInclude });
  if (!order) throw new HttpError(404, "NOT_FOUND", "Order not found");

  const caller = res.locals.caller;
  if (caller.kind === "customer") {
    if (order.customerId !== caller.customerId) throw new HttpError(403, "FORBIDDEN", "Not allowed");
  } else {
    const perms = caller.staff.permissions;
    const general = ["orders.manage", "sales.walkin", "dashboard.view", "reports.view", "payments.verify", "deliveries.manage"];
    const hasGeneral = general.some((p) => perms.includes(p));
    const isAssignedDriver =
      perms.includes("deliveries.own") &&
      order.delivery?.assignments.some((a) => a.staffId === caller.staff.id);
    if (!hasGeneral && !isAssignedDriver) {
      throw new HttpError(403, "FORBIDDEN", "Not allowed");
    }
  }

  res.json(ok(serializeOrder(order)));
});

const statusUpdateSchema = z.strictObject({
  status: z.enum(["CONFIRMED", "PREPARING", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
  note: z.string().trim().max(250).optional(),
});

async function cancelOrderInTx(
  tx: Prisma.TransactionClient,
  params: { orderId: string; actorId?: string | null; actorLabel: string; note?: string; ip?: string },
) {
  const order = await tx.order.findUnique({
    where: { id: params.orderId },
    include: { customer: true, delivery: true },
  });
  if (!order) throw new HttpError(404, "NOT_FOUND", "Order not found");
  if (order.status === "CANCELLED" || order.status === "DELIVERED") {
    throw new HttpError(409, "INVALID_TRANSITION", `Cannot cancel an order that is ${order.status}`);
  }

  await tx.order.update({
    where: { id: order.id },
    data: { status: "CANCELLED" },
  });

  await restoreOrderStock(tx, {
    orderId: order.id,
    actorId: params.actorId,
    note: params.note ?? "Order cancelled",
  });

  if (order.delivery && order.delivery.status !== "CANCELLED") {
    await tx.delivery.update({ where: { id: order.delivery.id }, data: { status: "CANCELLED" } });
    await tx.deliveryAssignment.updateMany({
      where: { deliveryId: order.delivery.id, unassignedAt: null },
      data: { unassignedAt: new Date() },
    });
    if (params.actorId) {
      await tx.deliveryStatusHistory.create({
        data: {
          deliveryId: order.delivery.id,
          previousStatus: order.delivery.status,
          newStatus: "CANCELLED",
          changedById: params.actorId,
          note: params.note ?? "Order cancelled",
        },
      });
    }
  }

  await tx.payment.updateMany({
    where: { orderId: order.id, status: "PENDING_VERIFICATION" },
    data: { status: "REJECTED", verifiedById: params.actorId ?? null, verifiedAt: new Date() },
  });
  await syncOrderPaymentStatus(tx, order.id);

  await tx.orderStatusHistory.create({
    data: {
      orderId: order.id,
      previousStatus: order.status,
      newStatus: "CANCELLED",
      changedBy: params.actorLabel,
      note: params.note ?? null,
    },
  });

  await recordAudit(tx, {
    actorId: params.actorId,
    action: "ORDER_CANCELLED",
    entity: "Order",
    entityId: order.id,
    details: { previousStatus: order.status, note: params.note },
    ip: params.ip,
  });

  if (order.customer) {
    const orderNo = formatOrderNumber(order.orderNumber);
    await queueNotification(tx, {
      dedupeKey: `order:status:${order.id}:CANCELLED`,
      chatId: order.customer.telegramId,
      text: `Order ${orderNo} has been cancelled.${params.note ? ` Note: ${params.note}` : ""}`,
    });
  }

  return tx.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude });
}

ordersRouter.patch("/:id/status", requireStaff("orders.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = statusUpdateSchema.parse(req.body);

  const updated = await db.$transaction(async (tx) => {
    if (body.status === "CANCELLED") {
      return cancelOrderInTx(tx, {
        orderId: id,
        actorId: res.locals.staff.id,
        actorLabel: res.locals.staff.username,
        note: body.note,
        ip: clientIp(req),
      });
    }

    const order = await tx.order.findUnique({
      where: { id },
      include: { customer: true, delivery: true },
    });
    if (!order) throw new HttpError(404, "NOT_FOUND", "Order not found");

    assertValidOrderTransition(order.fulfillment, order.status, body.status);

    await tx.order.update({
      where: { id: order.id },
      data: {
        status: body.status,
        ...(body.status === "DELIVERED" ? { completedAt: new Date() } : {}),
      },
    });

    if (order.delivery && (body.status === "OUT_FOR_DELIVERY" || body.status === "DELIVERED")) {
      const nextDelStatus = body.status === "OUT_FOR_DELIVERY" ? "OUT_FOR_DELIVERY" : "DELIVERED";
      await tx.delivery.update({
        where: { id: order.delivery.id },
        data: {
          status: nextDelStatus,
          ...(nextDelStatus === "DELIVERED" ? { deliveredAt: new Date() } : {}),
        },
      });
      await tx.deliveryStatusHistory.create({
        data: {
          deliveryId: order.delivery.id,
          previousStatus: order.delivery.status,
          newStatus: nextDelStatus,
          changedById: res.locals.staff.id,
          note: body.note ?? null,
        },
      });
    }

    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        previousStatus: order.status,
        newStatus: body.status,
        changedBy: res.locals.staff.username,
        note: body.note ?? null,
      },
    });

    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "ORDER_STATUS_CHANGED",
      entity: "Order",
      entityId: order.id,
      details: { previousStatus: order.status, newStatus: body.status, note: body.note },
      ip: clientIp(req),
    });

    if (order.customer) {
      const msg = statusNotificationText(formatOrderNumber(order.orderNumber), body.status, order.fulfillment);
      if (msg) {
        await queueNotification(tx, {
          dedupeKey: `order:status:${order.id}:${body.status}`,
          chatId: order.customer.telegramId,
          text: msg,
        });
      }
    }

    return tx.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude });
  });

  await flushPendingNotifications().catch(() => {});
  res.json(ok(serializeOrder(updated)));
});

ordersRouter.post("/:id/cancel", requireCaller, async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = z.strictObject({ note: z.string().trim().max(250).optional() }).parse(req.body ?? {});
  const caller = res.locals.caller;

  const updated = await db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id } });
    if (!order) throw new HttpError(404, "NOT_FOUND", "Order not found");

    if (caller.kind === "customer") {
      if (order.customerId !== caller.customerId) throw new HttpError(403, "FORBIDDEN", "Not allowed");
      if (order.status !== "PENDING") {
        throw new HttpError(409, "INVALID_TRANSITION", "Orders can only be cancelled while Pending");
      }
      return cancelOrderInTx(tx, {
        orderId: id,
        actorId: null,
        actorLabel: "customer",
        note: body.note ?? "Cancelled by customer",
        ip: clientIp(req),
      });
    }

    if (!caller.staff.permissions.includes("orders.manage")) {
      throw new HttpError(403, "FORBIDDEN", "Not allowed");
    }
    return cancelOrderInTx(tx, {
      orderId: id,
      actorId: caller.staff.id,
      actorLabel: caller.staff.username,
      note: body.note,
      ip: clientIp(req),
    });
  });

  await flushPendingNotifications().catch(() => {});
  res.json(ok(serializeOrder(updated)));
});

ordersRouter.post("/:id/payment-reference", requireCustomer, async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { reference } = z.strictObject({ reference: z.string().trim().min(2).max(120) }).parse(req.body);

  const order = await db.order.findFirst({
    where: { id, customerId: res.locals.customerId },
    include: { paymentMethod: true, payments: true },
  });
  if (!order) throw new HttpError(404, "NOT_FOUND", "Order not found");
  if (!order.paymentMethod.requiresVerification) {
    throw new HttpError(400, "VALIDATION", "This payment method does not use a transaction reference");
  }
  if (order.status === "CANCELLED" || order.paymentStatus === "PAID") {
    throw new HttpError(409, "INVALID_STATE", "Cannot update payment reference for this order");
  }

  await db.$transaction(async (tx) => {
    const pending = order.payments.find((p) => p.status === "PENDING_VERIFICATION");
    if (pending) {
      await tx.payment.update({ where: { id: pending.id }, data: { reference } });
    } else {
      await tx.payment.create({
        data: {
          orderId: order.id,
          paymentMethodId: order.paymentMethodId,
          kind: "PAYMENT",
          amount: order.total,
          reference,
          status: "PENDING_VERIFICATION",
        },
      });
    }
    await syncOrderPaymentStatus(tx, order.id);
    await notifyAdmins(tx, {
      dedupeKeyPrefix: `admin:pay_ref:${order.id}:${reference}`,
      text: `Payment reference submitted for ${formatOrderNumber(order.orderNumber)}: ${reference}`,
    });
  });

  await flushPendingNotifications().catch(() => {});
  res.json(ok({ updated: true }));
});
