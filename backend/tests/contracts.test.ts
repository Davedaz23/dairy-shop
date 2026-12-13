import { createHmac } from "node:crypto";
import bcrypt from "bcryptjs";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { db } from "../src/database/db.js";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN!;
const ORIGIN = "https://shop.example";
const PASSWORD = "correct-horse-battery";

function signInitData(id: number, firstName = "Customer") {
  const p = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id, first_name: firstName }),
  });
  const check = [...p].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update(TOKEN).digest();
  p.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return p.toString();
}

async function loginStaff(username: string) {
  const res = await request(app).post("/api/v1/auth/admin/login").set("Origin", ORIGIN).send({ username, password: PASSWORD });
  expect(res.status).toBe(200);
  return res.body.data.accessToken as string;
}

async function authCustomer(id: number, firstName: string) {
  const res = await request(app).post("/api/v1/auth/telegram").send({ initData: signInitData(id, firstName) });
  expect(res.status).toBe(200);
  return res.body.data.accessToken as string;
}

function dateOffset(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

beforeAll(() => {
  if (!new URL(process.env.DATABASE_URL!).pathname.endsWith("_test")) {
    throw new Error("DATABASE_URL must end in _test");
  }
});

beforeEach(async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ ok: true })));
  await db.contractHistory.deleteMany();
  await db.milkContract.deleteMany();
  await db.notificationLog.deleteMany();
  await db.deliveryStatusHistory.deleteMany();
  await db.deliveryAssignment.deleteMany();
  await db.delivery.deleteMany();
  await db.payment.deleteMany();
  await db.orderStatusHistory.deleteMany();
  await db.inventoryMovement.deleteMany();
  await db.orderItem.deleteMany();
  await db.order.deleteMany();
  await db.customerAddress.deleteMany();
  await db.apartmentBlock.deleteMany();
  await db.apartmentBuilding.deleteMany();
  await db.productBatch.deleteMany();
  await db.product.deleteMany();
  await db.productImage.deleteMany();
  await db.productCategory.deleteMany();
  await db.expense.deleteMany();
  await db.applicationSetting.deleteMany();
  await db.refreshToken.deleteMany();
  await db.auditLog.deleteMany();
  await db.adminUser.deleteMany();
  await db.customer.deleteMany();

  for (const [username, roleName] of [
    ["owner", "owner"],
    ["cashier", "cashier"],
  ] as const) {
    const role = await db.role.findUniqueOrThrow({ where: { name: roleName } });
    await db.adminUser.create({
      data: {
        username,
        fullName: username,
        roleId: role.id,
        passwordHash: await bcrypt.hash(PASSWORD, 4),
      },
    });
  }
});

afterAll(async () => {
  vi.restoreAllMocks();
  await db.$disconnect();
});

async function seedProduct(ownerToken: string) {
  const units = (await request(app).get("/api/v1/units")).body.data as Array<{ id: string; name: string }>;
  const liter = units.find((u) => u.name === "Liter")!;
  const category = (
    await request(app).post("/api/v1/categories").auth(ownerToken, { type: "bearer" }).send({ name: "Contract Milk" })
  ).body.data;
  const product = (
    await request(app)
      .post("/api/v1/products")
      .auth(ownerToken, { type: "bearer" })
      .send({ categoryId: category.id, unitId: liter.id, unitSize: 1, name: "Fresh Milk", price: 80 })
  ).body.data;
  return product;
}

function contractPayload(customerId: string, productId: string) {
  return {
    customerId,
    customerPhone: "0911223344",
    building: "Building 03",
    block: "A",
    floor: "3",
    apartment: "304",
    productId,
    quantity: 10,
    unitPrice: 80,
    startDate: dateOffset(0),
    endDate: dateOffset(30),
    paymentArrangement: "Monthly cash",
    deliveryDays: "Mon, Wed, Fri",
    deliveryArrangement: "Morning delivery",
    notes: "Test contract",
    status: "DRAFT",
  };
}

