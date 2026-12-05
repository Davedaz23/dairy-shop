import type { Fulfillment, OrderStatus } from "../../generated/prisma/client.js";
import { HttpError } from "../../utils/http.js";

const PICKUP_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY_FOR_PICKUP", "CANCELLED"],
  READY_FOR_PICKUP: ["DELIVERED", "CANCELLED"],
  OUT_FOR_DELIVERY: [],
  DELIVERED: [],
  CANCELLED: [],
};

const DELIVERY_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PREPARING", "CANCELLED"],
  PREPARING: ["OUT_FOR_DELIVERY", "CANCELLED"],
  READY_FOR_PICKUP: [],
  OUT_FOR_DELIVERY: ["DELIVERED", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
};

const IN_STORE_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["DELIVERED", "CANCELLED"],
  CONFIRMED: ["DELIVERED", "CANCELLED"],
  PREPARING: ["DELIVERED", "CANCELLED"],
  READY_FOR_PICKUP: [],
  OUT_FOR_DELIVERY: [],
  DELIVERED: [],
  CANCELLED: [],
};

export function allowedNextOrderStatuses(fulfillment: Fulfillment, current: OrderStatus): OrderStatus[] {
  switch (fulfillment) {
    case "PICKUP":
      return PICKUP_TRANSITIONS[current];
    case "DELIVERY":
      return DELIVERY_TRANSITIONS[current];
    case "IN_STORE":
      return IN_STORE_TRANSITIONS[current];
  }
}

export function assertValidOrderTransition(fulfillment: Fulfillment, from: OrderStatus, to: OrderStatus) {
  const allowed = allowedNextOrderStatuses(fulfillment, from);
  if (!allowed.includes(to)) {
    throw new HttpError(409, "INVALID_TRANSITION", `Cannot change ${fulfillment.toLowerCase()} order from ${from} to ${to}`);
  }
}
