import { Router } from "express";
import { z } from "zod";
import { db } from "../../database/db.js";
import type { PaymentStatus, Prisma } from "../../generated/prisma/client.js";
import { requireStaff } from "../../middleware/auth.js";
import { recordAudit } from "../../utils/audit.js";
import { HttpError, ok } from "../../utils/http.js";
import { clientIp } from "../../utils/ip.js";
import { formatEtb, formatOrderNumber, toCents } from "../../utils/money.js";
import { flushPendingNotifications, queueNotification } from "../notifications/service.js";

export const paymentsRouter = Router();

/** Recomputes Order.paymentStatus from all payment/refund rows on that order. */
export async function syncOrderPaymentStatus(tx: Prisma.TransactionClient, orderId: string): Promise<PaymentStatus> {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { payments: true },
  });
  const totalCents = toCents(order.total);
  let verifiedPaidCents = 0;
  let verifiedRefundCents = 0;
  let hasPending = false;

  for (const p of order.payments) {
    if (p.status === "PENDING_VERIFICATION") hasPending = true;
    if (p.status === "VERIFIED") {
      if (p.kind === "PAYMENT") verifiedPaidCents += toCents(p.amount);
      else verifiedRefundCents += toCents(p.amount);
    }
  }

  const netPaidCents = verifiedPaidCents - verifiedRefundCents;
  let nextStatus: PaymentStatus = "UNPAID";
  if (verifiedRefundCents > 0 && netPaidCents <= 0) {
    nextStatus = "REFUNDED";
  } else if (netPaidCents >= totalCents && totalCents > 0) {
    nextStatus = "PAID";
  } else if (netPaidCents > 0) {
    nextStatus = "PARTIALLY_PAID";
  } else if (hasPending) {
    nextStatus = "PENDING_VERIFICATION";
  }

  await tx.order.update({ where: { id: orderId }, data: { paymentStatus: nextStatus } });
  return nextStatus;
}

paymentsRouter.get("/methods", async (req, res) => {
  const includeAll = req.query.all === "1";
  const methods = await db.paymentMethod.findMany({
    where: includeAll ? undefined : { isActive: true },
    orderBy: { name: "asc" },
  });
  res.json(ok(methods));
});

const methodCreateSchema = z.strictObject({
  code: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_]+$/),
  name: z.string().trim().min(1).max(80),
  requiresVerification: z.boolean().default(true),
  instructions: z.string().trim().max(300).nullable().optional(),
  isActive: z.boolean().optional(),
});

paymentsRouter.post("/methods", requireStaff("settings.manage"), async (req, res) => {
  const body = methodCreateSchema.parse(req.body);
  const method = await db.$transaction(async (tx) => {
    const m = await tx.paymentMethod.create({
      data: {
        code: body.code,
        name: body.name,
        requiresVerification: body.requiresVerification,
        instructions: body.instructions ?? null,
        isActive: body.isActive ?? true,
      },
    });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "PAYMENT_METHOD_CREATED",
      entity: "PaymentMethod",
      entityId: m.id,
      details: { code: m.code, name: m.name },
      ip: clientIp(req),
    });
    return m;
  });
  res.status(201).json(ok(method));
});

paymentsRouter.patch("/methods/:id", requireStaff("settings.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = methodCreateSchema.omit({ code: true }).partial().parse(req.body);
  const method = await db.paymentMethod.update({ where: { id }, data: body });
  res.json(ok(method));
});

