import express, { Router } from "express";
import { z } from "zod";
import { db } from "../../database/db.js";
import { requireStaff } from "../../middleware/auth.js";
import { recordAudit } from "../../utils/audit.js";
import { HttpError, ok } from "../../utils/http.js";
import { clientIp } from "../../utils/ip.js";
import { toMilli } from "../../utils/money.js";
import { addStock } from "../inventory/service.js";

export const productsRouter = Router();
export const imagesRouter = Router();

const productCreateSchema = z.strictObject({
  categoryId: z.string().uuid(),
  unitId: z.string().uuid(),
  unitSize: z.coerce.number().positive().max(100_000).optional(),
  name: z.string().trim().min(1).max(120),
  nameAm: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  price: z.coerce.number().min(0).max(1_000_000),
  minOrderQuantity: z.coerce.number().positive().max(10_000).optional(),
  lowStockThreshold: z.coerce.number().min(0).max(100_000).optional(),
  tracksBatches: z.boolean().optional(),
  isActive: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
  initialStock: z.coerce.number().min(0).max(1_000_000).optional(),
  batchNumber: z.string().trim().min(1).max(60).optional(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const productUpdateSchema = productCreateSchema
  .omit({ initialStock: true, batchNumber: true, purchaseDate: true, expiryDate: true })
  .partial();

function serializeProduct(p: {
  id: string;
  categoryId: string;
  unitId: string;
  unitSize: { toString(): string };
  name: string;
  nameAm: string | null;
  description: string | null;
  imageId: string | null;
  price: { toString(): string };
  stockQuantity: { toString(): string };
  minOrderQuantity: { toString(): string };
  lowStockThreshold: { toString(): string };
  tracksBatches: boolean;
  isActive: boolean;
  isAvailable: boolean;
  isFeatured: boolean;
  category: { id: string; name: string; nameAm: string | null };
  unit: { id: string; name: string; symbol: string };
}) {
  const stockNum = Number(p.stockQuantity.toString());
  const minNum = Number(p.minOrderQuantity.toString());
  return {
    id: p.id,
    categoryId: p.categoryId,
    category: p.category,
    unitId: p.unitId,
    unit: p.unit,
    unitSize: p.unitSize.toString(),
    name: p.name,
    nameAm: p.nameAm,
    description: p.description,
    imageUrl: p.imageId ? `/api/v1/images/${p.imageId}` : null,
    price: p.price.toString(),
    stockQuantity: p.stockQuantity.toString(),
    minOrderQuantity: p.minOrderQuantity.toString(),
    lowStockThreshold: p.lowStockThreshold.toString(),
    tracksBatches: p.tracksBatches,
    isActive: p.isActive,
    isAvailable: p.isAvailable,
    isFeatured: p.isFeatured,
    canOrder: p.isActive && p.isAvailable && stockNum >= minNum,
  };
}

productsRouter.get("/", async (req, res) => {
  const includeAll = req.query.all === "1";
  const categoryId = typeof req.query.categoryId === "string" && req.query.categoryId
    ? z.string().uuid().parse(req.query.categoryId)
    : undefined;
  const featured = req.query.featured === "true";
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";

  const rows = await db.product.findMany({
    where: {
      ...(includeAll ? {} : { isActive: true, category: { isActive: true } }),
      ...(categoryId ? { categoryId } : {}),
      ...(featured ? { isFeatured: true } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { nameAm: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    include: {
      category: { select: { id: true, name: true, nameAm: true } },
      unit: { select: { id: true, name: true, symbol: true } },
    },
    orderBy: [{ isFeatured: "desc" }, { category: { sortOrder: "asc" } }, { name: "asc" }],
  });

  res.json(ok(rows.map(serializeProduct)));
});

productsRouter.get("/:id", async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const p = await db.product.findUnique({
    where: { id },
    include: {
      category: { select: { id: true, name: true, nameAm: true } },
      unit: { select: { id: true, name: true, symbol: true } },
    },
  });
  if (!p) throw new HttpError(404, "NOT_FOUND", "Product not found");
  res.json(ok(serializeProduct(p)));
});

productsRouter.post("/", requireStaff("products.manage"), async (req, res) => {
  const body = productCreateSchema.parse(req.body);
  const created = await db.$transaction(async (tx) => {
    const product = await tx.product.create({
      data: {
        categoryId: body.categoryId,
        unitId: body.unitId,
        unitSize: (body.unitSize ?? 1).toFixed(3),
        name: body.name,
        nameAm: body.nameAm ?? null,
        description: body.description ?? null,
        price: body.price.toFixed(2),
        minOrderQuantity: (body.minOrderQuantity ?? 1).toFixed(3),
        lowStockThreshold: (body.lowStockThreshold ?? 0).toFixed(3),
        tracksBatches: body.tracksBatches ?? false,
        isActive: body.isActive ?? true,
        isAvailable: body.isAvailable ?? true,
        isFeatured: body.isFeatured ?? false,
      },
      include: {
        category: { select: { id: true, name: true, nameAm: true } },
        unit: { select: { id: true, name: true, symbol: true } },
      },
    });

    if (body.initialStock && body.initialStock > 0) {
      await addStock(tx, {
        productId: product.id,
        quantityMilli: toMilli(body.initialStock),
        type: "INITIAL",
        batchNumber: body.batchNumber,
        purchaseDate: body.purchaseDate,
        expiryDate: body.expiryDate,
        note: "Initial stock",
        actorId: res.locals.staff.id,
      });
    }

    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "PRODUCT_CREATED",
      entity: "Product",
      entityId: product.id,
      details: { name: product.name, price: product.price.toString() },
      ip: clientIp(req),
    });

    return tx.product.findUniqueOrThrow({
      where: { id: product.id },
      include: {
        category: { select: { id: true, name: true, nameAm: true } },
        unit: { select: { id: true, name: true, symbol: true } },
      },
    });
  });

  res.status(201).json(ok(serializeProduct(created)));
});

productsRouter.patch("/:id", requireStaff("products.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = productUpdateSchema.parse(req.body);

  const updated = await db.$transaction(async (tx) => {
    const existing = await tx.product.findUnique({ where: { id } });
    if (!existing) throw new HttpError(404, "NOT_FOUND", "Product not found");

    const row = await tx.product.update({
      where: { id },
      data: {
        ...(body.categoryId !== undefined ? { categoryId: body.categoryId } : {}),
        ...(body.unitId !== undefined ? { unitId: body.unitId } : {}),
        ...(body.unitSize !== undefined ? { unitSize: body.unitSize.toFixed(3) } : {}),
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.nameAm !== undefined ? { nameAm: body.nameAm } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.price !== undefined ? { price: body.price.toFixed(2) } : {}),
        ...(body.minOrderQuantity !== undefined ? { minOrderQuantity: body.minOrderQuantity.toFixed(3) } : {}),
        ...(body.lowStockThreshold !== undefined ? { lowStockThreshold: body.lowStockThreshold.toFixed(3) } : {}),
        ...(body.tracksBatches !== undefined ? { tracksBatches: body.tracksBatches } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        ...(body.isAvailable !== undefined ? { isAvailable: body.isAvailable } : {}),
        ...(body.isFeatured !== undefined ? { isFeatured: body.isFeatured } : {}),
      },
      include: {
        category: { select: { id: true, name: true, nameAm: true } },
        unit: { select: { id: true, name: true, symbol: true } },
      },
    });

    const priceChanged = body.price !== undefined && existing.price.toString() !== row.price.toString();
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: priceChanged ? "PRODUCT_PRICE_CHANGED" : "PRODUCT_UPDATED",
      entity: "Product",
      entityId: row.id,
      details: priceChanged
        ? { previousPrice: existing.price.toString(), newPrice: row.price.toString() }
        : { fields: Object.keys(body) },
      ip: clientIp(req),
    });

    return row;
  });

  res.json(ok(serializeProduct(updated)));
});

function detectImageMime(buf: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  return null;
}

productsRouter.put(
  "/:id/image",
  requireStaff("products.manage"),
  express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "512kb" }),
  async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw new HttpError(400, "VALIDATION", "Upload a JPEG, PNG, or WebP image (max 512 KB)");
    }
    const mimeType = detectImageMime(req.body);
    if (!mimeType) {
      throw new HttpError(400, "VALIDATION", "Unsupported image format");
    }

    const imageId = await db.$transaction(async (tx) => {
      const product = await tx.product.findUnique({ where: { id } });
      if (!product) throw new HttpError(404, "NOT_FOUND", "Product not found");

      const img = await tx.productImage.create({
        data: { mimeType, data: new Uint8Array(req.body) },
      });
      await tx.product.update({ where: { id }, data: { imageId: img.id } });
      if (product.imageId) {
        await tx.productImage.delete({ where: { id: product.imageId } });
      }
      return img.id;
    });

    res.json(ok({ imageUrl: `/api/v1/images/${imageId}` }));
  },
);

productsRouter.delete("/:id/image", requireStaff("products.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  await db.$transaction(async (tx) => {
    const product = await tx.product.findUnique({ where: { id } });
    if (!product) throw new HttpError(404, "NOT_FOUND", "Product not found");
    if (product.imageId) {
      await tx.product.update({ where: { id }, data: { imageId: null } });
      await tx.productImage.delete({ where: { id: product.imageId } });
    }
  });
  res.json(ok(null));
});

imagesRouter.get("/:id", async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const img = await db.productImage.findUnique({ where: { id } });
  if (!img) throw new HttpError(404, "NOT_FOUND", "Image not found");
  res.setHeader("Content-Type", img.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, immutable");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.send(Buffer.from(img.data));
});
