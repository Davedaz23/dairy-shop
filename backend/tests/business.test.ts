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

  for (const [username, roleName, tgId] of [
    ["owner", "owner", 9001n],
    ["cashier", "cashier", null],
    ["rider1", "delivery", null],
    ["rider2", "delivery", null],
  ] as const) {
    const role = await db.role.findUniqueOrThrow({ where: { name: roleName } });
    await db.adminUser.create({
      data: {
        username,
        fullName: username,
        roleId: role.id,
        passwordHash: await bcrypt.hash(PASSWORD, 4),
        telegramId: tgId,
      },
    });
  }
});

afterAll(async () => {
  vi.restoreAllMocks();
  await db.$disconnect();
});

async function seedCatalog(ownerToken: string) {
  const unitsRes = await request(app).get("/api/v1/units");
  const units = unitsRes.body.data as Array<{ id: string; name: string; symbol: string }>;
  const liter = units.find((u) => u.name === "Liter")!;
  const ml = units.find((u) => u.name === "Milliliter")!;
  const piece = units.find((u) => u.name === "Piece")!;

  const catYogurt = (await request(app).post("/api/v1/categories").auth(ownerToken, { type: "bearer" }).send({ name: "Yogurt" })).body.data;
  const catMilk = (await request(app).post("/api/v1/categories").auth(ownerToken, { type: "bearer" }).send({ name: "Milk" })).body.data;
  const catEggs = (await request(app).post("/api/v1/categories").auth(ownerToken, { type: "bearer" }).send({ name: "Eggs" })).body.data;

  const yogurt = (
    await request(app)
      .post("/api/v1/products")
      .auth(ownerToken, { type: "bearer" })
      .send({
        categoryId: catYogurt.id,
        unitId: liter.id,
        unitSize: 1,
        name: "Fresh Yogurt",
        price: 150,
        tracksBatches: true,
        initialStock: 10,
        batchNumber: "Y-EARLY",
        expiryDate: "2026-12-10",
      })
  ).body.data;

  // Add a later-expiring batch to verify FEFO deduction order.
  await request(app)
    .post("/api/v1/inventory/restock")
    .auth(ownerToken, { type: "bearer" })
    .send({
      productId: yogurt.id,
      quantity: 10,
      batchNumber: "Y-LATE",
      expiryDate: "2026-12-20",
    });

  const milk = (
    await request(app)
      .post("/api/v1/products")
      .auth(ownerToken, { type: "bearer" })
      .send({
        categoryId: catMilk.id,
        unitId: ml.id,
        unitSize: 500,
        name: "Fresh Milk",
        price: 70,
        initialStock: 20,
      })
  ).body.data;

  const eggs = (
    await request(app)
      .post("/api/v1/products")
      .auth(ownerToken, { type: "bearer" })
      .send({
        categoryId: catEggs.id,
        unitId: piece.id,
        unitSize: 1,
        name: "Farm Eggs",
        price: 15,
        minOrderQuantity: 6,
        initialStock: 60,
      })
  ).body.data;

  const buildingRes = await request(app)
    .post("/api/v1/apartments")
    .auth(ownerToken, { type: "bearer" })
    .send({ name: "Building 03", deliveryFee: 30 });
  const building = buildingRes.body.data;

  return { yogurt, milk, eggs, building };
}

