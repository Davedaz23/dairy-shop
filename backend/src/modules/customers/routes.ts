import { Router } from "express";
import { z } from "zod";
import { db } from "../../database/db.js";
import { requireCustomer, requireStaff } from "../../middleware/auth.js";
import { HttpError, ok } from "../../utils/http.js";

export const customersRouter = Router();

const addressSchema = z.strictObject({
  buildingId: z.string().uuid(),
  blockId: z.string().uuid().nullable().optional(),
  floor: z.string().trim().min(1).max(20),
  apartment: z.string().trim().min(1).max(30),
  phone: z.string().trim().min(7).max(25),
  instructions: z.string().trim().max(250).nullable().optional(),
});

customersRouter.get("/addresses", requireCustomer, async (_req, res) => {
  const rows = await db.customerAddress.findMany({
    where: { customerId: res.locals.customerId, isArchived: false },
    include: {
      building: { select: { id: true, name: true, deliveryFee: true, isActive: true, deliveryEnabled: true } },
      block: { select: { id: true, name: true, isActive: true } },
    },
    orderBy: { id: "asc" },
  });
  res.json(
    ok(
      rows.map((a) => ({
        ...a,
        building: { ...a.building, deliveryFee: a.building.deliveryFee.toString() },
      })),
    ),
  );
});

customersRouter.post("/addresses", requireCustomer, async (req, res) => {
  const body = addressSchema.parse(req.body);
  const building = await db.apartmentBuilding.findFirst({
    where: { id: body.buildingId, isActive: true },
  });
  if (!building) throw new HttpError(400, "VALIDATION", "Selected apartment building is not available");

  if (body.blockId) {
    const block = await db.apartmentBlock.findFirst({
      where: { id: body.blockId, buildingId: body.buildingId, isActive: true },
    });
    if (!block) throw new HttpError(400, "VALIDATION", "Selected block does not belong to this building");
  }

  const created = await db.customerAddress.create({
    data: {
      customerId: res.locals.customerId,
      buildingId: body.buildingId,
      blockId: body.blockId ?? null,
      floor: body.floor,
      apartment: body.apartment,
      phone: body.phone,
      instructions: body.instructions ?? null,
    },
    include: {
      building: { select: { id: true, name: true, deliveryFee: true, isActive: true, deliveryEnabled: true } },
      block: { select: { id: true, name: true, isActive: true } },
    },
  });

  res.status(201).json(
    ok({
      ...created,
      building: { ...created.building, deliveryFee: created.building.deliveryFee.toString() },
    }),
  );
});

customersRouter.delete("/addresses/:id", requireCustomer, async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const existing = await db.customerAddress.findFirst({
    where: { id, customerId: res.locals.customerId },
  });
  if (!existing) throw new HttpError(404, "NOT_FOUND", "Address not found");

  await db.customerAddress.update({ where: { id }, data: { isArchived: true } });
  res.json(ok(null));
});

customersRouter.get("/", requireStaff("customers.view"), async (req, res) => {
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
          building: { select: { id: true, name: true } },
          block: { select: { id: true, name: true } },
        },
      },
      _count: { select: { orders: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  res.json(
    ok(
      customers.map((c) => ({
        id: c.id,
        telegramId: c.telegramId.toString(),
        firstName: c.firstName,
        lastName: c.lastName,
        username: c.username,
        phone: c.phone,
        language: c.language,
        orderCount: c._count.orders,
        addresses: c.addresses,
        createdAt: c.createdAt.toISOString(),
      })),
    ),
  );
});
