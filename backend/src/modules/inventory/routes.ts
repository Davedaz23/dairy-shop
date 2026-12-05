import { Router } from "express";
import { z } from "zod";
import { db } from "../../database/db.js";
import { requireStaff } from "../../middleware/auth.js";
import { recordAudit } from "../../utils/audit.js";
import { ok } from "../../utils/http.js";
import { clientIp } from "../../utils/ip.js";
import { toMilli } from "../../utils/money.js";
import { addisDateString } from "../../utils/time.js";
import { getShopSettings } from "../settings/routes.js";
import { addStock, reduceStockManual } from "./service.js";

export const inventoryRouter = Router();

const restockSchema = z.strictObject({
  productId: z.string().uuid(),
  quantity: z.coerce.number().positive().max(1_000_000),
  batchNumber: z.string().trim().min(1).max(60).optional(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().trim().max(250).optional(),
});

const adjustSchema = z.strictObject({
  productId: z.string().uuid(),
  direction: z.enum(["IN", "OUT"]),
  type: z.enum(["ADJUSTMENT", "EXPIRED", "DAMAGED"]),
  quantity: z.coerce.number().positive().max(1_000_000),
  batchId: z.string().uuid().optional(),
  batchNumber: z.string().trim().min(1).max(60).optional(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().trim().max(250).optional(),
});

inventoryRouter.get("/", requireStaff(["inventory.manage", "products.manage", "reports.view"]), async (_req, res) => {
  const products = await db.product.findMany({
    include: {
      category: { select: { id: true, name: true } },
      unit: { select: { id: true, name: true, symbol: true } },
      batches: {
        where: { remainingQuantity: { gt: 0 } },
        orderBy: { expiryDate: "asc" },
      },
    },
    orderBy: [{ category: { sortOrder: "asc" } }, { name: "asc" }],
  });

  res.json(
    ok(
      products.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        unit: p.unit,
        unitSize: p.unitSize.toString(),
        stockQuantity: p.stockQuantity.toString(),
        lowStockThreshold: p.lowStockThreshold.toString(),
        isLowStock: Number(p.stockQuantity) <= Number(p.lowStockThreshold),
        tracksBatches: p.tracksBatches,
        isActive: p.isActive,
        isAvailable: p.isAvailable,
        batches: p.batches.map((b) => ({
          id: b.id,
          batchNumber: b.batchNumber,
          quantityReceived: b.quantityReceived.toString(),
          remainingQuantity: b.remainingQuantity.toString(),
          purchaseDate: b.purchaseDate.toISOString().slice(0, 10),
          expiryDate: b.expiryDate.toISOString().slice(0, 10),
        })),
      })),
    ),
  );
});

inventoryRouter.get("/movements", requireStaff(["inventory.manage", "reports.view"]), async (req, res) => {
  const productId = typeof req.query.productId === "string" ? z.string().uuid().parse(req.query.productId) : undefined;
  const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 80) || 80));

  const movements = await db.inventoryMovement.findMany({
    where: productId ? { productId } : undefined,
    include: {
      product: { select: { id: true, name: true, unit: { select: { symbol: true } } } },
      batch: { select: { id: true, batchNumber: true, expiryDate: true } },
    },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  res.json(
    ok(
      movements.map((m) => ({
        id: m.id,
        productId: m.productId,
        productName: m.product.name,
        unitSymbol: m.product.unit.symbol,
        batchNumber: m.batch?.batchNumber ?? null,
        orderId: m.orderId,
        type: m.type,
        quantity: m.quantity.toString(),
        note: m.note,
        createdAt: m.createdAt.toISOString(),
      })),
    ),
  );
});

inventoryRouter.get("/alerts", requireStaff(["dashboard.view", "inventory.manage", "reports.view"]), async (_req, res) => {
  const settings = await getShopSettings();
  const todayStr = addisDateString();
  const cutoff = new Date(`${todayStr}T00:00:00.000Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() + settings.expiryWarningDays);

  const [products, expiringBatches] = await Promise.all([
    db.product.findMany({
      where: { isActive: true },
      include: { unit: { select: { symbol: true } } },
      orderBy: { stockQuantity: "asc" },
    }),
    db.productBatch.findMany({
      where: { remainingQuantity: { gt: 0 }, expiryDate: { lte: cutoff } },
      include: { product: { select: { id: true, name: true, unit: { select: { symbol: true } } } } },
      orderBy: { expiryDate: "asc" },
    }),
  ]);

  const lowStock = products
    .filter((p) => Number(p.stockQuantity) <= Number(p.lowStockThreshold))
    .map((p) => ({
      id: p.id,
      name: p.name,
      unitSymbol: p.unit.symbol,
      stockQuantity: p.stockQuantity.toString(),
      lowStockThreshold: p.lowStockThreshold.toString(),
    }));

  const expiring = expiringBatches.map((b) => {
    const expStr = b.expiryDate.toISOString().slice(0, 10);
    return {
      batchId: b.id,
      productId: b.productId,
      productName: b.product.name,
      unitSymbol: b.product.unit.symbol,
      batchNumber: b.batchNumber,
      remainingQuantity: b.remainingQuantity.toString(),
      expiryDate: expStr,
      isExpired: expStr < todayStr,
    };
  });

  res.json(ok({ lowStock, expiring, expiryWarningDays: settings.expiryWarningDays }));
});

inventoryRouter.post("/restock", requireStaff("inventory.manage"), async (req, res) => {
  const body = restockSchema.parse(req.body);
  const movement = await db.$transaction(async (tx) => {
    const m = await addStock(tx, {
      productId: body.productId,
      quantityMilli: toMilli(body.quantity),
      type: "PURCHASE",
      batchNumber: body.batchNumber,
      purchaseDate: body.purchaseDate,
      expiryDate: body.expiryDate,
      note: body.note,
      actorId: res.locals.staff.id,
    });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "INVENTORY_RESTOCK",
      entity: "Product",
      entityId: body.productId,
      details: { quantity: body.quantity, batchNumber: body.batchNumber, expiryDate: body.expiryDate },
      ip: clientIp(req),
    });
    return m;
  });
  res.status(201).json(ok({ id: movement.id, quantity: movement.quantity.toString() }));
});

inventoryRouter.post("/adjust", requireStaff("inventory.manage"), async (req, res) => {
  const body = adjustSchema.parse(req.body);
  const qtyMilli = toMilli(body.quantity);

  const movement = await db.$transaction(async (tx) => {
    const m =
      body.direction === "IN"
        ? await addStock(tx, {
            productId: body.productId,
            quantityMilli: qtyMilli,
            type: "ADJUSTMENT",
            batchNumber: body.batchNumber,
            purchaseDate: body.purchaseDate,
            expiryDate: body.expiryDate,
            note: body.note,
            actorId: res.locals.staff.id,
          })
        : await reduceStockManual(tx, {
            productId: body.productId,
            quantityMilli: qtyMilli,
            type: body.type,
            batchId: body.batchId,
            note: body.note,
            actorId: res.locals.staff.id,
          });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "INVENTORY_ADJUSTED",
      entity: "Product",
      entityId: body.productId,
      details: { direction: body.direction, type: body.type, quantity: body.quantity, note: body.note },
      ip: clientIp(req),
    });
    return m;
  });

  res.status(201).json(ok({ id: movement.id, quantity: movement.quantity.toString() }));
});
