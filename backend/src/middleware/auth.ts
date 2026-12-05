import type { RequestHandler } from "express";
import { db } from "../database/db.js";
import { verifyAccess } from "../modules/auth/tokens.js";
import { HttpError } from "../utils/http.js";

function claims(header: string | undefined) {
  const token = header?.startsWith("Bearer ") ? header.slice(7) : "";
  const payload = token ? verifyAccess(token) : null;
  if (!payload) throw new HttpError(401, "UNAUTHENTICATED", "Please sign in");
  return payload;
}

export const requireCustomer: RequestHandler = (req, res, next) => {
  const c = claims(req.headers.authorization);
  if (c.kind !== "customer") throw new HttpError(403, "FORBIDDEN", "Not allowed");
  res.locals.customerId = c.sub;
  next();
};

/** Reads role and status from the database, so disabling a user applies at once. */
export const requireStaff = (permission?: string | string[]): RequestHandler => async (req, res, next) => {
  const c = claims(req.headers.authorization);
  if (c.kind !== "staff") throw new HttpError(403, "FORBIDDEN", "Not allowed");
  const user = await db.adminUser.findUnique({
    where: { id: c.sub },
    include: { role: { include: { permissions: { include: { permission: true } } } } },
  });
  if (!user?.isActive) throw new HttpError(401, "UNAUTHENTICATED", "Please sign in");
  const permissions = user.role.permissions.map((p) => p.permission.code);
  const required = permission ? (Array.isArray(permission) ? permission : [permission]) : [];
  if (required.length > 0 && !required.some((p) => permissions.includes(p))) {
    throw new HttpError(403, "FORBIDDEN", "Not allowed");
  }
  res.locals.staff = { id: user.id, username: user.username, fullName: user.fullName, role: user.role.name, permissions };
  next();
};

export const requireCaller: RequestHandler = async (req, res, next) => {
  const c = claims(req.headers.authorization);
  if (c.kind === "customer") {
    res.locals.caller = { kind: "customer" as const, customerId: c.sub };
    return next();
  }
  const user = await db.adminUser.findUnique({
    where: { id: c.sub },
    include: { role: { include: { permissions: { include: { permission: true } } } } },
  });
  if (!user?.isActive) throw new HttpError(401, "UNAUTHENTICATED", "Please sign in");
  const permissions = user.role.permissions.map((p) => p.permission.code);
  res.locals.caller = {
    kind: "staff" as const,
    staff: { id: user.id, username: user.username, fullName: user.fullName, role: user.role.name, permissions },
  };
  next();
};
