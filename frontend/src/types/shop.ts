export type Category = {
  id: string;
  name: string;
  nameAm: string | null;
  sortOrder: number;
  isActive: boolean;
};

export type ProductUnit = {
  id: string;
  name: string;
  symbol: string;
};

export type Product = {
  id: string;
  categoryId: string;
  category: { id: string; name: string; nameAm: string | null };
  unitId: string;
  unit: ProductUnit;
  unitSize: string;
  name: string;
  nameAm: string | null;
  description: string | null;
  imageUrl: string | null;
  price: string;
  stockQuantity: string;
  minOrderQuantity: string;
  lowStockThreshold: string;
  tracksBatches: boolean;
  isActive: boolean;
  isAvailable: boolean;
  isFeatured: boolean;
  canOrder: boolean;
};

export type ApartmentBlock = {
  id: string;
  buildingId: string;
  name: string;
  isActive: boolean;
};

export type ApartmentBuilding = {
  id: string;
  name: string;
  deliveryFee: string;
  isActive: boolean;
  deliveryEnabled: boolean;
  blocks: ApartmentBlock[];
};

export type CustomerAddress = {
  id: string;
  buildingId: string;
  blockId: string | null;
  floor: string;
  apartment: string;
  phone: string;
  instructions: string | null;
  building: { id: string; name: string; deliveryFee: string; isActive: boolean; deliveryEnabled: boolean };
  block: { id: string; name: string; isActive: boolean } | null;
};

export type PaymentMethod = {
  id: string;
  code: string;
  name: string;
  requiresVerification: boolean;
  instructions: string | null;
  isActive: boolean;
};

export type PublicSettings = {
  shopName: string;
  shopNameAm: string;
  welcomeMessage: string;
  welcomeMessageAm: string;
  phone: string;
  address: string;
  workingHours: string;
  scheduledDeliveryEnabled: boolean;
  deliverySlots: string[];
  expiryWarningDays: number;
};

export type OrderItem = {
  id: string;
  productId: string;
  productName: string;
  unitLabel: string;
  categoryName: string;
  unitPrice: string;
  quantity: string;
  lineTotal: string;
};

export type Order = {
  id: string;
  orderNumber: string;
  rawOrderNumber: number;
  channel: "TELEGRAM" | "WALK_IN";
  fulfillment: "PICKUP" | "DELIVERY" | "IN_STORE";
  status: string;
  paymentStatus: string;
  subtotal: string;
  deliveryFee: string;
  total: string;
  addressSnapshot: {
    buildingId?: string;
    buildingName?: string;
    blockName?: string | null;
    floor?: string;
    apartment?: string;
    phone?: string;
    instructions?: string | null;
  } | null;
  scheduledSlot: string | null;
  note: string | null;
  paymentMethod: { id: string; code: string; name: string; requiresVerification: boolean; instructions: string | null };
  customer: { id: string; name: string; username: string | null; phone: string | null } | null;
  items: OrderItem[];
  payments: Array<{
    id: string;
    kind: "PAYMENT" | "REFUND";
    amount: string;
    reference: string | null;
    status: string;
    methodName: string;
    verifiedAt: string | null;
    createdAt: string;
  }>;
  history: Array<{
    id: string;
    previousStatus: string | null;
    newStatus: string;
    changedBy: string;
    note: string | null;
    changedAt: string;
  }>;
  delivery: {
    id: string;
    buildingId: string;
    status: string;
    deliveredAt: string | null;
    assignedStaffId: string | null;
  } | null;
  createdAt: string;
  completedAt: string | null;
};

export type CartEntry = {
  productId: string;
  quantity: number;
};

export type CartQuote = {
  items: Array<{
    productId: string;
    name: string;
    nameAm: string | null;
    unitPrice: string;
    quantity: number;
    lineTotal: string;
    unitSymbol: string;
    unitSize: string;
    stockQuantity: string;
    minOrderQuantity: string;
    available: boolean;
  }>;
  issues: Array<{ productId: string; reason: string }>;
  subtotal: string;
  deliveryFee: string;
  total: string;
};
