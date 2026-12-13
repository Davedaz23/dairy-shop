import { Router } from "express";
import { z } from "zod";
import { db } from "../../database/db.js";
import type { ContractStatus, Prisma } from "../../generated/prisma/client.js";
import { requireStaff } from "../../middleware/auth.js";
import { recordAudit } from "../../utils/audit.js";
import { HttpError, ok } from "../../utils/http.js";
import { clientIp } from "../../utils/ip.js";
import {
  formatQty,
  formatEtb,
  fromCents,
  fromMilli,
  lineTotalCents,
  toCents,
  toMilli,
} from "../../utils/money.js";
import { addisDateString } from "../../utils/time.js";
import { flushPendingNotifications, queueNotification } from "../notifications/service.js";
import {
  addDays,
  contractDetailInclude,
  contractInclude,
  dateOnly,
  deliveryTotals,
  expireOverdueContracts,
  formatContractNumber,
  getExpiryWindow,
  isContractDueOn,
  parseDateOnly,
  queueContractExpiryReminders,
  serializeContract,
  serializeContractDetail,
} from "./service.js";

export const contractsRouter = Router();

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const baseContractSchema = z.strictObject({
  customerId: z.string().uuid(),
  customerPhone: z.string().trim().min(7).max(25),
  building: z.string().trim().min(1).max(120),
  block: z.string().trim().max(60).nullable().optional(),
  floor: z.string().trim().min(1).max(20),
  apartment: z.string().trim().min(1).max(30),
  productId: z.string().uuid(),
  quantity: z.coerce.number().positive().max(1_000_000),
  unitPrice: z.coerce.number().min(0).max(1_000_000),
  startDate: dateSchema,
  endDate: dateSchema,
  paymentArrangement: z.string().trim().min(1).max(200),
  deliveryArrangement: z.string().trim().max(300).nullable().optional(),
  deliveryDays: z.string().trim().max(200).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

const createContractSchema = baseContractSchema.extend({
  status: z.enum(["DRAFT", "ACTIVE"]).optional(),
});

const updateContractSchema = baseContractSchema.partial();

const renewContractSchema = z.strictObject({
  quantity: z.coerce.number().positive().max(1_000_000).optional(),
  unitPrice: z.coerce.number().min(0).max(1_000_000).optional(),
  startDate: dateSchema.optional(),
  endDate: dateSchema.optional(),
  paymentArrangement: z.string().trim().min(1).max(200).optional(),
  deliveryArrangement: z.string().trim().max(300).nullable().optional(),
  deliveryDays: z.string().trim().max(200).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  status: z.enum(["DRAFT", "ACTIVE"]).optional(),
});

const terminateContractSchema = z.strictObject({
  reason: z.string().trim().max(300).optional(),
});

const recordDeliverySchema = z.strictObject({
  deliveryDate: dateSchema.optional(),
  quantity: z.coerce.number().min(0).max(1_000_000).optional(),
  status: z.enum(["DELIVERED", "SKIPPED"]).default("DELIVERED"),
  note: z.string().trim().max(300).nullable().optional(),
});

const settleContractSchema = z.strictObject({
  note: z.string().trim().max(300).nullable().optional(),
});

const markPaidSchema = z.strictObject({
  note: z.string().trim().max(300).nullable().optional(),
});

function resolveRange(startDate: string, endDate: string) {
  const start = parseDateOnly(startDate);
  const end = parseDateOnly(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new HttpError(400, "VALIDATION", "Invalid contract dates");
  }
  if (end < start) {
    throw new HttpError(400, "VALIDATION", "End date must be on or after the start date");
  }
  return { start, end };
}

function parseContractSearch(value: string): number | null {
  const match = value.trim().match(/^(?:MC-?)?0*(\d{1,9})$/i);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

async function resolveSnapshot(
  tx: Prisma.TransactionClient,
  input: { customerId: string; productId: string; quantity: number; unitPrice: number },
) {
  const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
  if (!customer) throw new HttpError(400, "VALIDATION", "Selected customer was not found");

  const product = await tx.product.findUnique({
    where: { id: input.productId },
    include: { unit: true },
  });
  if (!product) throw new HttpError(400, "VALIDATION", "Selected product was not found");

  const quantity = fromMilli(toMilli(input.quantity));
  const unitPrice = fromCents(toCents(input.unitPrice));
  const totalValue = fromCents(lineTotalCents(unitPrice, quantity));

  return {
    customerName: [customer.firstName, customer.lastName].filter(Boolean).join(" "),
    productName: product.name,
    unitLabel: `${formatQty(product.unitSize)} ${product.unit.symbol}`,
    quantity,
    unitPrice,
    totalValue,
  };
}

function historyNote(status: ContractStatus, extra?: string): string {
  const label = status.toLowerCase();
  return extra ? `${extra} (${label})` : `Contract ${label}`;
}

contractsRouter.get("/summary", requireStaff(["contracts.view", "contracts.manage"]), async (_req, res) => {
  const window = await getExpiryWindow();
  await expireOverdueContracts(window);
  await queueContractExpiryReminders(window);

  const [totalActive, expiringSoon, expired, activeContracts, todaysContracts, settlementsPending] = await Promise.all([
    db.milkContract.count({ where: { status: "ACTIVE" } }),
    db.milkContract.count({
      where: { status: "ACTIVE", endDate: { gte: window.today, lte: window.cutoff } },
    }),
    db.milkContract.count({ where: { status: "EXPIRED" } }),
    db.milkContract.findMany({ where: { status: "ACTIVE" }, select: { quantity: true } }),
    db.milkContract.findMany({
      where: {
        status: "ACTIVE",
        startDate: { lte: window.today },
        endDate: { gte: window.today },
      },
      select: {
        id: true,
        deliveryDays: true,
        deliveries: { where: { deliveryDate: window.today }, select: { status: true } },
      },
    }),
    db.milkContract.count({
      where: { settledAt: null, endDate: { lte: window.today }, status: { not: "DRAFT" } },
    }),
  ]);

  const totalQuantityMilli = activeContracts.reduce((sum, c) => sum + toMilli(c.quantity), 0);
  const dueToday = todaysContracts.filter((c) => isContractDueOn(c.deliveryDays, window.today));
  const todayDelivered = dueToday.filter((c) => c.deliveries.some((d) => d.status === "DELIVERED")).length;
  const todayPending = dueToday.filter((c) => c.deliveries.length === 0).length;
  await flushPendingNotifications().catch(() => {});

  res.json(
    ok({
      totalActive,
      expiringSoon,
      expired,
      totalContractedQuantity: fromMilli(totalQuantityMilli),
      todayDeliveries: dueToday.length,
      todayDelivered,
      todayPending,
      settlementsPending,
      warningDays: window.warningDays,
    }),
  );
});

contractsRouter.get(
  "/customer-options",
  requireStaff(["contracts.view", "contracts.manage"]),
  async (req, res) => {
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const customers = await db.customer.findMany({
      where: search
        ? {
            OR: [
              { firstName: { contains: search, mode: "insensitive" } },
              { lastName: { contains: search, mode: "insensitive" } },
              { username: { contains: search, mode: "insensitive" } },
              { phone: { contains: search, mode: "insensitive" } },
            ],
          }
        : undefined,
      include: {
        addresses: {
          where: { isArchived: false },
          include: {
            building: { select: { name: true } },
            block: { select: { name: true } },
          },
          orderBy: { id: "asc" },
          take: 1,
        },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });

    res.json(
      ok(
        customers.map((c) => ({
          id: c.id,
          name: [c.firstName, c.lastName].filter(Boolean).join(" "),
          username: c.username,
          phone: c.phone,
          addresses: c.addresses.map((a) => ({
            building: a.building.name,
            block: a.block?.name ?? null,
            floor: a.floor,
            apartment: a.apartment,
            phone: a.phone,
          })),
        })),
      ),
    );
  },
);

contractsRouter.get(
  "/daily",
  requireStaff(["contracts.view", "contracts.manage", "deliveries.manage", "deliveries.own"]),
  async (req, res) => {
    const dateRaw =
      typeof req.query.date === "string" && req.query.date ? dateSchema.parse(req.query.date) : addisDateString();
    const day = parseDateOnly(dateRaw);
    const window = await getExpiryWindow();
    await expireOverdueContracts(window);

    const rows = await db.milkContract.findMany({
      where: {
        status: { not: "DRAFT" },
        startDate: { lte: day },
        endDate: { gte: day },
      },
      include: {
        deliveries: { where: { deliveryDate: day } },
      },
      orderBy: { contractNumber: "asc" },
    });

    const items: Array<{
      contractId: string;
      contractNumber: string;
      customerName: string;
      customerPhone: string;
      building: string;
      block: string | null;
      floor: string;
      apartment: string;
      productName: string;
      unitLabel: string;
      contractedQuantity: string;
      unitPrice: string;
      contractStatus: ContractStatus;
      deliveryDays: string | null;
      isDue: boolean;
      delivery: {
        id: string;
        status: string;
        quantity: string;
        note: string | null;
        recordedById: string | null;
        updatedAt: string;
      } | null;
    }> = [];
    let dueCount = 0;
    let deliveredCount = 0;
    let skippedCount = 0;
    let pendingCount = 0;
    let deliveredMilli = 0;
    let amountCents = 0;

    for (const contract of rows) {
      const record = contract.deliveries[0] ?? null;
      const isDue = isContractDueOn(contract.deliveryDays, day);
      if (!isDue && !record) continue;

      if (isDue) dueCount++;
      if (!record) {
        pendingCount++;
      } else if (record.status === "DELIVERED") {
        deliveredCount++;
        deliveredMilli += toMilli(record.quantity);
        amountCents += lineTotalCents(contract.unitPrice, record.quantity);
      } else {
        skippedCount++;
      }

      items.push({
        contractId: contract.id,
        contractNumber: formatContractNumber(contract.contractNumber),
        customerName: contract.customerName,
        customerPhone: contract.customerPhone,
        building: contract.building,
        block: contract.block,
        floor: contract.floor,
        apartment: contract.apartment,
        productName: contract.productName,
        unitLabel: contract.unitLabel,
        contractedQuantity: fromMilli(toMilli(contract.quantity)),
        unitPrice: fromCents(toCents(contract.unitPrice)),
        contractStatus: contract.status,
        deliveryDays: contract.deliveryDays,
        isDue,
        delivery: record
          ? {
              id: record.id,
              status: record.status,
              quantity: fromMilli(toMilli(record.quantity)),
              note: record.note,
              recordedById: record.recordedById,
              updatedAt: record.updatedAt.toISOString(),
            }
          : null,
      });
    }

    res.json(
      ok({
        date: dateRaw,
        dueCount,
        deliveredCount,
        skippedCount,
        pendingCount,
        deliveredQuantity: fromMilli(deliveredMilli),
        amountDue: fromCents(amountCents),
        items,
      }),
    );
  },
);

contractsRouter.get("/", requireStaff(["contracts.view", "contracts.manage"]), async (req, res) => {
  const window = await getExpiryWindow();
  await expireOverdueContracts(window);
  await queueContractExpiryReminders(window);

  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 20));
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  const statusRaw = typeof req.query.status === "string" ? req.query.status.trim() : "";
  const status = statusRaw
    ? z.enum(["DRAFT", "ACTIVE", "EXPIRED", "TERMINATED", "RENEWED"]).parse(statusRaw)
    : undefined;
  const expiringSoon = req.query.expiringSoon === "true";
  const fromRaw = typeof req.query.from === "string" && req.query.from ? dateSchema.parse(req.query.from) : undefined;
  const toRaw = typeof req.query.to === "string" && req.query.to ? dateSchema.parse(req.query.to) : undefined;

  if (fromRaw && toRaw && toRaw < fromRaw) {
    throw new HttpError(400, "VALIDATION", "Date range end must be on or after its start");
  }

  const where: Prisma.MilkContractWhereInput = {};
  if (status) where.status = status;
  if (expiringSoon) {
    where.status = "ACTIVE";
  }

  const endDateFilter: Prisma.DateTimeFilter = {};
  if (expiringSoon) {
    endDateFilter.gte = window.today;
    endDateFilter.lte = window.cutoff;
  } else if (fromRaw) {
    endDateFilter.gte = parseDateOnly(fromRaw);
  }
  if (Object.keys(endDateFilter).length > 0) where.endDate = endDateFilter;
  if (toRaw) where.startDate = { lte: parseDateOnly(toRaw) };
  if (search) {
    const number = parseContractSearch(search);
    where.OR = [
      ...(number ? [{ contractNumber: number }] : []),
      { customerName: { contains: search, mode: "insensitive" } },
      { customerPhone: { contains: search, mode: "insensitive" } },
      { productName: { contains: search, mode: "insensitive" } },
    ];
  }

  const [items, total] = await Promise.all([
    db.milkContract.findMany({
      where,
      include: contractInclude,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.milkContract.count({ where }),
  ]);

  await flushPendingNotifications().catch(() => {});

  res.json(
    ok({
      items: items.map((c) => serializeContract(c, window)),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
      warningDays: window.warningDays,
    }),
  );
});

contractsRouter.post("/", requireStaff("contracts.manage"), async (req, res) => {
  const body = createContractSchema.parse(req.body);
  const window = await getExpiryWindow();
  const { start, end } = resolveRange(body.startDate, body.endDate);
  const status: ContractStatus = body.status ?? "DRAFT";

  if (status === "ACTIVE" && end < window.today) {
    throw new HttpError(400, "VALIDATION", "An active contract must end today or later");
  }

  const created = await db.$transaction(async (tx) => {
    const snapshot = await resolveSnapshot(tx, body);
    const contract = await tx.milkContract.create({
      data: {
        customerId: body.customerId,
        customerPhone: body.customerPhone,
        building: body.building,
        block: body.block ?? null,
        floor: body.floor,
        apartment: body.apartment,
        productId: body.productId,
        paymentArrangement: body.paymentArrangement,
        deliveryArrangement: body.deliveryArrangement ?? null,
        deliveryDays: body.deliveryDays ?? null,
        notes: body.notes ?? null,
        status,
        startDate: start,
        endDate: end,
        createdById: res.locals.staff.id,
        updatedById: res.locals.staff.id,
        ...snapshot,
        history: {
          create: {
            action: "CREATED",
            changedById: res.locals.staff.id,
            changedByName: res.locals.staff.username,
            note: historyNote(status, "Created"),
          },
        },
      },
    });

    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "CONTRACT_CREATED",
      entity: "MilkContract",
      entityId: contract.id,
      details: {
        contractNumber: formatContractNumber(contract.contractNumber),
        status,
        totalValue: snapshot.totalValue,
      },
      ip: clientIp(req),
    });

    if (status === "ACTIVE") {
      const customer = await tx.customer.findUniqueOrThrow({ where: { id: body.customerId } });
      await queueNotification(tx, {
        dedupeKey: `contract:created:${contract.id}`,
        chatId: customer.telegramId,
        text:
          `Your milk contract ${formatContractNumber(contract.contractNumber)} is active.\n` +
          `${snapshot.productName}: ${formatQty(snapshot.quantity)} ${snapshot.unitLabel} ` +
          `from ${body.startDate} to ${body.endDate}.`,
      });
    }

    return tx.milkContract.findUniqueOrThrow({ where: { id: contract.id }, include: contractInclude });
  });

  await flushPendingNotifications().catch(() => {});
  res.status(201).json(ok(serializeContract(created, window)));
});

contractsRouter.get("/:id", requireStaff(["contracts.view", "contracts.manage"]), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const window = await getExpiryWindow();
  await expireOverdueContracts(window);

  const contract = await db.milkContract.findUnique({ where: { id }, include: contractDetailInclude });
  if (!contract) throw new HttpError(404, "NOT_FOUND", "Contract not found");

  res.json(ok(serializeContractDetail(contract, window)));
});

contractsRouter.post(
  "/:id/deliveries",
  requireStaff(["contracts.manage", "deliveries.manage", "deliveries.own"]),
  async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const body = recordDeliverySchema.parse(req.body ?? {});
    const day = parseDateOnly(body.deliveryDate ?? addisDateString());
    const window = await getExpiryWindow();

    const updated = await db.$transaction(async (tx) => {
      const contract = await tx.milkContract.findUnique({ where: { id } });
      if (!contract) throw new HttpError(404, "NOT_FOUND", "Contract not found");
      if (contract.status === "DRAFT") {
        throw new HttpError(409, "INVALID_STATE", "Activate the contract before recording deliveries");
      }
      if (contract.settledAt) {
        throw new HttpError(409, "INVALID_STATE", "This contract is already settled and cannot be changed");
      }
      if (day > window.today) {
        throw new HttpError(400, "VALIDATION", "Delivery cannot be recorded for a future date");
      }
      if (day < contract.startDate || day > contract.endDate) {
        throw new HttpError(400, "VALIDATION", "Delivery date must be within the contract period");
      }

      const quantity =
        body.status === "SKIPPED"
          ? "0.000"
          : fromMilli(toMilli(body.quantity ?? Number(contract.quantity)));
      if (body.status === "DELIVERED" && Number(quantity) <= 0) {
        throw new HttpError(400, "VALIDATION", "Delivered quantity must be greater than zero");
      }

      const existing = await tx.contractDelivery.findUnique({
        where: { contractId_deliveryDate: { contractId: id, deliveryDate: day } },
      });

      await tx.contractDelivery.upsert({
        where: { contractId_deliveryDate: { contractId: id, deliveryDate: day } },
        create: {
          contractId: id,
          deliveryDate: day,
          quantity,
          status: body.status,
          note: body.note ?? null,
          recordedById: res.locals.staff.id,
        },
        update: {
          quantity,
          status: body.status,
          note: body.note ?? null,
          recordedById: res.locals.staff.id,
        },
      });

      await recordAudit(tx, {
        actorId: res.locals.staff.id,
        action: existing ? "CONTRACT_DELIVERY_UPDATED" : "CONTRACT_DELIVERY_RECORDED",
        entity: "MilkContract",
        entityId: id,
        details: {
          contractNumber: formatContractNumber(contract.contractNumber),
          deliveryDate: dateOnly(day),
          quantity,
          status: body.status,
        },
        ip: clientIp(req),
      });

      return tx.milkContract.findUniqueOrThrow({ where: { id }, include: contractInclude });
    });

    res.json(ok(serializeContract(updated, window)));
  },
);

