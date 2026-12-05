import { Router } from "express";
import { z } from "zod";
import { db } from "../../database/db.js";
import { requireStaff } from "../../middleware/auth.js";
import { recordAudit } from "../../utils/audit.js";
import { ok } from "../../utils/http.js";
import { clientIp } from "../../utils/ip.js";

export const categoriesRouter = Router();
export const unitsRouter = Router();

const categoryCreateSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  nameAm: z.string().trim().max(80).nullable().optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
  isActive: z.boolean().optional(),
});

const categoryUpdateSchema = categoryCreateSchema.partial();

categoriesRouter.get("/", async (req, res) => {
  const includeAll = req.query.all === "1";
  const rows = await db.productCategory.findMany({
    where: includeAll ? undefined : { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  res.json(ok(rows));
});

categoriesRouter.post("/", requireStaff("products.manage"), async (req, res) => {
  const body = categoryCreateSchema.parse(req.body);
  const created = await db.$transaction(async (tx) => {
    const cat = await tx.productCategory.create({
      data: {
        name: body.name,
        nameAm: body.nameAm ?? null,
        sortOrder: body.sortOrder ?? 0,
        isActive: body.isActive ?? true,
      },
    });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "CATEGORY_CREATED",
      entity: "ProductCategory",
      entityId: cat.id,
      details: { name: cat.name },
      ip: clientIp(req),
    });
    return cat;
  });
  res.status(201).json(ok(created));
});

categoriesRouter.patch("/:id", requireStaff("products.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = categoryUpdateSchema.parse(req.body);
  const updated = await db.$transaction(async (tx) => {
    const cat = await tx.productCategory.update({ where: { id }, data: body });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "CATEGORY_UPDATED",
      entity: "ProductCategory",
      entityId: cat.id,
      details: body,
      ip: clientIp(req),
    });
    return cat;
  });
  res.json(ok(updated));
});

const unitSchema = z.strictObject({
  name: z.string().trim().min(1).max(40),
  symbol: z.string().trim().min(1).max(20),
});

unitsRouter.get("/", async (_req, res) => {
  const units = await db.productUnit.findMany({ orderBy: { name: "asc" } });
  res.json(ok(units));
});

unitsRouter.post("/", requireStaff("products.manage"), async (req, res) => {
  const body = unitSchema.parse(req.body);
  const unit = await db.$transaction(async (tx) => {
    const u = await tx.productUnit.create({ data: body });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "UNIT_CREATED",
      entity: "ProductUnit",
      entityId: u.id,
      details: body,
      ip: clientIp(req),
    });
    return u;
  });
  res.status(201).json(ok(unit));
});

unitsRouter.patch("/:id", requireStaff("products.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = unitSchema.partial().parse(req.body);
  const unit = await db.productUnit.update({ where: { id }, data: body });
  res.json(ok(unit));
});
