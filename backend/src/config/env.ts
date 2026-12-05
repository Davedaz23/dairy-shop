import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(3001),
  DATABASE_URL: z.string().min(1),
  TELEGRAM_BOT_TOKEN: z.string().min(10),
  TELEGRAM_WEBHOOK_SECRET: z.string().regex(/^[A-Za-z0-9_-]{16,256}$/),
  JWT_ACCESS_SECRET: z.string().min(32),
  FRONTEND_URL: z.url(),
  ALLOWED_ORIGINS: z.string().min(1),
  PROXY_SECRET: z.string().min(16).optional(),
});

export const env = schema.parse(process.env);