contractsRouter.delete(
  "/:id/deliveries/:deliveryId",
  requireStaff(["contracts.manage", "deliveries.manage"]),
  async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const deliveryId = z.string().uuid().parse(req.params.deliveryId);

    await db.$transaction(async (tx) => {
      const delivery = await tx.contractDelivery.findUnique({
        where: { id: deliveryId },
        include: { contract: { select: { id: true, contractNumber: true, settledAt: true } } },
      });
      if (!delivery || delivery.contractId !== id) {
        throw new HttpError(404, "NOT_FOUND", "Delivery record not found");
      }
      if (delivery.contract.settledAt) {
        throw new HttpError(409, "INVALID_STATE", "This contract is already settled and cannot be changed");
      }

      await tx.contractDelivery.delete({ where: { id: deliveryId } });
      await recordAudit(tx, {
        actorId: res.locals.staff.id,
        action: "CONTRACT_DELIVERY_DELETED",
        entity: "MilkContract",
        entityId: id,
        details: {
          contractNumber: formatContractNumber(delivery.contract.contractNumber),
          deliveryDate: dateOnly(delivery.deliveryDate),
          quantity: fromMilli(toMilli(delivery.quantity)),
          status: delivery.status,
        },
        ip: clientIp(req),
      });
    });

    res.json(ok({ id: deliveryId, deleted: true }));
  },
);

