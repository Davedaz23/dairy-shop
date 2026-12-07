import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { db } from "../../database/db.js";
import { HttpError, ok } from "../../utils/http.js";
import { formatEtb, formatOrderNumber } from "../../utils/money.js";
import { flushPendingNotifications } from "../notifications/service.js";
import { getShopSettings } from "../settings/routes.js";
import { callTelegram } from "./api.js";

const updateSchema = z.object({
  update_id: z.number().int(),
  message: z
    .object({
      text: z.string().optional(),
      chat: z.object({ id: z.number(), type: z.string() }),
      from: z.object({ id: z.number() }).optional(),
      contact: z.object({ phone_number: z.string(), user_id: z.number().optional() }).optional(),
    })
    .optional(),
});

const shopUrl = () => new URL("/shop/", env.FRONTEND_URL).toString();

async function buildReply(command: string, telegramChatId: number) {
  const settings = await getShopSettings();
  const admin = await db.adminUser.findUnique({
    where: { telegramId: BigInt(telegramChatId) },
    select: { isActive: true },
  });
  const isAdmin = !!admin?.isActive;
  const buttons: Array<Array<{ text: string; web_app: { url: string } }>> = [
    [{ text: "Open Dairy Shop", web_app: { url: shopUrl() } }],
  ];
  if (isAdmin) {
    buttons.push([{ text: "Admin Panel", web_app: { url: new URL("/admin/", env.FRONTEND_URL).toString() } }]);
  }
  const open = { inline_keyboard: buttons };

  switch (command) {
    case "/start":
      return {
        text: `Welcome to ${settings.shopName}! ${settings.welcomeMessage}\n\nTap below to start shopping.`,
        reply_markup: open,
      };
    case "/shop":
      return { text: `Tap below to open ${settings.shopName}.`, reply_markup: open };
    case "/orders": {
      const customer = await db.customer.findUnique({ where: { telegramId: BigInt(telegramChatId) } });
      if (!customer) {
        return { text: "You have no orders yet. Tap below to start shopping!", reply_markup: open };
      }
      const orders = await db.order.findMany({
        where: { customerId: customer.id },
        orderBy: { createdAt: "desc" },
        take: 5,
      });
      if (orders.length === 0) {
        return { text: "You have no orders yet. Tap below to start shopping!", reply_markup: open };
      }
      const lines = orders.map(
        (o) => `• ${formatOrderNumber(o.orderNumber)} — ${o.status.replaceAll("_", " ")} (${formatEtb(o.total)})`,
      );
      return {
        text: `Your recent orders:\n${lines.join("\n")}\n\nOpen the shop to view full details or reorder.`,
        reply_markup: open,
      };
    }
    case "/contact": {
      const parts = [settings.shopName];
      if (settings.address) parts.push(`Address: ${settings.address}`);
      if (settings.phone) parts.push(`Phone: ${settings.phone}`);
      if (settings.workingHours) parts.push(`Hours: ${settings.workingHours}`);
      return { text: parts.join("\n"), reply_markup: open };
    }
    case "/admin":
      if (!isAdmin) {
        return {
          text: `This Telegram account is not linked to a staff account.\n\nYour Telegram ID: ${telegramChatId}\n\nAsk an owner to link it.`,
          reply_markup: open,
        };
      }
      return { text: "Tap below to open the admin panel.", reply_markup: open };
    default: {
      const commands = [
        "/shop - Open Dairy Shop",
        "/orders - My Orders",
        "/contact - Contact Shop",
        "/help - Show Help",
      ];
      if (isAdmin) commands.splice(3, 0, "/admin - Admin Panel");
      return {
        text: `${settings.shopName} commands:\n${commands.join("\n")}`,
        reply_markup: open,
      };
    }
  }
}

function secretMatches(given: string | undefined) {
  const a = Buffer.from(given ?? "");
  const b = Buffer.from(env.TELEGRAM_WEBHOOK_SECRET);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const telegramRouter = Router();

telegramRouter.post("/webhook", async (req, res) => {
  if (!secretMatches(req.header("x-telegram-bot-api-secret-token"))) {
    throw new HttpError(401, "UNAUTHENTICATED", "Not allowed");
  }
  const update = updateSchema.parse(req.body);
  const { count } = await db.telegramUpdate.createMany({
    data: [{ updateId: BigInt(update.update_id) }],
    skipDuplicates: true,
  });
  const msg = update.message;
  if (count === 1 && msg?.chat.type === "private") {
    try {
      // Save a phone number only when people share their own contact.
      if (msg.contact && msg.contact.user_id === msg.from?.id) {
        await db.customer.updateMany({
          where: { telegramId: BigInt(msg.chat.id) },
          data: { phone: msg.contact.phone_number },
        });
      } else if (msg.text?.startsWith("/")) {
        const command = msg.text.split(/[\s@]/)[0]!;
        await callTelegram("sendMessage", { chat_id: msg.chat.id, ...(await buildReply(command, msg.chat.id)) });
      }
    } catch (e) {
      // Release the id so Telegram's retry is processed.
      await db.telegramUpdate.delete({ where: { updateId: BigInt(update.update_id) } });
      throw e;
    }
  }
  await flushPendingNotifications().catch(() => {});
  res.json(ok(null));
});
