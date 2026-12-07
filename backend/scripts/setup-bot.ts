// Registers the webhook, commands and menu button. Run once after deploying.
const need = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`Set ${name}`);
  return v;
};
const token = need("TELEGRAM_BOT_TOKEN");
const call = async (method: string, body: unknown) => {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const json = (await res.json()) as { ok: boolean; description?: string };
  console.log(method, json.ok ? "ok" : json.description);
  if (!json.ok) process.exitCode = 1;
};

await call("setWebhook", {
  url: new URL("/api/v1/telegram/webhook", need("API_PUBLIC_URL")).toString(),
  secret_token: need("TELEGRAM_WEBHOOK_SECRET"),
  allowed_updates: ["message"],
});
await call("setMyCommands", {
  commands: [
    { command: "start", description: "Start" },
    { command: "shop", description: "Open Dairy Shop" },
    { command: "orders", description: "My Orders" },
    { command: "contact", description: "Contact Shop" },
    { command: "admin", description: "Admin Panel" },
    { command: "help", description: "Help" },
  ],
});
await call("setChatMenuButton", {
  menu_button: { type: "web_app", text: "Open Dairy Shop", web_app: { url: new URL("/shop/", need("FRONTEND_URL")).toString() } },
});
export {};
