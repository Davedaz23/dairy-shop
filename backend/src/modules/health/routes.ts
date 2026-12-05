import { Router } from "express";
import { ok } from "../../utils/http.js";

export const healthRouter = Router();
// No database query: platform health checks must not keep Neon's compute awake.
healthRouter.get("/", (_req, res) => void res.json(ok({ status: "ok" })));