describe("Milk contract management", () => {
  it("creates, searches, activates, renews, and terminates contracts without overwriting history", async () => {
    const ownerToken = await loginStaff("owner");
    const customerToken = await authCustomer(101, "Abebe");
    const product = await seedProduct(ownerToken);
    const customer = await db.customer.findUniqueOrThrow({ where: { telegramId: 101n } });

    const createRes = await request(app)
      .post("/api/v1/contracts")
      .auth(ownerToken, { type: "bearer" })
      .send(contractPayload(customer.id, product.id));

    expect(createRes.status).toBe(201);
    const contract = createRes.body.data;
    expect(contract.contractNumber).toMatch(/^MC-\d{6}$/);
    expect(contract.status).toBe("DRAFT");
    expect(contract.totalValue).toBe("800.00");

    const searchRes = await request(app)
      .get(`/api/v1/contracts?search=${encodeURIComponent(contract.contractNumber)}`)
      .auth(ownerToken, { type: "bearer" });
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.items).toHaveLength(1);
    expect(searchRes.body.data.items[0].id).toBe(contract.id);

    const activateRes = await request(app)
      .post(`/api/v1/contracts/${contract.id}/activate`)
      .auth(ownerToken, { type: "bearer" });
    expect(activateRes.status).toBe(200);
    expect(activateRes.body.data.status).toBe("ACTIVE");

    const summaryRes = await request(app).get("/api/v1/contracts/summary").auth(ownerToken, { type: "bearer" });
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.totalActive).toBe(1);
    expect(summaryRes.body.data.totalContractedQuantity).toBe("10.000");

    const renewRes = await request(app)
      .post(`/api/v1/contracts/${contract.id}/renew`)
      .auth(ownerToken, { type: "bearer" })
      .send({
        quantity: 12,
        unitPrice: 85,
        startDate: dateOffset(31),
        endDate: dateOffset(61),
      });
    expect(renewRes.status).toBe(201);
    const renewed = renewRes.body.data;
    expect(renewed.contractNumber).not.toBe(contract.contractNumber);
    expect(renewed.quantity).toBe("12.000");
    expect(renewed.unitPrice).toBe("85.00");
    expect(renewed.totalValue).toBe("1020.00");
    expect(renewed.renewedFrom.contractNumber).toBe(contract.contractNumber);

    const previous = await db.milkContract.findUniqueOrThrow({ where: { id: contract.id } });
    expect(previous.status).toBe("RENEWED");

    const previousDetail = await request(app)
      .get(`/api/v1/contracts/${contract.id}`)
      .auth(ownerToken, { type: "bearer" });
    expect(previousDetail.status).toBe(200);
    expect(previousDetail.body.data.history.map((h: { action: string }) => h.action)).toContain("RENEWED");
    expect(previousDetail.body.data.renewals[0].contractNumber).toBe(renewed.contractNumber);

    const terminateRes = await request(app)
      .post(`/api/v1/contracts/${renewed.id}/terminate`)
      .auth(ownerToken, { type: "bearer" })
      .send({ reason: "Customer moved" });
    expect(terminateRes.status).toBe(200);
    expect(terminateRes.body.data.status).toBe("TERMINATED");
    expect(terminateRes.body.data.terminationReason).toBe("Customer moved");

    const terminateAgain = await request(app)
      .post(`/api/v1/contracts/${renewed.id}/terminate`)
      .auth(ownerToken, { type: "bearer" })
      .send({});
    expect(terminateAgain.status).toBe(200);
    expect(terminateAgain.body.data.status).toBe("TERMINATED");

    const forbidden = await request(app)
      .get(`/api/v1/contracts/${renewed.id}`)
      .auth(customerToken, { type: "bearer" });
    expect(forbidden.status).toBe(403);
  });

  it("enforces permissions and validates contract dates", async () => {
    const ownerToken = await loginStaff("owner");
    const cashierToken = await loginStaff("cashier");
    const product = await seedProduct(ownerToken);
    await authCustomer(202, "Kebede");
    const customer = await db.customer.findUniqueOrThrow({ where: { telegramId: 202n } });

    const forbiddenRead = await request(app).get("/api/v1/contracts").auth(cashierToken, { type: "bearer" });
    expect(forbiddenRead.status).toBe(403);

    const forbiddenCreate = await request(app)
      .post("/api/v1/contracts")
      .auth(cashierToken, { type: "bearer" })
      .send(contractPayload(customer.id, product.id));
    expect(forbiddenCreate.status).toBe(403);

    const badDates = await request(app)
      .post("/api/v1/contracts")
      .auth(ownerToken, { type: "bearer" })
      .send({
        ...contractPayload(customer.id, product.id),
        startDate: dateOffset(10),
        endDate: dateOffset(1),
      });
    expect(badDates.status).toBe(400);
  });

  it("automatically expires overdue active contracts", async () => {
    const ownerToken = await loginStaff("owner");
    const product = await seedProduct(ownerToken);
    await authCustomer(303, "Selam");
    const customer = await db.customer.findUniqueOrThrow({ where: { telegramId: 303n } });

    const createRes = await request(app)
      .post("/api/v1/contracts")
      .auth(ownerToken, { type: "bearer" })
      .send(contractPayload(customer.id, product.id));
    expect(createRes.status).toBe(201);

    await db.milkContract.update({
      where: { id: createRes.body.data.id },
      data: {
        status: "ACTIVE",
        startDate: new Date(`${dateOffset(-30)}T00:00:00.000Z`),
        endDate: new Date(`${dateOffset(-1)}T00:00:00.000Z`),
      },
    });

    const listRes = await request(app).get("/api/v1/contracts").auth(ownerToken, { type: "bearer" });
    expect(listRes.status).toBe(200);
    const expired = listRes.body.data.items.find((c: { id: string }) => c.id === createRes.body.data.id);
    expect(expired.status).toBe("EXPIRED");
    expect(expired.isExpiringSoon).toBe(false);

    const summaryRes = await request(app).get("/api/v1/contracts/summary").auth(ownerToken, { type: "bearer" });
    expect(summaryRes.body.data.expired).toBe(1);
    expect(summaryRes.body.data.totalActive).toBe(0);
  });
});
