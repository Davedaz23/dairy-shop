import { createHmac } from "node:crypto";
import bcrypt from "bcryptjs";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { db } from "../src/database/db.js";
import { validateInitData } from "../src/modules/auth/initData.js";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN!;
const ORIGIN = "https://shop.example";
const PASSWORD = "correct-horse-battery";

function initData(authDate = Math.floor(Date.now() / 1000), id = 42) {
  const p = new URLSearchParams({ auth_date: String(authDate), user: JSON.stringify({ id, first_name: "Abebe" }) });
  const check = [...p].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update(TOKEN).digest();
  p.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return p.toString();
}

const login = (username: string, password: string) =>
  request(app).post("/api/v1/auth/admin/login").set("Origin", ORIGIN).send({ username, password });
const refresh = (cookie: string) =>
  request(app).post("/api/v1/auth/admin/refresh").set("Origin", ORIGIN).set("Cookie", cookie);

beforeAll(async () => {
  // This suite deletes rows, so refuse to run against anything but a test database.
  if (!new URL(process.env.DATABASE_URL!).pathname.endsWith("_test")) throw new Error("DATABASE_URL must end in _test");
});
beforeEach(async () => {
  await db.contractHistory.deleteMany();
  await db.milkContract.deleteMany();
  await db.refreshToken.deleteMany();
  await db.auditLog.deleteMany();
  await db.adminUser.deleteMany();
  await db.customer.deleteMany();
  await db.telegramUpdate.deleteMany();
  for (const [username, roleName] of [["owner", "owner"], ["rider", "delivery"]] as const) {
    const role = await db.role.findUniqueOrThrow({ where: { name: roleName } });
    await db.adminUser.create({
      data: { username, fullName: username, roleId: role.id, passwordHash: await bcrypt.hash(PASSWORD, 4) },
    });
  }
});
afterAll(() => db.$disconnect());

describe("Telegram authentication", () => {
  it("accepts signed data", () => expect(validateInitData(initData(), TOKEN)?.id).toBe(42));
  it("rejects tampering", () => expect(validateInitData(initData().replace("Abebe", "Other"), TOKEN)).toBeNull());
  it("rejects another bot's token", () => expect(validateInitData(initData(), "999:other")).toBeNull());
  it("rejects expired data", () => expect(validateInitData(initData(Math.floor(Date.now() / 1000) - 7200), TOKEN)).toBeNull());
  it("rejects missing hash", () => expect(validateInitData("user=%7B%7D", TOKEN)).toBeNull());

  it("creates one customer and a working session", async () => {
    const first = await request(app).post("/api/v1/auth/telegram").send({ initData: initData() });
    await request(app).post("/api/v1/auth/telegram").send({ initData: initData() });
    expect(first.status).toBe(200);
    expect(await db.customer.count()).toBe(1);
    const me = await request(app).get("/api/v1/auth/me").auth(first.body.data.accessToken, { type: "bearer" });
    expect(me.body.data.firstName).toBe("Abebe");
    const asStaff = await request(app).get("/api/v1/auth/admin/me").auth(first.body.data.accessToken, { type: "bearer" });
    expect(asStaff.status).toBe(403);
  });
  it("refuses a client-supplied user id", async () => {
    const res = await request(app).post("/api/v1/auth/telegram").send({ initData: initData(), telegramId: 1 });
    expect(res.status).toBe(400);
  });
});

