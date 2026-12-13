export type ContractStatus = "DRAFT" | "ACTIVE" | "EXPIRED" | "TERMINATED" | "RENEWED";

export type ContractRef = {
  id: string;
  contractNumber: string;
  status: ContractStatus;
  startDate: string;
  endDate: string;
};

export type MilkContract = {
  id: string;
  contractNumber: string;
  rawContractNumber: number;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customer: {
    id: string;
    name: string;
    username: string | null;
    phone: string | null;
  };
  building: string;
  block: string | null;
  floor: string;
  apartment: string;
  productId: string;
  productName: string;
  unitLabel: string;
  quantity: string;
  unitPrice: string;
  totalValue: string;
  startDate: string;
  endDate: string;
  paymentArrangement: string;
  deliveryArrangement: string | null;
  deliveryDays: string | null;
  status: ContractStatus;
  notes: string | null;
  isExpiringSoon: boolean;
  renewedFrom: ContractRef | null;
  renewals: ContractRef[];
  renewalDate: string | null;
  terminatedAt: string | null;
  terminationReason: string | null;
  createdById: string | null;
  updatedById: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ContractHistoryEntry = {
  id: string;
  action: string;
  changedById: string | null;
  changedByName: string;
  note: string | null;
  details: unknown;
  createdAt: string;
};

export type MilkContractDetail = MilkContract & {
  history: ContractHistoryEntry[];
};

export type ContractListResponse = {
  items: MilkContract[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  warningDays: number;
};

export type ContractSummary = {
  totalActive: number;
  expiringSoon: number;
  expired: number;
  totalContractedQuantity: string;
  warningDays: number;
};

export type ContractCustomerOption = {
  id: string;
  name: string;
  username: string | null;
  phone: string | null;
  addresses: Array<{
    building: string;
    block: string | null;
    floor: string;
    apartment: string;
    phone: string;
  }>;
};