contractsRouter.post("/:id/settle", requireStaff("contracts.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = settleContractSchema.parse(req.body ?? {});
  const window = await getExpiryWindow();

  const updated = await db.$transaction(async (tx) => {
    const contract = await tx.milkContract.findUnique({
      where: { id },
      include: { deliveries: true, customer: { select: { telegramId: true } } },
    });
    if (!contract) throw new HttpError(404, "NOT_FOUND", "Contract not found");
    if (contract.status === "DRAFT") {
      throw new HttpError(409, "INVALID_STATE", "A draft contract cannot be settled");
    }
    if (contract.settledAt) {
      throw new HttpError(409, "INVALID_STATE", "This contract has already been settled");
    }
    if (contract.status === "ACTIVE" && contract.endDate > window.today) {
      throw new HttpError(409, "INVALID_STATE", "The contract has not ended yet");
    }
    if (contract.deliveries.length === 0) {
      throw new HttpError(409, "INVALID_STATE", "No deliveries have been recorded for this contract");
    }

    const totals = deliveryTotals(contract.unitPrice, contract.deliveries);
    const number = formatContractNumber(contract.contractNumber);
    const now = new Date();

    await tx.milkContract.update({
      where: { id },
      data: {
        settledAt: now,
        settledQuantity: totals.deliveredQuantity,
        settledAmount: totals.amountDue,
        settlementNote: body.note ?? null,
        updatedById: res.locals.staff.id,
      },
    });
    await tx.contractHistory.create({
      data: {
        contractId: id,
        action: "SETTLED",
        changedById: res.locals.staff.id,
        changedByName: res.locals.staff.username,
        note: `Settlement: ${formatQty(totals.deliveredQuantity)} ${contract.unitLabel} delivered, ${formatEtb(totals.amountDue)} due`,
        details: {
          deliveredQuantity: totals.deliveredQuantity,
          amountDue: totals.amountDue,
          settlementNote: body.note ?? null,
        },
      },
    });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "CONTRACT_SETTLED",
      entity: "MilkContract",
      entityId: id,
      details: {
        contractNumber: number,
        deliveredQuantity: totals.deliveredQuantity,
        amountDue: totals.amountDue,
      },
      ip: clientIp(req),
    });

    await queueNotification(tx, {
      dedupeKey: `contract:settled:${id}`,
      chatId: contract.customer.telegramId,
      text:
        `Your milk contract ${number} has ended.\n` +
        `Received: ${formatQty(totals.deliveredQuantity)} ${contract.unitLabel}\n` +
        `Amount due: ${formatEtb(totals.amountDue)}.`,
    });

    return tx.milkContract.findUniqueOrThrow({ where: { id }, include: contractInclude });
  });

  await flushPendingNotifications().catch(() => {});
  res.json(ok(serializeContract(updated, window)));
});

