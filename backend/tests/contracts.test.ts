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
  await db.contractDelivery.deleteMany();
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

  it("records daily deliveries and recalculates daily totals", async () => {
    const ownerToken = await loginStaff("owner");
    const product = await seedProduct(ownerToken);
    await authCustomer(404, "Marta");
    const customer = await db.customer.findUniqueOrThrow({ where: { telegramId: 404n } });
    const day = dateOffset(0);

    const createRes = await request(app)
      .post("/api/v1/contracts")
      .auth(ownerToken, { type: "bearer" })
      .send({
        ...contractPayload(customer.id, product.id),
        startDate: day,
        endDate: dateOffset(10),
        deliveryDays: "Daily",
      });
    expect(createRes.status).toBe(201);
    const contractId = createRes.body.data.id as string;

    const activateRes = await request(app)
      .post(`/api/v1/contracts/${contractId}/activate`)
      .auth(ownerToken, { type: "bearer" });
    expect(activateRes.status).toBe(200);

    const futureRes = await request(app)
      .post(`/api/v1/contracts/${contractId}/deliveries`)
      .auth(ownerToken, { type: "bearer" })
      .send({ deliveryDate: dateOffset(1), status: "DELIVERED", quantity: 5 });
    expect(futureRes.status).toBe(400);
    expect(futureRes.body.error.message).toContain("future date");

    const dailyRes = await request(app)
      .get(`/api/v1/contracts/daily?date=${day}`)
      .auth(ownerToken, { type: "bearer" });
    expect(dailyRes.status).toBe(200);
    expect(dailyRes.body.data.dueCount).toBe(1);
    expect(dailyRes.body.data.pendingCount).toBe(1);
    expect(dailyRes.body.data.items[0].contractId).toBe(contractId);
    expect(dailyRes.body.data.items[0].contractedQuantity).toBe("10.000");

    const recordRes = await request(app)
      .post(`/api/v1/contracts/${contractId}/deliveries`)
      .auth(ownerToken, { type: "bearer" })
      .send({ deliveryDate: day, status: "DELIVERED", quantity: 8.5, note: "Left at door" });
    expect(recordRes.status).toBe(200);
    expect(recordRes.body.data.deliveryCount).toBe(1);
    expect(recordRes.body.data.deliveredQuantity).toBe("8.500");
    expect(recordRes.body.data.amountDue).toBe("680.00");
    expect(recordRes.body.data.deliveries[0].note).toBe("Left at door");

    const afterDelivery = await request(app)
      .get(`/api/v1/contracts/daily?date=${day}`)
      .auth(ownerToken, { type: "bearer" });
    expect(afterDelivery.body.data.deliveredCount).toBe(1);
    expect(afterDelivery.body.data.pendingCount).toBe(0);
    expect(afterDelivery.body.data.deliveredQuantity).toBe("8.500");
    expect(afterDelivery.body.data.amountDue).toBe("680.00");
    expect(afterDelivery.body.data.items[0].delivery.status).toBe("DELIVERED");

    const skipRes = await request(app)
      .post(`/api/v1/contracts/${contractId}/deliveries`)
      .auth(ownerToken, { type: "bearer" })
      .send({ deliveryDate: day, status: "SKIPPED", note: "Customer away" });
    expect(skipRes.status).toBe(200);
    expect(skipRes.body.data.deliveryCount).toBe(0);
    expect(skipRes.body.data.recordedCount).toBe(1);
    expect(skipRes.body.data.skippedCount).toBe(1);
    expect(skipRes.body.data.deliveredQuantity).toBe("0.000");
    expect(skipRes.body.data.amountDue).toBe("0.00");

    const deliveryId = skipRes.body.data.deliveries[0].id as string;
    const removeRes = await request(app)
      .delete(`/api/v1/contracts/${contractId}/deliveries/${deliveryId}`)
      .auth(ownerToken, { type: "bearer" });
    expect(removeRes.status).toBe(200);
    expect(removeRes.body.data.deleted).toBe(true);

    const finalDaily = await request(app)
      .get(`/api/v1/contracts/daily?date=${day}`)
      .auth(ownerToken, { type: "bearer" });
    expect(finalDaily.body.data.pendingCount).toBe(1);
    expect(finalDaily.body.data.deliveredCount).toBe(0);
    expect(finalDaily.body.data.skippedCount).toBe(0);
  });

  it("settles ended contracts from actual deliveries and records payment", async () => {
    const ownerToken = await loginStaff("owner");
    const product = await seedProduct(ownerToken);
    await authCustomer(505, "Hana");
    const customer = await db.customer.findUniqueOrThrow({ where: { telegramId: 505n } });
    const startDate = dateOffset(-10);
    const deliveryDate = dateOffset(-2);

    const createRes = await request(app)
      .post("/api/v1/contracts")
      .auth(ownerToken, { type: "bearer" })
      .send({
        ...contractPayload(customer.id, product.id),
        startDate,
        endDate: dateOffset(10),
        deliveryDays: "Daily",
        status: "ACTIVE",
      });
    expect(createRes.status).toBe(201);
    const contractId = createRes.body.data.id as string;

    const recordRes = await request(app)
      .post(`/api/v1/contracts/${contractId}/deliveries`)
      .auth(ownerToken, { type: "bearer" })
      .send({ deliveryDate, status: "DELIVERED", quantity: 6 });
    expect(recordRes.status).toBe(200);
    const deliveryId = recordRes.body.data.deliveries[0].id as string;

    await db.milkContract.update({
      where: { id: contractId },
      data: { endDate: new Date(`${dateOffset(-1)}T00:00:00.000Z`) },
    });

    const settleRes = await request(app)
      .post(`/api/v1/contracts/${contractId}/settle`)
      .auth(ownerToken, { type: "bearer" })
      .send({ note: "End of contract" });
    expect(settleRes.status).toBe(200);
    expect(settleRes.body.data.settledQuantity).toBe("6.000");
    expect(settleRes.body.data.settledAmount).toBe("480.00");
    expect(settleRes.body.data.settlementNote).toBe("End of contract");
    expect(settleRes.body.data.settledAt).toBeTruthy();
    expect(settleRes.body.data.paidAt).toBeNull();

    const blockedDelivery = await request(app)
      .post(`/api/v1/contracts/${contractId}/deliveries`)
      .auth(ownerToken, { type: "bearer" })
      .send({ deliveryDate, status: "DELIVERED", quantity: 2 });
    expect(blockedDelivery.status).toBe(409);

    const blockedDelete = await request(app)
      .delete(`/api/v1/contracts/${contractId}/deliveries/${deliveryId}`)
      .auth(ownerToken, { type: "bearer" });
    expect(blockedDelete.status).toBe(409);

    const blockedSettle = await request(app)
      .post(`/api/v1/contracts/${contractId}/settle`)
      .auth(ownerToken, { type: "bearer" })
      .send({});
    expect(blockedSettle.status).toBe(409);

    const payRes = await request(app)
      .post(`/api/v1/contracts/${contractId}/mark-paid`)
      .auth(ownerToken, { type: "bearer" })
      .send({ note: "Cash received" });
    expect(payRes.status).toBe(200);
    expect(payRes.body.data.paidAt).toBeTruthy();

    const payAgain = await request(app)
      .post(`/api/v1/contracts/${contractId}/mark-paid`)
      .auth(ownerToken, { type: "bearer" })
      .send({});
    expect(payAgain.status).toBe(200);
    expect(payAgain.body.data.paidAt).toBe(payRes.body.data.paidAt);

    const detailRes = await request(app)
      .get(`/api/v1/contracts/${contractId}`)
      .auth(ownerToken, { type: "bearer" });
    const actions = detailRes.body.data.history.map((entry: { action: string }) => entry.action);
    expect(actions).toContain("SETTLED");
    expect(actions).toContain("PAID");
  });

  it("requires an ended contract before settlement and settlement before payment", async () => {
    const ownerToken = await loginStaff("owner");
    const product = await seedProduct(ownerToken);
    await authCustomer(606, "Yonas");
    const customer = await db.customer.findUniqueOrThrow({ where: { telegramId: 606n } });
    const day = dateOffset(0);

    const createRes = await request(app)
      .post("/api/v1/contracts")
      .auth(ownerToken, { type: "bearer" })
      .send({
        ...contractPayload(customer.id, product.id),
        startDate: day,
        endDate: dateOffset(10),
        deliveryDays: "Daily",
      });
    expect(createRes.status).toBe(201);
    const contractId = createRes.body.data.id as string;

    await request(app)
      .post(`/api/v1/contracts/${contractId}/activate`)
      .auth(ownerToken, { type: "bearer" })
      .expect(200);

    await request(app)
      .post(`/api/v1/contracts/${contractId}/deliveries`)
      .auth(ownerToken, { type: "bearer" })
      .send({ deliveryDate: day, status: "DELIVERED", quantity: 4 })
      .expect(200);

    const earlyPayment = await request(app)
      .post(`/api/v1/contracts/${contractId}/mark-paid`)
      .auth(ownerToken, { type: "bearer" })
      .send({});
    expect(earlyPayment.status).toBe(409);

    const earlySettle = await request(app)
      .post(`/api/v1/contracts/${contractId}/settle`)
      .auth(ownerToken, { type: "bearer" })
      .send({});
    expect(earlySettle.status).toBe(409);
  });
});
