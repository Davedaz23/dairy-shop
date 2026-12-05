import { Router } from "express";
import { z } from "zod";
import { db } from "../../database/db.js";
import { requireStaff } from "../../middleware/auth.js";
import { recordAudit } from "../../utils/audit.js";
import { HttpError, ok } from "../../utils/http.js";
import { clientIp } from "../../utils/ip.js";

export const apartmentsRouter = Router();

const buildingCreateSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  deliveryFee: z.coerce.number().min(0).max(100000),
  isActive: z.boolean().optional(),
  deliveryEnabled: z.boolean().optional(),
});

const buildingUpdateSchema = buildingCreateSchema.partial();

const blockSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  isActive: z.boolean().optional(),
});

apartmentsRouter.get("/", async (req, res) => {
  const includeAll = req.query.all === "1";
  const buildings = await db.apartmentBuilding.findMany({
    where: includeAll ? undefined : { isActive: true },
    include: {
      blocks: {
        where: includeAll ? undefined : { isActive: true },
        orderBy: { name: "asc" },
      },
    },
    orderBy: { name: "asc" },
  });
  res.json(
    ok(
      buildings.map((b) => ({
        ...b,
        deliveryFee: b.deliveryFee.toString(),
      })),
    ),
  );
});

apartmentsRouter.post("/", requireStaff("apartments.manage"), async (req, res) => {
  const body = buildingCreateSchema.parse(req.body);
  const building = await db.$transaction(async (tx) => {
    const created = await tx.apartmentBuilding.create({
      data: {
        name: body.name,
        deliveryFee: body.deliveryFee.toFixed(2),
        isActive: body.isActive ?? true,
        deliveryEnabled: body.deliveryEnabled ?? true,
      },
      include: { blocks: true },
    });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "BUILDING_CREATED",
      entity: "ApartmentBuilding",
      entityId: created.id,
      details: { name: created.name, deliveryFee: created.deliveryFee.toString() },
      ip: clientIp(req),
    });
    return created;
  });
  res.status(201).json(ok({ ...building, deliveryFee: building.deliveryFee.toString() }));
});

apartmentsRouter.patch("/:id", requireStaff("apartments.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = buildingUpdateSchema.parse(req.body);
  const updated = await db.$transaction(async (tx) => {
    const row = await tx.apartmentBuilding.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.deliveryFee !== undefined ? { deliveryFee: body.deliveryFee.toFixed(2) } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        ...(body.deliveryEnabled !== undefined ? { deliveryEnabled: body.deliveryEnabled } : {}),
      },
      include: { blocks: { orderBy: { name: "asc" } } },
    });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "BUILDING_UPDATED",
      entity: "ApartmentBuilding",
      entityId: row.id,
      details: body,
      ip: clientIp(req),
    });
    return row;
  });
  res.json(ok({ ...updated, deliveryFee: updated.deliveryFee.toString() }));
});

apartmentsRouter.post("/:id/blocks", requireStaff("apartments.manage"), async (req, res) => {
  const buildingId = z.string().uuid().parse(req.params.id);
  const body = blockSchema.parse(req.body);
  const building = await db.apartmentBuilding.findUnique({ where: { id: buildingId } });
  if (!building) throw new HttpError(404, "NOT_FOUND", "Building not found");

  const block = await db.$transaction(async (tx) => {
    const created = await tx.apartmentBlock.create({
      data: { buildingId, name: body.name, isActive: body.isActive ?? true },
    });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "BLOCK_CREATED",
      entity: "ApartmentBlock",
      entityId: created.id,
      details: { buildingId, name: created.name },
      ip: clientIp(req),
    });
    return created;
  });
  res.status(201).json(ok(block));
});

apartmentsRouter.patch("/:id/blocks/:blockId", requireStaff("apartments.manage"), async (req, res) => {
  const buildingId = z.string().uuid().parse(req.params.id);
  const blockId = z.string().uuid().parse(req.params.blockId);
  const body = blockSchema.partial().parse(req.body);

  const existing = await db.apartmentBlock.findFirst({ where: { id: blockId, buildingId } });
  if (!existing) throw new HttpError(404, "NOT_FOUND", "Block not found");

  const block = await db.apartmentBlock.update({ where: { id: blockId }, data: body });
  res.json(ok(block));
});
