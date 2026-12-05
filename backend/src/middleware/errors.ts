import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { HttpError } from "../utils/http.js";

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const send = (status: number, code: string, message: string) =>
    res.status(status).json({ success: false, error: { code, message } });

  if (err instanceof HttpError) return send(err.status, err.code, err.message);
  if (err instanceof ZodError) return send(400, "VALIDATION", "Invalid request");
  if (err?.type === "entity.too.large") return send(413, "TOO_LARGE", "Request too large");
  if (err?.type === "entity.parse.failed") return send(400, "VALIDATION", "Invalid JSON");
  if (err?.code === "P2002") return send(409, "CONFLICT", "Record already exists");
  if (err?.code === "P2025") return send(404, "NOT_FOUND", "Not found");
  if (err?.code === "P2003") return send(400, "VALIDATION", "Referenced record not found");
  // Name only: messages can contain query values or secrets.
  console.error("Unhandled error:", err?.name, err?.code ?? "");
  return send(500, "INTERNAL", "Something went wrong");
};