contractsRouter.post("/:id/mark-paid", requireStaff("contracts.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = markPaidSchema.parse(req.body ?? {});
  const window = await getExpiryWindow();

  const updated = await db.$transaction(async (tx) => {
    const contract = await tx.milkContract.findUnique({
      where: { id },
      include: { customer: { select: { telegramId: true } } },
    });
    if (!contract) throw new HttpError(404, "NOT_FOUND", "Contract not found");
    if (!contract.settledAt) {
      throw new HttpError(409, "INVALID_STATE", "Settle the contract before recording payment");
    }
    if (contract.paidAt) {
      return tx.milkContract.findUniqueOrThrow({ where: { id }, include: contractInclude });
    }

    const number = formatContractNumber(contract.contractNumber);
    const amount = contract.settledAmount === null ? "0.00" : fromCents(toCents(contract.settledAmount));
    const now = new Date();

    await tx.milkContract.update({
      where: { id },
      data: { paidAt: now, updatedById: res.locals.staff.id },
    });
    await tx.contractHistory.create({
      data: {
        contractId: id,
        action: "PAID",
        changedById: res.locals.staff.id,
        changedByName: res.locals.staff.username,
        note: body.note ?? `Payment received: ${formatEtb(amount)}`,
      },
    });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "CONTRACT_PAID",
      entity: "MilkContract",
      entityId: id,
      details: { contractNumber: number, amount },
      ip: clientIp(req),
    });
    await queueNotification(tx, {
      dedupeKey: `contract:paid:${id}`,
      chatId: contract.customer.telegramId,
      text: `Payment received for milk contract ${number} (${formatEtb(amount)}). Thank you!`,
    });

    return tx.milkContract.findUniqueOrThrow({ where: { id }, include: contractInclude });
  });

  await flushPendingNotifications().catch(() => {});
  res.json(ok(serializeContract(updated, window)));
});

