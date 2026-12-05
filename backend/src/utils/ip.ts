import type { Request } from "express";
import { env } from "../config/env.js";

/** Trusts the forwarded visitor IP only when our Cloudflare proxy proves itself. */
export function clientIp(req: Request): string {
  const forwarded = req.header("x-client-ip");
  if (env.PROXY_SECRET && forwarded && req.header("x-proxy-secret") === env.PROXY_SECRET) return forwarded;
  return req.ip ?? "unknown";
}
