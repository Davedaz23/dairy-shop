import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../database/db.js";
import { requireStaff } from "../../middleware/auth.js";
import { recordAudit } from "../../utils/audit.js";
import { HttpError, ok } from "../../utils/http.js";
import { clientIp } from "../../utils/ip.js";

export const usersRouter = Router();

usersRouter.get("/roles", requireStaff("users.manage"), async (_req, res) => {
  const roles = await db.role.findMany({ orderBy: { name: "asc" } });
  res.json(ok(roles));
});

usersRouter.get("/", requireStaff("users.manage"), async (_req, res) => {
  const users = await db.adminUser.findMany({
    include: { role: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" },
  });
  res.json(
    ok(
      users.map((u) => ({
        id: u.id,
        username: u.username,
        fullName: u.fullName,
        role: u.role,
        telegramId: u.telegramId?.toString() ?? null,
        isActive: u.isActive,
        createdAt: u.createdAt.toISOString(),
      })),
    ),
  );
});

const createUserSchema = z.strictObject({
  username: z.string().trim().toLowerCase().min(3).max(64).regex(/^[a-z0-9_.-]+$/),
  fullName: z.string().trim().min(1).max(100),
  password: z.string().min(12).max(72),
  roleId: z.string().uuid(),
  telegramId: z.string().trim().regex(/^\d{1,20}$/).nullable().optional(),
  isActive: z.boolean().optional(),
});

usersRouter.post("/", requireStaff("users.manage"), async (req, res) => {
  const body = createUserSchema.parse(req.body);
  const role = await db.role.findUnique({ where: { id: body.roleId } });
  if (!role) throw new HttpError(400, "VALIDATION", "Role not found");

  const passwordHash = await bcrypt.hash(body.password, 12);
  const created = await db.$transaction(async (tx) => {
    const u = await tx.adminUser.create({
      data: {
        username: body.username,
        fullName: body.fullName,
        passwordHash,
        roleId: role.id,
        telegramId: body.telegramId ? BigInt(body.telegramId) : null,
        isActive: body.isActive ?? true,
      },
      include: { role: { select: { id: true, name: true } } },
    });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "STAFF_USER_CREATED",
      entity: "AdminUser",
      entityId: u.id,
      details: { username: u.username, role: u.role.name },
      ip: clientIp(req),
    });
    return u;
  });

  res.status(201).json(
    ok({
      id: created.id,
      username: created.username,
      fullName: created.fullName,
      role: created.role,
      telegramId: created.telegramId?.toString() ?? null,
      isActive: created.isActive,
    }),
  );
});

const updateUserSchema = z.strictObject({
  fullName: z.string().trim().min(1).max(100).optional(),
  roleId: z.string().uuid().optional(),
  password: z.string().min(12).max(72).optional(),
  telegramId: z.string().trim().regex(/^\d{1,20}$/).nullable().optional(),
  isActive: z.boolean().optional(),
});

usersRouter.patch("/:id", requireStaff("users.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = updateUserSchema.parse(req.body);

  if (id === res.locals.staff.id && body.isActive === false) {
    throw new HttpError(400, "VALIDATION", "You cannot deactivate your own account");
  }

  const updated = await db.$transaction(async (tx) => {
    const u = await tx.adminUser.update({
      where: { id },
      data: {
        ...(body.fullName !== undefined ? { fullName: body.fullName } : {}),
        ...(body.roleId !== undefined ? { roleId: body.roleId } : {}),
        ...(body.password !== undefined ? { passwordHash: await bcrypt.hash(body.password, 12) } : {}),
        ...(body.telegramId !== undefined ? { telegramId: body.telegramId ? BigInt(body.telegramId) : null } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      },
      include: { role: { select: { id: true, name: true } } },
    });
    if (body.isActive === false) {
      await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "STAFF_USER_UPDATED",
      entity: "AdminUser",
      entityId: u.id,
      details: { fields: Object.keys(body).filter((k) => k !== "password") },
      ip: clientIp(req),
    });
    return u;
  });

  res.json(
    ok({
      id: updated.id,
      username: updated.username,
      fullName: updated.fullName,
      role: updated.role,
      telegramId: updated.telegramId?.toString() ?? null,
      isActive: updated.isActive,
    }),
  );
});
