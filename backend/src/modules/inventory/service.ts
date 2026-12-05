import type { MovementType, Prisma } from "../../generated/prisma/client.js";
import { HttpError } from "../../utils/http.js";
import { fromMilli, toMilli } from "../../utils/money.js";

type Tx = Prisma.TransactionClient;

export async function deductStock(
  tx: Tx,
  params: {
    productId: string;
    quantityMilli: number;
    movementType: Extract<MovementType, "TELEGRAM_ORDER" | "WALK_IN_SALE">;
    orderId: string;
    actorId?: string | null;
    note?: string;
    requireAvailable?: boolean;
  },
) {
  if (params.quantityMilli <= 0) {
    throw new HttpError(400, "VALIDATION", "Quantity must be positive");
  }
  const product = await tx.product.findUnique({ where: { id: params.productId } });
  if (!product) throw new HttpError(404, "NOT_FOUND", "Product not found");
  if (params.requireAvailable && (!product.isActive || !product.isAvailable)) {
    throw new HttpError(409, "PRODUCT_UNAVAILABLE", `${product.name} is currently unavailable`);
  }

  const qtyStr = fromMilli(params.quantityMilli);
  const affected = await tx.$executeRaw`
    UPDATE "Product"
    SET "stockQuantity" = "stockQuantity" - ${qtyStr}::numeric, "updatedAt" = NOW()
    WHERE "id" = ${params.productId}::uuid AND "stockQuantity" >= ${qtyStr}::numeric
  `;
  if (affected === 0) {
    throw new HttpError(409, "OUT_OF_STOCK", `Insufficient stock for ${product.name}`);
  }

  let remainingMilli = params.quantityMilli;

  if (product.tracksBatches) {
    const batches = await tx.productBatch.findMany({
      where: { productId: params.productId, remainingQuantity: { gt: 0 } },
      orderBy: [{ expiryDate: "asc" }, { purchaseDate: "asc" }],
    });
    for (const batch of batches) {
      if (remainingMilli <= 0) break;
      const availMilli = toMilli(batch.remainingQuantity);
      if (availMilli <= 0) continue;
      const takeMilli = Math.min(remainingMilli, availMilli);
      const takeStr = fromMilli(takeMilli);
      const batchUpdated = await tx.$executeRaw`
        UPDATE "ProductBatch"
        SET "remainingQuantity" = "remainingQuantity" - ${takeStr}::numeric
        WHERE "id" = ${batch.id}::uuid AND "remainingQuantity" >= ${takeStr}::numeric
      `;
      if (batchUpdated === 0) continue;
      await tx.inventoryMovement.create({
        data: {
          productId: params.productId,
          batchId: batch.id,
          orderId: params.orderId,
          type: params.movementType,
          quantity: `-${takeStr}`,
          note: params.note ?? null,
          createdById: params.actorId ?? null,
        },
      });
      remainingMilli -= takeMilli;
    }
  }

  if (remainingMilli > 0) {
    await tx.inventoryMovement.create({
      data: {
        productId: params.productId,
        batchId: null,
        orderId: params.orderId,
        type: params.movementType,
        quantity: `-${fromMilli(remainingMilli)}`,
        note: params.note ?? null,
        createdById: params.actorId ?? null,
      },
    });
  }
}

export async function restoreOrderStock(
  tx: Tx,
  params: { orderId: string; actorId?: string | null; note?: string },
) {
  const deductions = await tx.inventoryMovement.findMany({
    where: {
      orderId: params.orderId,
      type: { in: ["TELEGRAM_ORDER", "WALK_IN_SALE"] },
    },
  });

  for (const mov of deductions) {
    const qtyMilli = Math.abs(toMilli(mov.quantity));
    if (qtyMilli === 0) continue;
    const qtyStr = fromMilli(qtyMilli);

    await tx.$executeRaw`
      UPDATE "Product"
      SET "stockQuantity" = "stockQuantity" + ${qtyStr}::numeric, "updatedAt" = NOW()
      WHERE "id" = ${mov.productId}::uuid
    `;

    if (mov.batchId) {
      await tx.$executeRaw`
        UPDATE "ProductBatch"
        SET "remainingQuantity" = LEAST("quantityReceived", "remainingQuantity" + ${qtyStr}::numeric)
        WHERE "id" = ${mov.batchId}::uuid
      `;
    }

    await tx.inventoryMovement.create({
      data: {
        productId: mov.productId,
        batchId: mov.batchId,
        orderId: params.orderId,
        type: "CANCELLATION",
        quantity: qtyStr,
        note: params.note ?? "Order cancelled",
        createdById: params.actorId ?? null,
      },
    });
  }
}

