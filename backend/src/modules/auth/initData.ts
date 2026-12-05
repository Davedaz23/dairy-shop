import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const userSchema = z.object({
  id: z.number().int().positive(),
  first_name: z.string(),
  last_name: z.string().optional(),
  username: z.string().optional(),
  language_code: z.string().optional(),
});

/** Telegram's Mini App check: HMAC-SHA256 over the sorted fields. Returns null if invalid. */
export function validateInitData(raw: string, botToken: string, maxAgeSeconds = 3600, now = Date.now()) {
  const params = new URLSearchParams(raw);
  const hash = params.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;
  params.delete("hash");

  const checkString = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = createHmac("sha256", secret).update(checkString).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, "hex"))) return null;

  const authDate = Number(params.get("auth_date"));
  const age = now / 1000 - authDate;
  if (!Number.isFinite(authDate) || age > maxAgeSeconds || age < -60) return null;

  try {
    return userSchema.parse(JSON.parse(params.get("user") ?? ""));
  } catch {
    return null;
  }
}
