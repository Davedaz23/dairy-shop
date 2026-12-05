import { app } from "./app.js";
import { env } from "./config/env.js";
import { db } from "./database/db.js";

const server = app.listen(env.PORT, "0.0.0.0", () => console.log(`API listening on ${env.PORT}`));

process.on("SIGTERM", () => {
  server.close(() => void db.$disconnect().then(() => process.exit(0)));
});