contractsRouter.patch("/:id", requireStaff("contracts.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = updateContractSchema.parse(req.body);
  const window = await getExpiryWindow();

  const updated = await db.$transaction(async (tx) => {
    const existing = await tx.milkContract.findUnique({ where: { id } });
    if (!existing) throw new HttpError(404, "NOT_FOUND", "Contract not found");
    if (existing.status === "TERMINATED" || existing.status === "RENEWED") {
      throw new HttpError(409, "INVALID_STATE", "Historical contracts cannot be edited");
    }

    const merged = {
      customerId: body.customerId ?? existing.customerId,
      productId: body.productId ?? existing.productId,
      quantity: body.quantity ?? Number(existing.quantity),
      unitPrice: body.unitPrice ?? Number(existing.unitPrice),
      customerPhone: body.customerPhone ?? existing.customerPhone,
      building: body.building ?? existing.building,
      block: body.block !== undefined ? body.block : existing.block,
      floor: body.floor ?? existing.floor,
      apartment: body.apartment ?? existing.apartment,
      startDate: body.startDate ?? dateOnly(existing.startDate),
      endDate: body.endDate ?? dateOnly(existing.endDate),
      paymentArrangement: body.paymentArrangement ?? existing.paymentArrangement,
      deliveryArrangement:
        body.deliveryArrangement !== undefined ? body.deliveryArrangement : existing.deliveryArrangement,
      deliveryDays: body.deliveryDays !== undefined ? body.deliveryDays : existing.deliveryDays,
      notes: body.notes !== undefined ? body.notes : existing.notes,
    };
    const { start, end } = resolveRange(merged.startDate, merged.endDate);
    const snapshot = await resolveSnapshot(tx, merged);

    await tx.milkContract.update({
      where: { id },
      data: {
        customerId: merged.customerId,
        customerPhone: merged.customerPhone,
        building: merged.building,
        block: merged.block,
        floor: merged.floor,
        apartment: merged.apartment,
        productId: merged.productId,
        startDate: start,
        endDate: end,
        paymentArrangement: merged.paymentArrangement,
        deliveryArrangement: merged.deliveryArrangement,
        deliveryDays: merged.deliveryDays,
        notes: merged.notes,
        updatedById: res.locals.staff.id,
        ...snapshot,
      },
    });

    await tx.contractHistory.create({
      data: {
        contractId: id,
        action: "UPDATED",
        changedById: res.locals.staff.id,
        changedByName: res.locals.staff.username,
        note: "Contract details updated",
        details: { fields: Object.keys(body) },
      },
    });

    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "CONTRACT_UPDATED",
      entity: "MilkContract",
      entityId: id,
      details: { fields: Object.keys(body) },
      ip: clientIp(req),
    });

    return tx.milkContract.findUniqueOrThrow({ where: { id }, include: contractInclude });
  });

  res.json(ok(serializeContract(updated, window)));
});