paymentsRouter.get("/", requireStaff(["payments.verify", "orders.manage", "reports.view"]), async (req, res) => {
  const statusParam = typeof req.query.status === "string" ? req.query.status : undefined;
  const status = statusParam
    ? z.enum(["PENDING_VERIFICATION", "VERIFIED", "REJECTED"]).parse(statusParam)
    : undefined;

  const rows = await db.payment.findMany({
    where: status ? { status } : undefined,
    include: {
      paymentMethod: { select: { id: true, code: true, name: true } },
      order: {
        select: {
          id: true,
          orderNumber: true,
          channel: true,
          total: true,
          paymentStatus: true,
          customer: { select: { firstName: true, lastName: true, phone: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 150,
  });

  res.json(
    ok(
      rows.map((p) => ({
        id: p.id,
        orderId: p.orderId,
        orderNumber: formatOrderNumber(p.order.orderNumber),
        orderTotal: p.order.total.toString(),
        orderPaymentStatus: p.order.paymentStatus,
        channel: p.order.channel,
        customerName: p.order.customer
          ? [p.order.customer.firstName, p.order.customer.lastName].filter(Boolean).join(" ")
          : "Walk-in Customer",
        paymentMethod: p.paymentMethod,
        kind: p.kind,
        amount: p.amount.toString(),
        reference: p.reference,
        status: p.status,
        verifiedById: p.verifiedById,
        verifiedAt: p.verifiedAt?.toISOString() ?? null,
        createdAt: p.createdAt.toISOString(),
      })),
    ),
  );
});

const recordPaymentSchema = z.strictObject({
  orderId: z.string().uuid(),
  paymentMethodId: z.string().uuid(),
  kind: z.enum(["PAYMENT", "REFUND"]).default("PAYMENT"),
  amount: z.coerce.number().positive().max(10_000_000),
  reference: z.string().trim().max(120).nullable().optional(),
});

paymentsRouter.post("/", requireStaff(["payments.verify", "orders.manage", "sales.walkin"]), async (req, res) => {
  const body = recordPaymentSchema.parse(req.body);
  const result = await db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: body.orderId },
      include: { customer: true },
    });
    if (!order) throw new HttpError(404, "NOT_FOUND", "Order not found");
    if (body.kind === "REFUND" && !res.locals.staff.permissions.includes("payments.verify")) {
      throw new HttpError(403, "FORBIDDEN", "Only authorized staff can record refunds");
    }

    const method = await tx.paymentMethod.findUnique({ where: { id: body.paymentMethodId } });
    if (!method) throw new HttpError(400, "VALIDATION", "Payment method not found");

    const payment = await tx.payment.create({
      data: {
        orderId: order.id,
        paymentMethodId: method.id,
        kind: body.kind,
        amount: body.amount.toFixed(2),
        reference: body.reference ?? null,
        status: "VERIFIED",
        verifiedById: res.locals.staff.id,
        verifiedAt: new Date(),
      },
    });

    const nextPaymentStatus = await syncOrderPaymentStatus(tx, order.id);
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: body.kind === "REFUND" ? "PAYMENT_REFUNDED" : "PAYMENT_RECORDED",
      entity: "Payment",
      entityId: payment.id,
      details: { orderId: order.id, amount: payment.amount.toString(), method: method.code, nextPaymentStatus },
      ip: clientIp(req),
    });

    if (order.customer && body.kind === "PAYMENT" && nextPaymentStatus === "PAID") {
      await queueNotification(tx, {
        dedupeKey: `payment:paid:${order.id}:${payment.id}`,
        chatId: order.customer.telegramId,
        text: `Payment verified for order ${formatOrderNumber(order.orderNumber)} (${formatEtb(payment.amount)}). Thank you!`,
      });
    }

    return { payment, nextPaymentStatus };
  });

  await flushPendingNotifications().catch(() => {});
  res.status(201).json(
    ok({
      id: result.payment.id,
      amount: result.payment.amount.toString(),
      status: result.payment.status,
      orderPaymentStatus: result.nextPaymentStatus,
    }),
  );
});

const verifySchema = z.strictObject({
  decision: z.enum(["VERIFIED", "REJECTED"]),
});

paymentsRouter.post("/:id/verify", requireStaff("payments.verify"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = verifySchema.parse(req.body);

  const result = await db.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { id },
      include: { order: { include: { customer: true } } },
    });
    if (!payment) throw new HttpError(404, "NOT_FOUND", "Payment not found");
    if (payment.status !== "PENDING_VERIFICATION") {
      throw new HttpError(409, "INVALID_STATE", "Payment has already been processed");
    }

    const updated = await tx.payment.update({
      where: { id },
      data: {
        status: body.decision,
        verifiedById: res.locals.staff.id,
        verifiedAt: new Date(),
      },
    });

    const nextPaymentStatus = await syncOrderPaymentStatus(tx, payment.orderId);
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: body.decision === "VERIFIED" ? "PAYMENT_VERIFIED" : "PAYMENT_REJECTED",
      entity: "Payment",
      entityId: payment.id,
      details: { orderId: payment.orderId, amount: payment.amount.toString(), nextPaymentStatus },
      ip: clientIp(req),
    });

    if (payment.order.customer) {
      const orderNo = formatOrderNumber(payment.order.orderNumber);
      const msg =
        body.decision === "VERIFIED"
          ? `Payment verified for order ${orderNo} (${formatEtb(payment.amount)}).`
          : `Payment reference for order ${orderNo} could not be verified. Please check your transaction reference or pay on delivery/pickup.`;
      await queueNotification(tx, {
        dedupeKey: `payment:${body.decision.toLowerCase()}:${payment.id}`,
        chatId: payment.order.customer.telegramId,
        text: msg,
      });
    }

    return { updated, nextPaymentStatus };
  });

  await flushPendingNotifications().catch(() => {});
  res.json(
    ok({
      id: result.updated.id,
      status: result.updated.status,
      orderPaymentStatus: result.nextPaymentStatus,
    }),
  );
});
