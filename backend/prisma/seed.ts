import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";
import bcrypt from "bcryptjs";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

const ROLES: Record<string, string[]> = {
  owner: ["dashboard.view", "products.manage", "inventory.manage", "customers.view", "apartments.manage",
    "orders.manage", "payments.verify", "deliveries.manage", "deliveries.own", "sales.walkin",
    "expenses.manage", "reports.view", "settings.manage", "users.manage", "contracts.view", "contracts.manage"],
  cashier: ["sales.walkin", "orders.manage"],
  delivery: ["deliveries.own"],
};

async function main() {
  for (const [name, codes] of Object.entries(ROLES)) {
    const role = await db.role.upsert({ where: { name }, update: {}, create: { name } });
    for (const code of codes) {
      const p = await db.permission.upsert({ where: { code }, update: {}, create: { code } });
      await db.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: p.id } },
        update: {}, create: { roleId: role.id, permissionId: p.id },
      });
    }
  }
  const units = [["Piece", "pc"], ["Bottle", "bottle"], ["Liter", "L"], ["Milliliter", "ml"],
    ["Kilogram", "kg"], ["Gram", "g"], ["Pack", "pack"], ["Tray", "tray"]];
  for (const [name, symbol] of units) {
    await db.productUnit.upsert({ where: { name }, update: {}, create: { name, symbol } });
  }
  const methods = [["CASH", "Cash", false], ["TELEBIRR", "Telebirr", true],
    ["CBE_BIRR", "CBE Birr", true], ["BANK", "Bank Transfer", true]] as const;
  for (const [code, name, requiresVerification] of methods) {
    await db.paymentMethod.upsert({ where: { code }, update: {}, create: { code, name, requiresVerification } });
  }

  const username = (process.env.SEED_ADMIN_USERNAME || "admin").toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) {
    console.warn("Skipping owner account: set SEED_ADMIN_PASSWORD to create it.");
  } else {
    if (password.length < 12 || Buffer.byteLength(password) > 72) {
      throw new Error("SEED_ADMIN_PASSWORD must be 12 to 72 characters");
    }
    const role = await db.role.findUniqueOrThrow({ where: { name: "owner" } });
    await db.adminUser.upsert({
      where: { username },
      update: { fullName: "Shop Owner", roleId: role.id, isActive: true },
      create: { username, fullName: "Shop Owner", roleId: role.id, passwordHash: await bcrypt.hash(password, 12) },
    });
    console.log(`Owner account ready: ${username}`);
  }
}

main().finally(() => db.$disconnect());
