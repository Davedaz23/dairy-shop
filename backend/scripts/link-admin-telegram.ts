// Usage: npm run admin:link -- <username> <telegramId>
// Lets an existing staff account sign in to the admin panel from Telegram.
import "dotenv/config";
import { db } from "../src/database/db.js";

const [username, rawTelegramId] = process.argv.slice(2);
if (!username || !rawTelegramId || !/^\d+$/.test(rawTelegramId)) {
  console.error("Usage: npm run admin:link -- <username> <telegramId>");
  process.exit(1);
}

const telegramId = BigInt(rawTelegramId);
const existing = await db.adminUser.findUnique({ where: { telegramId } });
if (existing && existing.username !== username.toLowerCase()) {
  console.error(`Telegram ID ${telegramId} is already linked to ${existing.username}.`);
  process.exit(1);
}

try {
  const user = await db.adminUser.update({
    where: { username: username.toLowerCase() },
    data: { telegramId, isActive: true },
  });
  console.log(`Linked Telegram ${telegramId} to ${user.username} (${user.fullName}).`);
} catch {
  console.error(`Could not link. Is "${username}" an existing staff username?`);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
