import type { Prisma } from "../generated/prisma/client.js";

export type NumericLike = Prisma.Decimal | string | number;

/** Converts an ETB amount to integer cents to avoid floating-point drift. */
export const toCents = (v: NumericLike): number => Math.round(Number(v) * 100);
export const fromCents = (cents: number): string => (cents / 100).toFixed(2);

/** Converts a quantity (up to 3 decimal places) to integer thousandths. */
export const toMilli = (v: NumericLike): number => Math.round(Number(v) * 1000);
export const fromMilli = (milli: number): string => (milli / 1000).toFixed(3);

/** Line total in cents for unitPrice (ETB) * quantity (up to 3 decimals). */
export const lineTotalCents = (unitPrice: NumericLike, quantity: NumericLike): number =>
  Math.round((toCents(unitPrice) * toMilli(quantity)) / 1000);

export function formatEtb(v: NumericLike): string {
  const n = Number(v);
  return `${Number.isInteger(n) ? n.toFixed(0) : n.toFixed(2)} ETB`;
}

export const formatOrderNumber = (orderNumber: number): string =>
  `DS-${String(orderNumber).padStart(6, "0")}`;

export function formatQty(v: NumericLike): string {
  const n = Number(v);
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(3)));
}
