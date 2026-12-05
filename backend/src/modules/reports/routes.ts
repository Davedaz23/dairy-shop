import { Router } from "express";
import { z } from "zod";
import { db } from "../../database/db.js";
import { requireStaff } from "../../middleware/auth.js";
import { ok } from "../../utils/http.js";
import { fromCents, toCents } from "../../utils/money.js";
import { addisDateString, addisRangeToUtc } from "../../utils/time.js";
import { flushPendingNotifications, notifyAdmins } from "../notifications/service.js";
import { getShopSettings } from "../settings/routes.js";

export const reportsRouter = Router();

reportsRouter.get("/dashboard", requireStaff(["dashboard.view", "orders.manage", "sales.walkin", "reports.view"]), async (_req, res) => {
  const today = addisDateString();
  const todayRange = addisRangeToUtc(today, today);
  const settings = await getShopSettings();
  const expiryCutoff = new Date(`${today}T00:00:00.000Z`);
  expiryCutoff.setUTCDate(expiryCutoff.getUTCDate() + settings.expiryWarningDays);

  const [
    todayDelivered,
    todayNonCancelledCount,
    pendingOrdersCount,
    completedOrdersTodayCount,
    deliveryOrdersCount,
    pickupOrdersCount,
    activeProducts,
    expiringBatches,
    outstandingOrders,
    pendingPaymentsCount,
  ] = await Promise.all([
    db.order.findMany({
      where: { status: "DELIVERED", completedAt: todayRange },
      select: { total: true },
    }),
    db.order.count({
      where: { status: { not: "CANCELLED" }, createdAt: todayRange },
    }),
    db.order.count({
      where: { status: { in: ["PENDING", "CONFIRMED", "PREPARING", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY"] } },
    }),
    db.order.count({
      where: { status: "DELIVERED", completedAt: todayRange },
    }),
    db.order.count({
      where: { fulfillment: "DELIVERY", status: { not: "CANCELLED" }, createdAt: todayRange },
    }),
    db.order.count({
      where: { fulfillment: "PICKUP", status: { not: "CANCELLED" }, createdAt: todayRange },
    }),
    db.product.findMany({
      where: { isActive: true },
      select: { id: true, name: true, stockQuantity: true, lowStockThreshold: true },
    }),
    db.productBatch.findMany({
      where: { remainingQuantity: { gt: 0 }, expiryDate: { lte: expiryCutoff } },
      include: { product: { select: { name: true } } },
    }),
    db.order.findMany({
      where: {
        status: { not: "CANCELLED" },
        paymentStatus: { in: ["UNPAID", "PENDING_VERIFICATION", "PARTIALLY_PAID"] },
      },
      select: { total: true },
    }),
    db.payment.count({ where: { status: "PENDING_VERIFICATION" } }),
  ]);

  const lowStockProducts = activeProducts.filter((p) => Number(p.stockQuantity) <= Number(p.lowStockThreshold));
  const todaySalesCents = todayDelivered.reduce((sum, o) => sum + toCents(o.total), 0);
  const outstandingAmountCents = outstandingOrders.reduce((sum, o) => sum + toCents(o.total), 0);

  // Opportunistically queue daily inventory/expiry notifications for admins and flush outbox.
  if (lowStockProducts.length > 0 || expiringBatches.length > 0) {
    await db.$transaction(async (tx) => {
      if (lowStockProducts.length > 0) {
        const names = lowStockProducts.slice(0, 5).map((p) => `${p.name} (${p.stockQuantity.toString()})`).join(", ");
        await notifyAdmins(tx, {
          dedupeKeyPrefix: `alert:low_stock:${today}`,
          text: `Low stock warning (${lowStockProducts.length}): ${names}`,
        });
      }
      if (expiringBatches.length > 0) {
        const names = expiringBatches
          .slice(0, 5)
          .map((b) => `${b.product.name} [${b.batchNumber}] exp ${b.expiryDate.toISOString().slice(0, 10)}`)
          .join(", ");
        await notifyAdmins(tx, {
          dedupeKeyPrefix: `alert:expiring:${today}`,
          text: `Expiring dairy products (${expiringBatches.length}): ${names}`,
        });
      }
    }).catch(() => {});
  }
  await flushPendingNotifications().catch(() => {});

  res.json(
    ok({
      date: today,
      todaySales: fromCents(todaySalesCents),
      todayOrderCount: todayNonCancelledCount,
      pendingOrdersCount,
      completedOrdersTodayCount,
      deliveryOrdersTodayCount: deliveryOrdersCount,
      pickupOrdersTodayCount: pickupOrdersCount,
      lowStockCount: lowStockProducts.length,
      expiringBatchesCount: expiringBatches.length,
      outstandingPaymentsCount: outstandingOrders.length,
      outstandingPaymentsAmount: fromCents(outstandingAmountCents),
      pendingVerificationPaymentsCount: pendingPaymentsCount,
    }),
  );
});

function resolvePeriodRange(period?: string, fromParam?: string, toParam?: string): { from: string; to: string } {
  const today = addisDateString();
  if (period === "custom" && fromParam && toParam) {
    return { from: fromParam, to: toParam };
  }
  if (period === "weekly") {
    const d = new Date(`${today}T00:00:00.000Z`);
    d.setUTCDate(d.getUTCDate() - 6);
    return { from: d.toISOString().slice(0, 10), to: today };
  }
  if (period === "monthly") {
    return { from: `${today.slice(0, 7)}-01`, to: today };
  }
  return { from: fromParam ?? today, to: toParam ?? today };
}

reportsRouter.get("/sales", requireStaff("reports.view"), async (req, res) => {
  const period = typeof req.query.period === "string" ? z.enum(["daily", "weekly", "monthly", "custom"]).parse(req.query.period) : "daily";
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  const fromParam = typeof req.query.from === "string" && req.query.from ? z.string().regex(dateRegex).parse(req.query.from) : undefined;
  const toParam = typeof req.query.to === "string" && req.query.to ? z.string().regex(dateRegex).parse(req.query.to) : undefined;

  const { from, to } = resolvePeriodRange(period, fromParam, toParam);
  const range = addisRangeToUtc(from, to);

  // Cancelled or non-completed orders are strictly excluded from completed sales.
  const [orders, expenses] = await Promise.all([
    db.order.findMany({
      where: { status: "DELIVERED", completedAt: range },
      include: {
        items: true,
        paymentMethod: { select: { code: true, name: true } },
      },
      orderBy: { completedAt: "asc" },
    }),
    db.expense.findMany({
      where: {
        spentOn: {
          gte: new Date(`${from}T00:00:00.000Z`),
          lte: new Date(`${to}T00:00:00.000Z`),
        },
      },
    }),
  ]);

  let totalRevenueCents = 0;
  let totalDeliveryFeesCents = 0;

  const byChannel = {
    TELEGRAM: { count: 0, revenueCents: 0 },
    WALK_IN: { count: 0, revenueCents: 0 },
  };
  const byPaymentMethod = new Map<string, { name: string; count: number; revenueCents: number }>();
  const byProduct = new Map<string, { productId: string; productName: string; quantityMilli: number; revenueCents: number }>();
  const byCategory = new Map<string, { categoryName: string; quantityMilli: number; revenueCents: number }>();
  const dailyMap = new Map<string, { date: string; count: number; revenueCents: number }>();

  for (const o of orders) {
    const totalCents = toCents(o.total);
    const feeCents = toCents(o.deliveryFee);
    totalRevenueCents += totalCents;
    totalDeliveryFeesCents += feeCents;

    byChannel[o.channel].count++;
    byChannel[o.channel].revenueCents += totalCents;

    const pm = byPaymentMethod.get(o.paymentMethod.name) ?? { name: o.paymentMethod.name, count: 0, revenueCents: 0 };
    pm.count++;
    pm.revenueCents += totalCents;
    byPaymentMethod.set(o.paymentMethod.name, pm);

    const dayKey = addisDateString(o.completedAt ?? o.createdAt);
    const dayRow = dailyMap.get(dayKey) ?? { date: dayKey, count: 0, revenueCents: 0 };
    dayRow.count++;
    dayRow.revenueCents += totalCents;
    dailyMap.set(dayKey, dayRow);

    for (const item of o.items) {
      const lineCents = toCents(item.lineTotal);
      const qtyMilli = Math.round(Number(item.quantity) * 1000);

      const prod = byProduct.get(item.productId) ?? {
        productId: item.productId,
        productName: item.productName,
        quantityMilli: 0,
        revenueCents: 0,
      };
      prod.quantityMilli += qtyMilli;
      prod.revenueCents += lineCents;
      byProduct.set(item.productId, prod);

      const cat = byCategory.get(item.categoryName) ?? {
        categoryName: item.categoryName,
        quantityMilli: 0,
        revenueCents: 0,
      };
      cat.quantityMilli += qtyMilli;
      cat.revenueCents += lineCents;
      byCategory.set(item.categoryName, cat);
    }
  }

  const expensesCents = expenses.reduce((sum, e) => sum + toCents(e.amount), 0);

  res.json(
    ok({
      from,
      to,
      orderCount: orders.length,
      totalRevenue: fromCents(totalRevenueCents),
      totalDeliveryFees: fromCents(totalDeliveryFeesCents),
      expensesTotal: fromCents(expensesCents),
      netAfterExpenses: fromCents(totalRevenueCents - expensesCents),
      byChannel: {
        TELEGRAM: { count: byChannel.TELEGRAM.count, revenue: fromCents(byChannel.TELEGRAM.revenueCents) },
        WALK_IN: { count: byChannel.WALK_IN.count, revenue: fromCents(byChannel.WALK_IN.revenueCents) },
      },
      byPaymentMethod: [...byPaymentMethod.values()].map((m) => ({
        name: m.name,
        count: m.count,
        revenue: fromCents(m.revenueCents),
      })),
      byProduct: [...byProduct.values()]
        .sort((a, b) => b.revenueCents - a.revenueCents)
        .map((p) => ({
          productId: p.productId,
          productName: p.productName,
          quantity: (p.quantityMilli / 1000).toFixed(3),
          revenue: fromCents(p.revenueCents),
        })),
      byCategory: [...byCategory.values()]
        .sort((a, b) => b.revenueCents - a.revenueCents)
        .map((c) => ({
          categoryName: c.categoryName,
          quantity: (c.quantityMilli / 1000).toFixed(3),
          revenue: fromCents(c.revenueCents),
        })),
      dailySeries: [...dailyMap.values()].map((d) => ({
        date: d.date,
        count: d.count,
        revenue: fromCents(d.revenueCents),
      })),
    }),
  );
});

reportsRouter.get("/deliveries", requireStaff("reports.view"), async (req, res) => {
  const today = addisDateString();
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  const from = typeof req.query.from === "string" && req.query.from ? z.string().regex(dateRegex).parse(req.query.from) : `${today.slice(0, 7)}-01`;
  const to = typeof req.query.to === "string" && req.query.to ? z.string().regex(dateRegex).parse(req.query.to) : today;
  const range = addisRangeToUtc(from, to);

  const [deliveries, buildings] = await Promise.all([
    db.delivery.findMany({
      where: { order: { createdAt: range } },
      include: { order: { select: { addressSnapshot: true } } },
    }),
    db.apartmentBuilding.findMany({ select: { id: true, name: true } }),
  ]);

  const bNames = new Map(buildings.map((b) => [b.id, b.name]));
  const summary = { total: deliveries.length, completed: 0, pending: 0, failed: 0, cancelled: 0 };
  const byBuilding = new Map<
    string,
    { buildingId: string; buildingName: string; total: number; completed: number; pending: number; failed: number; cancelled: number }
  >();

  for (const d of deliveries) {
    const snap = (d.order.addressSnapshot ?? {}) as Record<string, unknown>;
    const name = String(snap.buildingName ?? bNames.get(d.buildingId) ?? "Unknown");
    const row = byBuilding.get(d.buildingId) ?? {
      buildingId: d.buildingId,
      buildingName: name,
      total: 0,
      completed: 0,
      pending: 0,
      failed: 0,
      cancelled: 0,
    };
    row.total++;

    if (d.status === "DELIVERED") {
      summary.completed++;
      row.completed++;
    } else if (d.status === "CANCELLED") {
      summary.cancelled++;
      row.cancelled++;
    } else if (d.status === "FAILED") {
      summary.failed++;
      row.failed++;
    } else {
      summary.pending++;
      row.pending++;
    }
    byBuilding.set(d.buildingId, row);
  }

  res.json(ok({ from, to, summary, byBuilding: [...byBuilding.values()].sort((a, b) => b.total - a.total) }));
});
