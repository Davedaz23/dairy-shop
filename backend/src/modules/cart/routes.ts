import { Router } from "express";
import { z } from "zod";
import { db } from "../../database/db.js";
import { HttpError, ok } from "../../utils/http.js";
import { fromCents, lineTotalCents, toCents, toMilli } from "../../utils/money.js";

export const cartRouter = Router();

const quoteSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        productId: z.string().uuid(),
        quantity: z.coerce.number().positive().max(10_000),
      }),
    )
    .max(50),
  fulfillment: z.enum(["PICKUP", "DELIVERY"]).default("PICKUP"),
  buildingId: z.string().uuid().optional(),
});

cartRouter.post("/quote", async (req, res) => {
  const body = quoteSchema.parse(req.body);
  const merged = new Map<string, number>();
  for (const item of body.items) {
    merged.set(item.productId, (merged.get(item.productId) ?? 0) + toMilli(item.quantity));
  }

  const productIds = [...merged.keys()];
  const products = productIds.length
    ? await db.product.findMany({
        where: { id: { in: productIds } },
        include: {
          category: { select: { name: true, isActive: true } },
          unit: { select: { name: true, symbol: true } },
        },
      })
    : [];
  const byId = new Map(products.map((p) => [p.id, p]));

  let subtotalCents = 0;
  const lineItems = [];
  const issues: Array<{ productId: string; reason: string }> = [];

  for (const [productId, qtyMilli] of merged) {
    const p = byId.get(productId);
    if (!p) {
      issues.push({ productId, reason: "Product not found" });
      continue;
    }
    const available = p.isActive && p.isAvailable && p.category.isActive;
    const minMilli = toMilli(p.minOrderQuantity);
    const stockMilli = toMilli(p.stockQuantity);
    if (!available) {
      issues.push({ productId, reason: `${p.name} is unavailable` });
    } else if (qtyMilli < minMilli) {
      issues.push({ productId, reason: `Minimum order for ${p.name} is ${p.minOrderQuantity.toString()}` });
    } else if (qtyMilli > stockMilli) {
      issues.push({ productId, reason: `Only ${p.stockQuantity.toString()} ${p.unit.symbol} left for ${p.name}` });
    }

    const qty = qtyMilli / 1000;
    const lineCents = lineTotalCents(p.price, qty);
    subtotalCents += lineCents;
    lineItems.push({
      productId: p.id,
      name: p.name,
      nameAm: p.nameAm,
      unitPrice: p.price.toString(),
      quantity: qty,
      lineTotal: fromCents(lineCents),
      unitSymbol: p.unit.symbol,
      unitSize: p.unitSize.toString(),
      stockQuantity: p.stockQuantity.toString(),
      minOrderQuantity: p.minOrderQuantity.toString(),
      available,
    });
  }

  let deliveryFeeCents = 0;
  if (body.fulfillment === "DELIVERY" && body.buildingId) {
    const building = await db.apartmentBuilding.findFirst({
      where: { id: body.buildingId, isActive: true, deliveryEnabled: true },
    });
    if (!building) {
      throw new HttpError(400, "VALIDATION", "Delivery is not available for the selected building");
    }
    deliveryFeeCents = toCents(building.deliveryFee);
  }

  res.json(
    ok({
      items: lineItems,
      issues,
      subtotal: fromCents(subtotalCents),
      deliveryFee: fromCents(deliveryFeeCents),
      total: fromCents(subtotalCents + deliveryFeeCents),
    }),
  );
});