contractsRouter.post("/:id/activate", requireStaff("contracts.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const window = await getExpiryWindow();

  const updated = await db.$transaction(async (tx) => {
    const existing = await tx.milkContract.findUnique({ where: { id } });
    if (!existing) throw new HttpError(404, "NOT_FOUND", "Contract not found");
    if (existing.status === "ACTIVE") {
      return tx.milkContract.findUniqueOrThrow({ where: { id }, include: contractInclude });
    }
    if (existing.status !== "DRAFT") {
      throw new HttpError(409, "INVALID_STATE", `Cannot activate a contract that is ${existing.status}`);
    }
    if (existing.endDate < window.today) {
      throw new HttpError(409, "INVALID_STATE", "Contract end date has already passed");
    }

    await tx.milkContract.update({
      where: { id },
      data: { status: "ACTIVE", updatedById: res.locals.staff.id },
    });
    await tx.contractHistory.create({
      data: {
        contractId: id,
        action: "ACTIVATED",
        changedById: res.locals.staff.id,
        changedByName: res.locals.staff.username,
        note: "Contract activated",
      },
    });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "CONTRACT_ACTIVATED",
      entity: "MilkContract",
      entityId: id,
      ip: clientIp(req),
    });

    const customer = await tx.customer.findUniqueOrThrow({ where: { id: existing.customerId } });
    await queueNotification(tx, {
      dedupeKey: `contract:activated:${id}`,
      chatId: customer.telegramId,
      text: `Your milk contract ${formatContractNumber(existing.contractNumber)} is now active.`,
    });

    return tx.milkContract.findUniqueOrThrow({ where: { id }, include: contractInclude });
  });

  await flushPendingNotifications().catch(() => {});
  res.json(ok(serializeContract(updated, window)));
});