describe("End-to-end dairy ordering, inventory, payments, deliveries, walk-in sales & reports", () => {
  it("completes the full Telegram ordering, delivery, and reporting lifecycle", async () => {
    const ownerToken = await loginStaff("owner");
    const rider1Token = await loginStaff("rider1");
    const rider2Token = await loginStaff("rider2");
    const customerToken = await authCustomer(101, "Abebe");
    const otherCustomerToken = await authCustomer(202, "Kebede");

    const { yogurt, milk, eggs, building } = await seedCatalog(ownerToken);
    const methods = (await request(app).get("/api/v1/payments/methods")).body.data as Array<{ id: string; code: string }>;
    const cash = methods.find((m) => m.code === "CASH")!;

    // Cart calculation verifies backend totals & delivery fees.
    const quotePickup = await request(app).post("/api/v1/cart/quote").send({
      items: [{ productId: yogurt.id, quantity: 2 }],
      fulfillment: "PICKUP",
    });
    expect(quotePickup.body.data.deliveryFee).toBe("0.00");
    expect(quotePickup.body.data.total).toBe("300.00");

    const quoteDelivery = await request(app).post("/api/v1/cart/quote").send({
      items: [
        { productId: yogurt.id, quantity: 2 },
        { productId: milk.id, quantity: 1 },
        { productId: eggs.id, quantity: 12 },
      ],
      fulfillment: "DELIVERY",
      buildingId: building.id,
    });
    // 2*150 + 1*70 + 12*15 = 300 + 70 + 180 = 550 + 30 delivery = 580
    expect(quoteDelivery.body.data.subtotal).toBe("550.00");
    expect(quoteDelivery.body.data.deliveryFee).toBe("30.00");
    expect(quoteDelivery.body.data.total).toBe("580.00");

    // Place order with idempotency key (replay returns same order without double deduction).
    const payload = {
      idempotencyKey: "order-key-0001",
      items: [
        { productId: yogurt.id, quantity: 2 },
        { productId: milk.id, quantity: 1 },
        { productId: eggs.id, quantity: 12 },
      ],
      fulfillment: "DELIVERY",
      address: { buildingId: building.id, floor: "3", apartment: "304", phone: "0911223344" },
      paymentMethodId: cash.id,
    };
    const orderRes = await request(app).post("/api/v1/orders").auth(customerToken, { type: "bearer" }).send(payload);
    expect(orderRes.status).toBe(201);
    const order = orderRes.body.data;
    expect(order.total).toBe("580.00");
    expect(order.orderNumber).toMatch(/^DS-\d{6}$/);

    const replay = await request(app).post("/api/v1/orders").auth(customerToken, { type: "bearer" }).send(payload);
    expect(replay.status).toBe(200);
    expect(replay.body.data.id).toBe(order.id);

    // FEFO check: Y-EARLY batch (expiry Dec 10) deducted before Y-LATE (expiry Dec 20).
    const earlyBatch = await db.productBatch.findUniqueOrThrow({
      where: { productId_batchNumber: { productId: yogurt.id, batchNumber: "Y-EARLY" } },
    });
    const lateBatch = await db.productBatch.findUniqueOrThrow({
      where: { productId_batchNumber: { productId: yogurt.id, batchNumber: "Y-LATE" } },
    });
    expect(Number(earlyBatch.remainingQuantity)).toBe(8);
    expect(Number(lateBatch.remainingQuantity)).toBe(10);

    // Customer isolation: other customer cannot read order.
    const forbiddenOrder = await request(app).get(`/api/v1/orders/${order.id}`).auth(otherCustomerToken, { type: "bearer" });
    expect(forbiddenOrder.status).toBe(403);

    // Invalid workflow jump rejected.
    const badJump = await request(app)
      .patch(`/api/v1/orders/${order.id}/status`)
      .auth(ownerToken, { type: "bearer" })
      .send({ status: "DELIVERED" });
    expect(badJump.status).toBe(409);

    // Confirm -> Preparing
    await request(app).patch(`/api/v1/orders/${order.id}/status`).auth(ownerToken, { type: "bearer" }).send({ status: "CONFIRMED" });
    // Customer can no longer cancel after confirmation.
    const lateCancel = await request(app).post(`/api/v1/orders/${order.id}/cancel`).auth(customerToken, { type: "bearer" }).send({});
    expect(lateCancel.status).toBe(409);

    await request(app).patch(`/api/v1/orders/${order.id}/status`).auth(ownerToken, { type: "bearer" }).send({ status: "PREPARING" });

    // Assign delivery to rider1.
    const rider1 = await db.adminUser.findUniqueOrThrow({ where: { username: "rider1" } });
    const assignRes = await request(app)
      .post(`/api/v1/deliveries/${order.delivery.id}/assign`)
      .auth(ownerToken, { type: "bearer" })
      .send({ staffId: rider1.id });
    expect(assignRes.status).toBe(200);

    // Rider2 cannot see or update rider1's delivery; rider1 sees it and has no financial access.
    const rider2List = await request(app).get("/api/v1/deliveries").auth(rider2Token, { type: "bearer" });
    expect(rider2List.body.data.deliveries).toHaveLength(0);
    const rider1ForbiddenReport = await request(app).get("/api/v1/reports/sales").auth(rider1Token, { type: "bearer" });
    expect(rider1ForbiddenReport.status).toBe(403);

    // Rider1 marks out for delivery -> delivered with cash collected.
    const outRes = await request(app)
      .patch(`/api/v1/deliveries/${order.delivery.id}/status`)
      .auth(rider1Token, { type: "bearer" })
      .send({ status: "OUT_FOR_DELIVERY" });
    expect(outRes.status).toBe(200);

    const delivRes = await request(app)
      .patch(`/api/v1/deliveries/${order.delivery.id}/status`)
      .auth(rider1Token, { type: "bearer" })
      .send({ status: "DELIVERED", cashCollected: true });
    expect(delivRes.status).toBe(200);

    // Walk-in physical shop sale.
    const walkInRes = await request(app)
      .post("/api/v1/orders/walk-in")
      .auth(ownerToken, { type: "bearer" })
      .send({
        items: [{ productId: milk.id, quantity: 2 }],
        paymentMethodId: cash.id,
      });
    expect(walkInRes.status).toBe(201);
    expect(walkInRes.body.data.channel).toBe("WALK_IN");
    expect(walkInRes.body.data.total).toBe("140.00");

    // Sales report verifies Telegram + Walk-in totals separately.
    const report = await request(app).get("/api/v1/reports/sales?period=daily").auth(ownerToken, { type: "bearer" });
    expect(report.status).toBe(200);
    expect(report.body.data.totalRevenue).toBe("720.00");
    expect(report.body.data.byChannel.TELEGRAM.revenue).toBe("580.00");
    expect(report.body.data.byChannel.WALK_IN.revenue).toBe("140.00");
  });

  it("prevents overselling under concurrent checkout and restores stock on cancellation", async () => {
    const ownerToken = await loginStaff("owner");
    const c1 = await authCustomer(301, "C1");
    const c2 = await authCustomer(302, "C2");

    const units = (await request(app).get("/api/v1/units")).body.data as Array<{ id: string; name: string }>;
    const bottle = units.find((u) => u.name === "Bottle")!;
    const cat = (await request(app).post("/api/v1/categories").auth(ownerToken, { type: "bearer" }).send({ name: "Milk" })).body.data;
    const prod = (
      await request(app)
        .post("/api/v1/products")
        .auth(ownerToken, { type: "bearer" })
        .send({ categoryId: cat.id, unitId: bottle.id, name: "Scarce Milk", price: 80, initialStock: 2 })
    ).body.data;
    const methods = (await request(app).get("/api/v1/payments/methods")).body.data as Array<{ id: string; code: string }>;
    const cash = methods.find((m) => m.code === "CASH")!;

    const [r1, r2] = await Promise.all([
      request(app).post("/api/v1/orders").auth(c1, { type: "bearer" }).send({
        idempotencyKey: "concurrent-1",
        items: [{ productId: prod.id, quantity: 2 }],
        fulfillment: "PICKUP",
        paymentMethodId: cash.id,
      }),
      request(app).post("/api/v1/orders").auth(c2, { type: "bearer" }).send({
        idempotencyKey: "concurrent-2",
        items: [{ productId: prod.id, quantity: 2 }],
        fulfillment: "PICKUP",
        paymentMethodId: cash.id,
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const afterRace = await db.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(Number(afterRace.stockQuantity)).toBe(0);

    // Cancel the winning order and verify stock returns to 2 and cancelled order is excluded from sales.
    const winner = r1.status === 201 ? r1.body.data : r2.body.data;
    const winnerToken = r1.status === 201 ? c1 : c2;
    const cancelRes = await request(app).post(`/api/v1/orders/${winner.id}/cancel`).auth(winnerToken, { type: "bearer" }).send({});
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe("CANCELLED");

    const afterCancel = await db.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(Number(afterCancel.stockQuantity)).toBe(2);

    const report = await request(app).get("/api/v1/reports/sales?period=daily").auth(ownerToken, { type: "bearer" });
    expect(report.body.data.orderCount).toBe(0);
    expect(report.body.data.totalRevenue).toBe("0.00");
  });

  it("requires manual admin verification for Telebirr payments", async () => {
    const ownerToken = await loginStaff("owner");
    const c1 = await authCustomer(401, "Selam");
    const { milk } = await seedCatalog(ownerToken);

    const methods = (await request(app).get("/api/v1/payments/methods")).body.data as Array<{ id: string; code: string }>;
    const telebirr = methods.find((m) => m.code === "TELEBIRR")!;

    const orderRes = await request(app).post("/api/v1/orders").auth(c1, { type: "bearer" }).send({
      idempotencyKey: "telebirr-order-1",
      items: [{ productId: milk.id, quantity: 2 }],
      fulfillment: "PICKUP",
      paymentMethodId: telebirr.id,
      paymentReference: "TB-998877",
    });
    expect(orderRes.status).toBe(201);
    expect(orderRes.body.data.paymentStatus).toBe("PENDING_VERIFICATION");
    const paymentId = orderRes.body.data.payments[0].id;

    const verifyRes = await request(app)
      .post(`/api/v1/payments/${paymentId}/verify`)
      .auth(ownerToken, { type: "bearer" })
      .send({ decision: "VERIFIED" });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.orderPaymentStatus).toBe("PAID");
  });
});
