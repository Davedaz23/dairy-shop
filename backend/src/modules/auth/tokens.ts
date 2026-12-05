import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";

export type Claims = { sub: string; kind: "customer" | "staff" };

export const signAccess = (claims: Claims, expiresIn: "15m" | "1h") =>
  jwt.sign(claims, env.JWT_ACCESS_SECRET, { algorithm: "HS256", expiresIn });

export function verifyAccess(token: string): Claims | null {
  try {
    return jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ["HS256"] }) as Claims;
  } catch {
    return null;
  }
}
