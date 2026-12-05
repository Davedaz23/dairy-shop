import { createHash, randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "../../database/db.js";
import { HttpError } from "../../utils/http.js";
import { signAccess } from "./tokens.js";

export const REFRESH_DAYS = 7;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const DUMMY_HASH = bcrypt.hashSync("no-such-user", 12);
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

async function issue(userId: string, familyId: string) {
  const refreshToken = randomBytes(32).toString("base64url");
  await db.refreshToken.create({
    data: { userId, familyId, tokenHash: sha256(refreshToken), expiresAt: new Date(Date.now() + REFRESH_DAYS * 864e5) },
  });
  return { accessToken: signAccess({ sub: userId, kind: "staff" }, "15m"), refreshToken };
}

export async function login(username: string, password: string, ip?: string) {
  const user = await db.adminUser.findUnique({ where: { username: username.toLowerCase() } });
  const matches = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  const locked = !!user?.lockedUntil && user.lockedUntil > new Date();

  if (!user || !user.isActive || locked || !matches) {
    if (user && !locked) {
      const { failedAttempts } = await db.adminUser.update({
        where: { id: user.id }, data: { failedAttempts: { increment: 1 } },
      });
      if (failedAttempts >= MAX_FAILURES) {
        await db.adminUser.update({
          where: { id: user.id },
          data: { failedAttempts: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) },
        });
      }
    }
    await db.auditLog.create({
      data: { actorId: user?.id, action: "LOGIN_FAILED", entity: "AdminUser", entityId: user?.id, ip },
    });
    throw new HttpError(401, "BAD_CREDENTIALS", "Wrong username or password, or the account is locked");
  }
  await db.adminUser.update({ where: { id: user.id }, data: { failedAttempts: 0, lockedUntil: null } });
  return issue(user.id, randomUUID());
}

/** One-time use. Reusing an old token revokes the whole session family. */
export async function rotate(token: string) {
  const row = await db.refreshToken.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
  const denied = new HttpError(401, "UNAUTHENTICATED", "Please sign in");
  if (!row) throw denied;
  const claimed = await db.refreshToken.updateMany({
    where: { id: row.id, revokedAt: null }, data: { revokedAt: new Date() },
  });
  if (claimed.count === 0) {
    await revokeFamily(row.familyId);
    throw denied;
  }
  if (row.expiresAt < new Date() || !row.user.isActive) throw denied;
  return issue(row.userId, row.familyId);
}

const revokeFamily = (familyId: string) =>
  db.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });

export async function logout(token: string) {
  const row = await db.refreshToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (row) await revokeFamily(row.familyId);
}
