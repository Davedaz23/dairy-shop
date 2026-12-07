import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { env } from "../../config/env.js";
import { db } from "../../database/db.js";
import { requireCustomer, requireStaff } from "../../middleware/auth.js";
import { recordAudit } from "../../utils/audit.js";
import { HttpError, ok } from "../../utils/http.js";
import { clientIp } from "../../utils/ip.js";
import * as session from "./adminSession.js";
import { validateInitData } from "./initData.js";
import { signAccess } from "./tokens.js";

export const authRouter = Router();

const COOKIE = "refresh_token";
const cookieOptions = {
  httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "strict" as const, path: "/api/v1/auth/admin",
};
const readCookie = (req: Request) =>
  req.headers.cookie?.split(";").map((c) => c.trim().split("=")).find(([k]) => k === COOKIE)?.[1];

const sendSession = (res: Response, s: { accessToken: string; refreshToken: string }) => {
  res.cookie(COOKIE, s.refreshToken, { ...cookieOptions, maxAge: session.REFRESH_DAYS * 864e5 });
  res.json(ok({ accessToken: s.accessToken }));
};

const loginLimit = rateLimit({
  windowMs: 15 * 60_000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false,
  keyGenerator: (req) => clientIp(req), validate: false,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many attempts. Try again later." } },
});

/** Cookie-based endpoints only accept requests from our own pages. */
function checkOrigin(req: Request) {
  const origin = req.headers.origin;
  if (!origin || !env.ALLOWED_ORIGINS.split(",").includes(origin)) {
    throw new HttpError(403, "FORBIDDEN", "Not allowed");
  }
}

authRouter.post("/telegram", async (req, res) => {
  const { initData } = z.strictObject({ initData: z.string().min(1).max(4096) }).parse(req.body);
  const tg = validateInitData(initData, env.TELEGRAM_BOT_TOKEN);
  if (!tg) throw new HttpError(401, "BAD_INIT_DATA", "Please reopen the shop from Telegram");
  const profile = { firstName: tg.first_name, lastName: tg.last_name ?? null, username: tg.username ?? null };
  const [customer, staff] = await Promise.all([
    db.customer.upsert({
      where: { telegramId: BigInt(tg.id) },
      update: profile,
      create: { ...profile, telegramId: BigInt(tg.id) },
    }),
    db.adminUser.findUnique({
      where: { telegramId: BigInt(tg.id) },
      select: { isActive: true, role: { select: { name: true } } },
    }),
  ]);
  res.json(ok({
    accessToken: signAccess({ sub: customer.id, kind: "customer" }, "1h"),
    customer: { firstName: customer.firstName, phone: customer.phone },
    staff: staff?.isActive ? { role: staff.role.name } : null,
  }));
});

authRouter.get("/me", requireCustomer, async (_req, res) => {
  const c = await db.customer.findUniqueOrThrow({ where: { id: res.locals.customerId } });
  res.json(ok({ firstName: c.firstName, username: c.username, phone: c.phone }));
});

authRouter.post("/admin/login", loginLimit, async (req, res) => {
  checkOrigin(req);
  const body = z.strictObject({ username: z.string().min(1).max(64), password: z.string().min(1).max(72) }).parse(req.body);
  sendSession(res, await session.login(body.username, body.password, clientIp(req)));
});

/** Sign staff in with the Telegram Mini App initData linked to their staff account. */
authRouter.post("/admin/telegram", async (req, res) => {
  const { initData } = z.strictObject({ initData: z.string().min(1).max(4096) }).parse(req.body);
  const tg = validateInitData(initData, env.TELEGRAM_BOT_TOKEN);
  if (!tg) throw new HttpError(401, "BAD_INIT_DATA", "Please reopen the admin panel from Telegram");

  const user = await db.adminUser.findUnique({ where: { telegramId: BigInt(tg.id) } });
  if (!user || !user.isActive) {
    await recordAudit(db, {
      action: "LOGIN_FAILED",
      entity: "AdminUser",
      entityId: user?.id,
      details: { method: "telegram" },
      ip: clientIp(req),
    });
    throw new HttpError(403, "FORBIDDEN", "This Telegram account is not linked to a staff account");
  }

  await db.adminUser.update({ where: { id: user.id }, data: { failedAttempts: 0, lockedUntil: null } });
  await recordAudit(db, {
    actorId: user.id,
    action: "LOGIN_SUCCESS",
    entity: "AdminUser",
    entityId: user.id,
    details: { method: "telegram" },
    ip: clientIp(req),
  });

  res.json(ok({ accessToken: signAccess({ sub: user.id, kind: "staff" }, "1h") }));
});

authRouter.post("/admin/refresh", async (req, res) => {
  checkOrigin(req);
  const token = readCookie(req);
  if (!token) throw new HttpError(401, "UNAUTHENTICATED", "Please sign in");
  sendSession(res, await session.rotate(token));
});

authRouter.post("/admin/logout", async (req, res) => {
  checkOrigin(req);
  const token = readCookie(req);
  if (token) await session.logout(token);
  res.clearCookie(COOKIE, cookieOptions).json(ok(null));
});

authRouter.get("/admin/me", requireStaff(), (_req, res) => {
  res.json(ok(res.locals.staff));
});