describe("Administrator authentication", () => {
  it("logs in with an httpOnly strict cookie", async () => {
    const res = await login("owner", PASSWORD);
    expect(res.status).toBe(200);
    expect(res.headers["set-cookie"]![0]).toMatch(/HttpOnly.*SameSite=Strict/);
    const me = await request(app).get("/api/v1/auth/admin/me").auth(res.body.data.accessToken, { type: "bearer" });
    expect(me.body.data.role).toBe("owner");
    expect(me.body.data.permissions).toContain("reports.view");
  });
  it("gives delivery staff no financial permissions", async () => {
    const res = await login("rider", PASSWORD);
    const me = await request(app).get("/api/v1/auth/admin/me").auth(res.body.data.accessToken, { type: "bearer" });
    expect(me.body.data.permissions).toEqual(["deliveries.own"]);
  });
  it("records failures and locks after five", async () => {
    for (let i = 0; i < 5; i++) expect((await login("owner", "wrong")).status).toBe(401);
    expect((await login("owner", PASSWORD)).status).toBe(401);
    expect(await db.auditLog.count({ where: { action: "LOGIN_FAILED" } })).toBe(6);
  });
  it("rotates refresh tokens and revokes the session on reuse", async () => {
    const old = (await login("owner", PASSWORD)).headers["set-cookie"]![0]!.split(";")[0]!;
    const rotated = await refresh(old);
    expect(rotated.status).toBe(200);
    const next = rotated.headers["set-cookie"]![0]!.split(";")[0]!;
    expect((await refresh(old)).status).toBe(401);
    expect((await refresh(next)).status).toBe(401);
  });
  it("rejects requests from a foreign origin", async () => {
    const res = await request(app).post("/api/v1/auth/admin/refresh").set("Origin", "https://evil.example");
    expect(res.status).toBe(403);
  });
  it("rejects anonymous access", async () => {
    expect((await request(app).get("/api/v1/auth/admin/me")).status).toBe(401);
  });
});

describe("Telegram administrator authentication", () => {
  const loginWithTelegram = (id: number) =>
    request(app).post("/api/v1/auth/admin/telegram").send({ initData: initData(undefined, id) });

  it("signs in a linked, active staff account", async () => {
    const owner = await db.adminUser.findUniqueOrThrow({ where: { username: "owner" } });
    await db.adminUser.update({ where: { id: owner.id }, data: { telegramId: 42 } });
    const res = await loginWithTelegram(42);
    expect(res.status).toBe(200);
    const me = await request(app).get("/api/v1/auth/admin/me").auth(res.body.data.accessToken, { type: "bearer" });
    expect(me.body.data.username).toBe("owner");
  });

  it("rejects an unlinked Telegram account", async () => {
    expect((await loginWithTelegram(99)).status).toBe(403);
  });

  it("rejects an inactive linked account", async () => {
    const owner = await db.adminUser.findUniqueOrThrow({ where: { username: "owner" } });
    await db.adminUser.update({ where: { id: owner.id }, data: { telegramId: 42, isActive: false } });
    expect((await loginWithTelegram(42)).status).toBe(403);
  });
});

describe("Telegram webhook", () => {
  const send = (secret: string) => request(app).post("/api/v1/telegram/webhook")
    .set("x-telegram-bot-api-secret-token", secret)
    .send({ update_id: 7, message: { text: "/start", chat: { id: 42, type: "private" }, from: { id: 42 } } });

  it("rejects a wrong secret", async () => expect((await send("nope")).status).toBe(401));
  it("answers a redelivered update only once", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    await send(process.env.TELEGRAM_WEBHOOK_SECRET!);
    await send(process.env.TELEGRAM_WEBHOOK_SECRET!);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
  it("shows linked staff an admin panel button", async () => {
    const owner = await db.adminUser.findUniqueOrThrow({ where: { username: "owner" } });
    await db.adminUser.update({ where: { id: owner.id }, data: { telegramId: 42 } });
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    await send(process.env.TELEGRAM_WEBHOOK_SECRET!);
    const body = JSON.parse(String((spy.mock.calls[0]![1] as RequestInit).body)) as {
      reply_markup: { inline_keyboard: Array<Array<{ text: string }>> };
    };
    expect(body.reply_markup.inline_keyboard.flat().some((b) => b.text === "Admin Panel")).toBe(true);
    spy.mockRestore();
  });
});