contractsRouter.post("/:id/deactivate", requireStaff("contracts.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const window = await getExpiryWindow();

  const updated = await db.$transaction(async (tx) => {
    const existing = await tx.milkContract.findUnique({ where: { id } });
    if (!existing) throw new HttpError(404, "NOT_FOUND", "Contract not found");
    if (existing.status === "DRAFT") {
      return tx.milkContract.findUniqueOrThrow({ where: { id }, include: contractInclude });
    }
    if (existing.status !== "ACTIVE") {
      throw new HttpError(409, "INVALID_STATE", `Cannot deactivate a contract that is ${existing.status}`);
    }

    await tx.milkContract.update({
      where: { id },
      data: { status: "DRAFT", updatedById: res.locals.staff.id },
    });
    await tx.contractHistory.create({
      data: {
        contractId: id,
        action: "DEACTIVATED",
        changedById: res.locals.staff.id,
        changedByName: res.locals.staff.username,
        note: "Contract deactivated and returned to draft",
      },
    });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "CONTRACT_DEACTIVATED",
      entity: "MilkContract",
      entityId: id,
      ip: clientIp(req),
    });

    return tx.milkContract.findUniqueOrThrow({ where: { id }, include: contractInclude });
  });

  res.json(ok(serializeContract(updated, window)));
});

contractsRouter.post("/:id/terminate", requireStaff("contracts.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = terminateContractSchema.parse(req.body ?? {});
  const window = await getExpiryWindow();

  const updated = await db.$transaction(async (tx) => {
    const existing = await tx.milkContract.findUnique({ where: { id } });
    if (!existing) throw new HttpError(404, "NOT_FOUND", "Contract not found");
    if (existing.status === "TERMINATED") {
      return tx.milkContract.findUniqueOrThrow({ where: { id }, include: contractInclude });
    }
    if (existing.status === "RENEWED") {
      throw new HttpError(409, "INVALID_STATE", "A renewed contract cannot be terminated");
    }

    await tx.milkContract.update({
      where: { id },
      data: {
        status: "TERMINATED",
        terminatedAt: new Date(),
        terminationReason: body.reason ?? existing.terminationReason,
        updatedById: res.locals.staff.id,
      },
    });
    await tx.contractHistory.create({
      data: {
        contractId: id,
        action: "TERMINATED",
        changedById: res.locals.staff.id,
        changedByName: res.locals.staff.username,
        note: body.reason ?? "Contract terminated",
      },
    });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "CONTRACT_TERMINATED",
      entity: "MilkContract",
      entityId: id,
      details: { reason: body.reason ?? null },
      ip: clientIp(req),
    });

    const customer = await tx.customer.findUniqueOrThrow({ where: { id: existing.customerId } });
    await queueNotification(tx, {
      dedupeKey: `contract:terminated:${id}`,
      chatId: customer.telegramId,
      text: `Your milk contract ${formatContractNumber(existing.contractNumber)} has been terminated.${body.reason ? ` Reason: ${body.reason}` : ""}`,
    });

    return tx.milkContract.findUniqueOrThrow({ where: { id }, include: contractInclude });
  });

  await flushPendingNotifications().catch(() => {});
  res.json(ok(serializeContract(updated, window)));
});

