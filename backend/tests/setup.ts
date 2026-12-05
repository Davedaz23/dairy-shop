Object.assign(process.env, {
  NODE_ENV: "test",
  TELEGRAM_BOT_TOKEN: "123456:TEST-TOKEN-not-real",
  TELEGRAM_WEBHOOK_SECRET: "test-webhook-secret-0123",
  JWT_ACCESS_SECRET: "test-only-access-secret-0123456789abcdef",
  FRONTEND_URL: "https://shop.example",
  ALLOWED_ORIGINS: "https://shop.example",
});