export async function addStock(
  tx: Tx,
  params: {
    productId: string;
    quantityMilli: number;
    type: "INITIAL" | "PURCHASE" | "ADJUSTMENT";
    batchNumber?: string;
    purchaseDate?: string;
    expiryDate?: string;
    note?: string;
    actorId: string;
  },
) {
  if (params.quantityMilli <= 0) {
    throw new HttpError(400, "VALIDATION", "Quantity must be positive");
  }
  const product = await tx.product.findUnique({ where: { id: params.productId } });
  if (!product) throw new HttpError(404, "NOT_FOUND", "Product not found");

  if (product.tracksBatches && (!params.batchNumber || !params.expiryDate)) {
    throw new HttpError(400, "VALIDATION", "Batch number and expiry date are required for batch-tracked products");
  }

  const qtyStr = fromMilli(params.quantityMilli);
  await tx.$executeRaw`
    UPDATE "Product"
    SET "stockQuantity" = "stockQuantity" + ${qtyStr}::numeric, "updatedAt" = NOW()
    WHERE "id" = ${params.productId}::uuid
  `;

  let batchId: string | null = null;
  if (params.batchNumber && params.expiryDate) {
    const pDate = params.purchaseDate ? new Date(`${params.purchaseDate}T00:00:00.000Z`) : new Date();
    const eDate = new Date(`${params.expiryDate}T00:00:00.000Z`);
    const existing = await tx.productBatch.findUnique({
      where: { productId_batchNumber: { productId: params.productId, batchNumber: params.batchNumber } },
    });
    if (existing) {
      await tx.$executeRaw`
        UPDATE "ProductBatch"
        SET "quantityReceived" = "quantityReceived" + ${qtyStr}::numeric,
            "remainingQuantity" = "remainingQuantity" + ${qtyStr}::numeric
        WHERE "id" = ${existing.id}::uuid
      `;
      batchId = existing.id;
    } else {
      const batch = await tx.productBatch.create({
        data: {
          productId: params.productId,
          batchNumber: params.batchNumber,
          quantityReceived: qtyStr,
          remainingQuantity: qtyStr,
          purchaseDate: pDate,
          expiryDate: eDate,
        },
      });
      batchId = batch.id;
    }
  }

  const movement = await tx.inventoryMovement.create({
    data: {
      productId: params.productId,
      batchId,
      type: params.type,
      quantity: qtyStr,
      note: params.note ?? null,
      createdById: params.actorId,
    },
  });

  return movement;
}

export async function reduceStockManual(
  tx: Tx,
  params: {
    productId: string;
    quantityMilli: number;
    type: "ADJUSTMENT" | "EXPIRED" | "DAMAGED";
    batchId?: string;
    note?: string;
    actorId: string;
  },
) {
  if (params.quantityMilli <= 0) {
    throw new HttpError(400, "VALIDATION", "Quantity must be positive");
  }
  const product = await tx.product.findUnique({ where: { id: params.productId } });
  if (!product) throw new HttpError(404, "NOT_FOUND", "Product not found");

  const qtyStr = fromMilli(params.quantityMilli);
  const affected = await tx.$executeRaw`
    UPDATE "Product"
    SET "stockQuantity" = "stockQuantity" - ${qtyStr}::numeric, "updatedAt" = NOW()
    WHERE "id" = ${params.productId}::uuid AND "stockQuantity" >= ${qtyStr}::numeric
  `;
  if (affected === 0) {
    throw new HttpError(409, "OUT_OF_STOCK", `Cannot reduce stock below zero for ${product.name}`);
  }

  let resolvedBatchId: string | null = null;
  if (params.batchId) {
    const batchUpdated = await tx.$executeRaw`
      UPDATE "ProductBatch"
      SET "remainingQuantity" = "remainingQuantity" - ${qtyStr}::numeric
      WHERE "id" = ${params.batchId}::uuid AND "productId" = ${params.productId}::uuid AND "remainingQuantity" >= ${qtyStr}::numeric
    `;
    if (batchUpdated === 0) {
      throw new HttpError(409, "OUT_OF_STOCK", "Insufficient remaining quantity in selected batch");
    }
    resolvedBatchId = params.batchId;
  }

  return tx.inventoryMovement.create({
    data: {
      productId: params.productId,
      batchId: resolvedBatchId,
      type: params.type,
      quantity: `-${qtyStr}`,
      note: params.note ?? null,
      createdById: params.actorId,
    },
  });
}