contractsRouter.post("/:id/renew", requireStaff("contracts.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = renewContractSchema.parse(req.body ?? {});
  const window = await getExpiryWindow();

  const created = await db.$transaction(async (tx) => {
    const previous = await tx.milkContract.findUnique({ where: { id } });
    if (!previous) throw new HttpError(404, "NOT_FOUND", "Contract not found");
    if (previous.status === "TERMINATED") {
      throw new HttpError(409, "INVALID_STATE", "A terminated contract cannot be renewed");
    }
    if (previous.status === "RENEWED") {
      throw new HttpError(409, "INVALID_STATE", "This contract has already been renewed");
    }

    const previousDurationDays = Math.max(
      1,
      Math.round((previous.endDate.getTime() - previous.startDate.getTime()) / 86_400_000),
    );
    const startDate = body.startDate ?? dateOnly(addDays(previous.endDate, 1));
    const endDate = body.endDate ?? dateOnly(addDays(parseDateOnly(startDate), previousDurationDays));
    const { start, end } = resolveRange(startDate, endDate);
    const status: ContractStatus = body.status ?? "ACTIVE";
    if (status === "ACTIVE" && end < window.today) {
      throw new HttpError(400, "VALIDATION", "An active contract must end today or later");
    }

    const quantity = fromMilli(toMilli(body.quantity ?? Number(previous.quantity)));
    const unitPrice = fromCents(toCents(body.unitPrice ?? Number(previous.unitPrice)));
    const totalValue = fromCents(lineTotalCents(unitPrice, quantity));
    const now = new Date();
    const previousNumber = formatContractNumber(previous.contractNumber);

    const next = await tx.milkContract.create({
      data: {
        customerId: previous.customerId,
        customerName: previous.customerName,
        customerPhone: previous.customerPhone,
        building: previous.building,
        block: previous.block,
        floor: previous.floor,
        apartment: previous.apartment,
        productId: previous.productId,
        productName: previous.productName,
        unitLabel: previous.unitLabel,
        quantity,
        unitPrice,
        totalValue,
        startDate: start,
        endDate: end,
        paymentArrangement: body.paymentArrangement ?? previous.paymentArrangement,
        deliveryArrangement:
          body.deliveryArrangement !== undefined ? body.deliveryArrangement : previous.deliveryArrangement,
        deliveryDays: body.deliveryDays !== undefined ? body.deliveryDays : previous.deliveryDays,
        notes: body.notes !== undefined ? body.notes : previous.notes,
        status,
        renewedFromId: previous.id,
        renewalDate: now,
        createdById: res.locals.staff.id,
        updatedById: res.locals.staff.id,
        history: {
          create: {
            action: "RENEWED",
            changedById: res.locals.staff.id,
            changedByName: res.locals.staff.username,
            note: `Renewed from ${previousNumber}`,
            details: { previousContractId: previous.id, previousContractNumber: previousNumber },
          },
        },
      },
    });

    await tx.milkContract.update({
      where: { id: previous.id },
      data: { status: "RENEWED", renewalDate: now, updatedById: res.locals.staff.id },
    });
    await tx.contractHistory.create({
      data: {
        contractId: previous.id,
        action: "RENEWED",
        changedById: res.locals.staff.id,
        changedByName: res.locals.staff.username,
        note: `Renewed as ${formatContractNumber(next.contractNumber)}`,
        details: {
          renewedContractId: next.id,
          renewedContractNumber: formatContractNumber(next.contractNumber),
        },
      },
    });

    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "CONTRACT_RENEWED",
      entity: "MilkContract",
      entityId: next.id,
      details: {
        previousContractId: previous.id,
        previousContractNumber: previousNumber,
        newContractNumber: formatContractNumber(next.contractNumber),
        totalValue,
      },
      ip: clientIp(req),
    });

    const customer = await tx.customer.findUniqueOrThrow({ where: { id: previous.customerId } });
    await queueNotification(tx, {
      dedupeKey: `contract:renewed:${next.id}`,
      chatId: customer.telegramId,
      text:
        `Your milk contract has been renewed.\n` +
        `New contract: ${formatContractNumber(next.contractNumber)}\n` +
        `Period: ${startDate} to ${endDate}.`,
    });

    return tx.milkContract.findUniqueOrThrow({ where: { id: next.id }, include: contractInclude });
  });

  await flushPendingNotifications().catch(() => {});
  res.status(201).json(ok(serializeContract(created, window)));
});
