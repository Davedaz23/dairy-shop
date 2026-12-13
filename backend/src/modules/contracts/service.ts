import { db } from "../../database/db.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { addisDateString } from "../../utils/time.js";
import { fromCents, fromMilli, lineTotalCents, toCents, toMilli } from "../../utils/money.js";
import { queueNotification, notifyAdmins } from "../notifications/service.js";
import { getShopSettings } from "../settings/routes.js";

export const contractInclude = {
  customer: { select: { id: true, firstName: true, lastName: true, username: true, phone: true } },
  renewedFrom: {
    select: { id: true, contractNumber: true, status: true, startDate: true, endDate: true },
  },
  renewals: {
    select: { id: true, contractNumber: true, status: true, startDate: true, endDate: true },
    orderBy: { createdAt: "asc" as const },
  },
  deliveries: {
    select: {
      id: true,
      contractId: true,
      deliveryDate: true,
      quantity: true,
      status: true,
      note: true,
      recordedById: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { deliveryDate: "asc" as const },
  },
} satisfies Prisma.MilkContractInclude;

export const contractDetailInclude = {
  ...contractInclude,
  history: { orderBy: { createdAt: "asc" as const } },
} satisfies Prisma.MilkContractInclude;

type ContractRow = Prisma.MilkContractGetPayload<{ include: typeof contractInclude }>;
type ContractDetailRow = Prisma.MilkContractGetPayload<{ include: typeof contractDetailInclude }>;

export type ExpiryWindow = { today: Date; cutoff: Date; warningDays: number };

export function formatContractNumber(contractNumber: number): string {
  return `MC-${String(contractNumber).padStart(6, "0")}`;
}

export function parseDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function dateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function addDays(value: Date, days: number): Date {
  const next = new Date(value);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export async function getExpiryWindow(): Promise<ExpiryWindow> {
  const settings = await getShopSettings();
  const today = parseDateOnly(addisDateString());
  return { today, cutoff: addDays(today, settings.expiryWarningDays), warningDays: settings.expiryWarningDays };
}

export function isInExpiryWindow(row: { status: string; endDate: Date }, window: ExpiryWindow): boolean {
  return row.status === "ACTIVE" && row.endDate >= window.today && row.endDate <= window.cutoff;
}

const WEEKDAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const WEEKDAY_SHORT = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEEKDAY_ALIASES: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

/**
 * Contracts are daily by default. When deliveryDays lists specific weekdays we
 * only call the contract due on those days.
 */
export function isContractDueOn(deliveryDays: string | null, date: Date): boolean {
  const text = (deliveryDays ?? "").toLowerCase();
  if (!text.trim() || text.includes("daily") || text.includes("every day") || text.includes("everyday")) {
    return true;
  }

  const tokens = text.split(/[^a-z]+/).filter(Boolean);
  const weekdays = tokens.map((token) => WEEKDAY_ALIASES[token]).filter((day): day is number => day !== undefined);
  if (weekdays.length === 0) return true;
  return weekdays.includes(date.getUTCDay());
}

function serializeContractDelivery(row: {
  id: string;
  contractId: string;
  deliveryDate: Date;
  quantity: Prisma.Decimal;
  status: string;
  note: string | null;
  recordedById: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    contractId: row.contractId,
    deliveryDate: dateOnly(row.deliveryDate),
    quantity: fromMilli(toMilli(row.quantity)),
    status: row.status,
    note: row.note,
    recordedById: row.recordedById,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function deliveryTotals(
  unitPrice: Prisma.Decimal | string | number,
  deliveries: Array<{ quantity: Prisma.Decimal; status: string }>,
) {
  const delivered = deliveries.filter((d) => d.status === "DELIVERED");
  const deliveredMilli = delivered.reduce((sum, d) => sum + toMilli(d.quantity), 0);
  const deliveredQuantity = fromMilli(deliveredMilli);
  return {
    deliveredQuantity,
    amountDue: fromCents(lineTotalCents(unitPrice, deliveredQuantity)),
    deliveryCount: delivered.length,
    skippedCount: deliveries.filter((d) => d.status === "SKIPPED").length,
    recordedCount: deliveries.length,
  };
}

function serializeContractRef(row: { id: string; contractNumber: number; status: string; startDate: Date; endDate: Date }) {
  return {
    id: row.id,
    contractNumber: formatContractNumber(row.contractNumber),
    status: row.status,
    startDate: dateOnly(row.startDate),
    endDate: dateOnly(row.endDate),
  };
}

export function serializeContract(row: ContractRow, window: ExpiryWindow) {
  const totals = deliveryTotals(row.unitPrice, row.deliveries);
  return {
    id: row.id,
    contractNumber: formatContractNumber(row.contractNumber),
    rawContractNumber: row.contractNumber,
    customerId: row.customerId,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    customer: {
      id: row.customer.id,
      name: [row.customer.firstName, row.customer.lastName].filter(Boolean).join(" "),
      username: row.customer.username,
      phone: row.customer.phone,
    },
    building: row.building,
    block: row.block,
    floor: row.floor,
    apartment: row.apartment,
    productId: row.productId,
    productName: row.productName,
    unitLabel: row.unitLabel,
    quantity: fromMilli(toMilli(row.quantity)),
    unitPrice: fromCents(toCents(row.unitPrice)),
    totalValue: fromCents(toCents(row.totalValue)),
    startDate: dateOnly(row.startDate),
    endDate: dateOnly(row.endDate),
    paymentArrangement: row.paymentArrangement,
    deliveryArrangement: row.deliveryArrangement,
    deliveryDays: row.deliveryDays,
    status: row.status,
    notes: row.notes,
    isExpiringSoon: isInExpiryWindow(row, window),
    renewedFrom: row.renewedFrom ? serializeContractRef(row.renewedFrom) : null,
    renewals: row.renewals.map(serializeContractRef),
    renewalDate: row.renewalDate?.toISOString() ?? null,
    terminatedAt: row.terminatedAt?.toISOString() ?? null,
    terminationReason: row.terminationReason,
    deliveries: row.deliveries.map(serializeContractDelivery),
    ...totals,
    settledAt: row.settledAt?.toISOString() ?? null,
    settledQuantity: row.settledQuantity === null ? null : fromMilli(toMilli(row.settledQuantity)),
    settledAmount: row.settledAmount === null ? null : fromCents(toCents(row.settledAmount)),
    settlementNote: row.settlementNote,
    paidAt: row.paidAt?.toISOString() ?? null,
    createdById: row.createdById,
    updatedById: row.updatedById,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeContractDetail(row: ContractDetailRow, window: ExpiryWindow) {
  return {
    ...serializeContract(row, window),
    history: row.history.map((h) => ({
      id: h.id,
      action: h.action,
      changedById: h.changedById,
      changedByName: h.changedByName,
      note: h.note,
      details: h.details,
      createdAt: h.createdAt.toISOString(),
    })),
  };
}

/**
 * Marks active contracts whose end date has passed as expired. It never renews
 * anything automatically and never touches terminated or renewed history.
 */
export async function expireOverdueContracts(window: ExpiryWindow): Promise<number> {
  const overdue = await db.milkContract.findMany({
    where: { status: "ACTIVE", endDate: { lt: window.today } },
    select: { id: true, contractNumber: true },
  });
  if (overdue.length === 0) return 0;

  let expired = 0;
  await db.$transaction(async (tx) => {
    for (const contract of overdue) {
      const result = await tx.milkContract.updateMany({
        where: { id: contract.id, status: "ACTIVE" },
        data: { status: "EXPIRED" },
      });
      if (result.count === 0) continue;
      await tx.contractHistory.create({
        data: {
          contractId: contract.id,
          action: "EXPIRED",
          changedByName: "System",
          note: "Contract end date passed",
        },
      });
      expired++;
    }
  });
  return expired;
}

/**
 * Queues optional Telegram reminders for active contracts approaching expiry.
 * Dedupe keys ensure each contract/date pair is only sent once.
 */
export async function queueContractExpiryReminders(window: ExpiryWindow): Promise<void> {
  const expiring = await db.milkContract.findMany({
    where: { status: "ACTIVE", endDate: { gte: window.today, lte: window.cutoff } },
    include: { customer: { select: { telegramId: true } } },
  });
  if (expiring.length === 0) return;

  try {
    await db.$transaction(async (tx) => {
      for (const contract of expiring) {
        const endDate = dateOnly(contract.endDate);
        const number = formatContractNumber(contract.contractNumber);
        await queueNotification(tx, {
          dedupeKey: `contract:expiring:${contract.id}:${endDate}`,
          chatId: contract.customer.telegramId,
          text: `Your milk contract ${number} expires on ${endDate}. Contact us to renew it.`,
        });
        await notifyAdmins(tx, {
          dedupeKeyPrefix: `admin:contract:expiring:${contract.id}:${endDate}`,
          text: `Milk contract ${number} for ${contract.customerName} expires on ${endDate}.`,
        });
      }
    });
  } catch {
    // Reminders are optional and must not break contract reads.
  }
}
