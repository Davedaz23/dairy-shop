import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/errors.js";
import { apartmentsRouter } from "./modules/apartments/routes.js";
import { authRouter } from "./modules/auth/routes.js";
import { cartRouter } from "./modules/cart/routes.js";
import { categoriesRouter, unitsRouter } from "./modules/categories/routes.js";
import { contractsRouter } from "./modules/contracts/routes.js";
import { customersRouter } from "./modules/customers/routes.js";
import { deliveriesRouter } from "./modules/deliveries/routes.js";
import { expensesRouter } from "./modules/expenses/routes.js";
import { healthRouter } from "./modules/health/routes.js";
import { inventoryRouter } from "./modules/inventory/routes.js";
import { ordersRouter } from "./modules/orders/routes.js";
import { paymentsRouter } from "./modules/payments/routes.js";
import { imagesRouter, productsRouter } from "./modules/products/routes.js";
import { reportsRouter } from "./modules/reports/routes.js";
import { settingsRouter } from "./modules/settings/routes.js";
import { telegramRouter } from "./modules/telegram/webhook.js";
import { usersRouter } from "./modules/users/routes.js";
import { clientIp } from "./utils/ip.js";

export const app = express();
app.set("trust proxy", 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: env.ALLOWED_ORIGINS.split(","), credentials: true }));
app.use(express.json({ limit: "32kb" }));

app.use("/api/v1/health", healthRouter);
app.use("/api/v1/telegram", telegramRouter);
app.use(
  "/api/v1",
  rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => clientIp(req),
    validate: false,
  }),
);
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/categories", categoriesRouter);
app.use("/api/v1/units", unitsRouter);
app.use("/api/v1/products", productsRouter);
app.use("/api/v1/images", imagesRouter);
app.use("/api/v1/inventory", inventoryRouter);
app.use("/api/v1/apartments", apartmentsRouter);
app.use("/api/v1/customers", customersRouter);
app.use("/api/v1/contracts", contractsRouter);
app.use("/api/v1/cart", cartRouter);
app.use("/api/v1/orders", ordersRouter);
app.use("/api/v1/payments", paymentsRouter);
app.use("/api/v1/deliveries", deliveriesRouter);
app.use("/api/v1/expenses", expensesRouter);
app.use("/api/v1/reports", reportsRouter);
app.use("/api/v1/settings", settingsRouter);
app.use("/api/v1/admin/users", usersRouter);

app.use((_req, res) =>
  void res.status(404).json({ success: false, error: { code: "NOT_FOUND", message: "Not found" } }),
);
app.use(errorHandler);
