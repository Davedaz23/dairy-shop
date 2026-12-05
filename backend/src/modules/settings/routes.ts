import { Router } from "express";
import { z } from "zod";
import { db } from "../../database/db.js";
import { requireStaff } from "../../middleware/auth.js";
import { recordAudit } from "../../utils/audit.js";
import { ok } from "../../utils/http.js";
import { clientIp } from "../../utils/ip.js";

export type ShopSettings = {
  shopName: string;
  shopNameAm: string;
  welcomeMessage: string;
  welcomeMessageAm: string;
  phone: string;
  address: string;
  workingHours: string;
  scheduledDeliveryEnabled: boolean;
  deliverySlots: string[];
  expiryWarningDays: number;
  adminNotifyChatIds: string[];
};

export const DEFAULT_SETTINGS: ShopSettings = {
  shopName: "Dairy Shop",
  shopNameAm: "የወተት ሱቅ",
  welcomeMessage: "Fresh yogurt, milk, cheese, eggs, and butter delivered to your door.",
  welcomeMessageAm: "ትኩስ እርጎ፣ ወተት፣ አይብ፣ እንቁላል እና ቅቤ በፍጥነት ወደ በርዎ ይደርሳል።",
  phone: "",
  address: "Near Apartment Buildings",
  workingHours: "07:00 - 20:00",
  scheduledDeliveryEnabled: false,
  deliverySlots: ["Morning (08:00 - 11:00)", "Afternoon (12:00 - 16:00)", "Evening (16:00 - 19:30)"],
  expiryWarningDays: 5,
  adminNotifyChatIds: [],
};

const SETTINGS_KEY = "shop_settings";

export async function getShopSettings(): Promise<ShopSettings> {
  const row = await db.applicationSetting.findUnique({ where: { key: SETTINGS_KEY } });
  if (!row || typeof row.value !== "object" || row.value === null) return DEFAULT_SETTINGS;
  return { ...DEFAULT_SETTINGS, ...(row.value as Partial<ShopSettings>) };
}

const updateSettingsSchema = z.strictObject({
  shopName: z.string().trim().min(1).max(100).optional(),
  shopNameAm: z.string().trim().min(1).max(100).optional(),
  welcomeMessage: z.string().trim().max(300).optional(),
  welcomeMessageAm: z.string().trim().max(300).optional(),
  phone: z.string().trim().max(40).optional(),
  address: z.string().trim().max(200).optional(),
  workingHours: z.string().trim().max(100).optional(),
  scheduledDeliveryEnabled: z.boolean().optional(),
  deliverySlots: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  expiryWarningDays: z.number().int().min(1).max(90).optional(),
  adminNotifyChatIds: z.array(z.string().trim().regex(/^-?\d{1,20}$/)).max(10).optional(),
});

export const settingsRouter = Router();

settingsRouter.get("/public", async (_req, res) => {
  const s = await getShopSettings();
  const { adminNotifyChatIds: _hidden, ...publicSettings } = s;
  res.json(ok(publicSettings));
});

settingsRouter.get("/admin", requireStaff("settings.manage"), async (_req, res) => {
  res.json(ok(await getShopSettings()));
});

settingsRouter.patch("/admin", requireStaff("settings.manage"), async (req, res) => {
  const patch = updateSettingsSchema.parse(req.body);
  const current = await getShopSettings();
  const next = { ...current, ...patch };
  await db.$transaction(async (tx) => {
    await tx.applicationSetting.upsert({
      where: { key: SETTINGS_KEY },
      update: { value: next },
      create: { key: SETTINGS_KEY, value: next },
    });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "SETTINGS_UPDATED",
      entity: "ApplicationSetting",
      entityId: SETTINGS_KEY,
      details: patch,
      ip: clientIp(req),
    });
  });
  res.json(ok(next));
});
