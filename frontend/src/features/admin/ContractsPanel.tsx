"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { adminApi } from "@/lib/adminClient";
import { formatAddisTime, formatEtb, formatQty, todayAddisDate } from "@/lib/format";
import { sweetConfirm, sweetPrompt } from "@/lib/sweetalert";
import type {
  ContractCustomerOption,
  ContractListResponse,
  ContractStatus,
  MilkContract,
  MilkContractDetail,
} from "@/types/contracts";
import type { Product } from "@/types/shop";

type ContractFormValues = {
  customerId: string;
  customerName: string;
  customerPhone: string;
  building: string;
  block: string;
  floor: string;
  apartment: string;
  productId: string;
  quantity: string;
  unitPrice: string;
  startDate: string;
  endDate: string;
  paymentArrangement: string;
  deliveryDays: string;
  deliveryArrangement: string;
  notes: string;
  status: "DRAFT" | "ACTIVE";
};

type RenewFormValues = {
  quantity: string;
  unitPrice: string;
  startDate: string;
  endDate: string;
  paymentArrangement: string;
  deliveryDays: string;
  deliveryArrangement: string;
  notes: string;
  status: "DRAFT" | "ACTIVE";
};

type Filters = {
  search: string;
  status: "" | ContractStatus;
  expiringSoon: boolean;
  from: string;
  to: string;
};

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function durationDays(start: string, end: string): number {
  const s = new Date(`${start}T00:00:00.000Z`);
  const e = new Date(`${end}T00:00:00.000Z`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 0;
  return Math.max(0, Math.round((e.getTime() - s.getTime()) / 86_400_000));
}

function emptyForm(): ContractFormValues {
  const start = todayAddisDate();
  return {
    customerId: "",
    customerName: "",
    customerPhone: "",
    building: "",
    block: "",
    floor: "",
    apartment: "",
    productId: "",
    quantity: "",
    unitPrice: "",
    startDate: start,
    endDate: addDaysIso(start, 30),
    paymentArrangement: "",
    deliveryDays: "Daily",
    deliveryArrangement: "",
    notes: "",
    status: "DRAFT",
  };
}

function contractToForm(c: MilkContract): ContractFormValues {
  return {
    customerId: c.customerId,
    customerName: c.customerName,
    customerPhone: c.customerPhone,
    building: c.building,
    block: c.block ?? "",
    floor: c.floor,
    apartment: c.apartment,
    productId: c.productId,
    quantity: c.quantity,
    unitPrice: c.unitPrice,
    startDate: c.startDate,
    endDate: c.endDate,
    paymentArrangement: c.paymentArrangement,
    deliveryDays: c.deliveryDays ?? "",
    deliveryArrangement: c.deliveryArrangement ?? "",
    notes: c.notes ?? "",
    status: c.status === "ACTIVE" ? "ACTIVE" : "DRAFT",
  };
}

function formToApi(v: ContractFormValues) {
  return {
    customerId: v.customerId,
    customerPhone: v.customerPhone.trim(),
    building: v.building.trim(),
    block: v.block.trim() || null,
    floor: v.floor.trim(),
    apartment: v.apartment.trim(),
    productId: v.productId,
    quantity: Number(v.quantity),
    unitPrice: Number(v.unitPrice),
    startDate: v.startDate,
    endDate: v.endDate,
    paymentArrangement: v.paymentArrangement.trim(),
    deliveryArrangement: v.deliveryArrangement.trim() || null,
    deliveryDays: v.deliveryDays.trim() || null,
    notes: v.notes.trim() || null,
  };
}

function ContractForm({
  mode,
  initial,
  customers,
  products,
  customerSearch,
  onCustomerSearch,
  saving,
  error,
  onSubmit,
  onCancel,
}: {
  mode: "create" | "edit";
  initial: ContractFormValues;
  customers: ContractCustomerOption[];
  products: Product[];
  customerSearch: string;
  onCustomerSearch: (value: string) => void;
  saving: boolean;
  error: string | null;
  onSubmit: (values: ContractFormValues) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<ContractFormValues>(initial);

  const set = <K extends keyof ContractFormValues>(key: K, value: ContractFormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  const selectCustomer = (id: string) => {
    const customer = customers.find((c) => c.id === id);
    const address = customer?.addresses[0];
    setValues((prev) => ({
      ...prev,
      customerId: id,
      customerName: customer?.name ?? prev.customerName,
      customerPhone: address?.phone ?? customer?.phone ?? prev.customerPhone,
      building: address?.building ?? prev.building,
      block: address?.block ?? "",
      floor: address?.floor ?? prev.floor,
      apartment: address?.apartment ?? prev.apartment,
    }));
  };

  const selectProduct = (id: string) => {
    const product = products.find((p) => p.id === id);
    setValues((prev) => ({
      ...prev,
      productId: id,
      unitPrice: product ? product.price : prev.unitPrice,
    }));
  };

  const total = Number(values.quantity || 0) * Number(values.unitPrice || 0);
  const customerMissing =
    values.customerId !== "" && !customers.some((c) => c.id === values.customerId) && values.customerName !== "";

  const valid =
    values.customerId !== "" &&
    values.productId !== "" &&
    values.customerPhone.trim().length >= 7 &&
    values.building.trim() !== "" &&
    values.floor.trim() !== "" &&
    values.apartment.trim() !== "" &&
    Number(values.quantity) > 0 &&
    Number(values.unitPrice) >= 0 &&
    values.startDate !== "" &&
    values.endDate !== "" &&
    values.endDate >= values.startDate &&
    values.paymentArrangement.trim() !== "";

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold">{mode === "create" ? "New Milk Contract" : "Edit Milk Contract"}</h2>

      <label className="flex flex-col gap-1 text-xs font-medium">
        Find Customer
        <Input
          value={customerSearch}
          onChange={(e) => onCustomerSearch(e.target.value)}
          placeholder="Search by name or phone..."
        />
      </label>

      <div className="grid gap-2.5 md:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-medium">
          Customer
          <Select value={values.customerId} onChange={(e) => selectCustomer(e.target.value)}>
            <option value="">Select customer</option>
            {customerMissing && <option value={values.customerId}>{values.customerName}</option>}
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.phone ? ` — ${c.phone}` : ""}
              </option>
            ))}
          </Select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Contracted Product
          <Select value={values.productId} onChange={(e) => selectProduct(e.target.value)}>
            <option value="">Select product</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({formatQty(p.unitSize)} {p.unit.symbol}) — {formatEtb(p.price)}
              </option>
            ))}
          </Select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Customer Phone
          <Input value={values.customerPhone} onChange={(e) => set("customerPhone", e.target.value)} />
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Building
          <Input value={values.building} onChange={(e) => set("building", e.target.value)} placeholder="e.g. Building 03" />
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Block (optional)
          <Input value={values.block} onChange={(e) => set("block", e.target.value)} />
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Floor
          <Input value={values.floor} onChange={(e) => set("floor", e.target.value)} />
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Apartment / House
          <Input value={values.apartment} onChange={(e) => set("apartment", e.target.value)} />
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Agreed Quantity (liters)
          <Input
            type="number"
            min="0"
            step="0.001"
            value={values.quantity}
            onChange={(e) => set("quantity", e.target.value)}
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Unit Price (ETB per liter)
          <Input
            type="number"
            min="0"
            step="0.01"
            value={values.unitPrice}
            onChange={(e) => set("unitPrice", e.target.value)}
          />
        </label>

        <div className="flex flex-col justify-end rounded-lg bg-cream px-3 py-2 text-xs">
          <span className="text-ink/65">Total Contract Value</span>
          <span className="text-base font-bold text-leaf">{formatEtb(total)}</span>
        </div>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Start Date
          <Input type="date" value={values.startDate} onChange={(e) => set("startDate", e.target.value)} />
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium">
          End Date
          <Input type="date" value={values.endDate} onChange={(e) => set("endDate", e.target.value)} />
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Payment Arrangement
          <Input
            value={values.paymentArrangement}
            onChange={(e) => set("paymentArrangement", e.target.value)}
            placeholder="e.g. Monthly cash, Telebirr"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Agreed Delivery Days
          <Input
            value={values.deliveryDays}
            onChange={(e) => set("deliveryDays", e.target.value)}
            placeholder="Daily, or e.g. Mon, Wed, Fri"
          />
        </label>
      </div>

      <label className="flex flex-col gap-1 text-xs font-medium">
        Delivery Arrangement
        <Textarea
          value={values.deliveryArrangement}
          onChange={(e) => set("deliveryArrangement", e.target.value)}
          placeholder="Optional delivery instructions or arrangement"
        />
      </label>

      <label className="flex flex-col gap-1 text-xs font-medium">
        Additional Notes
        <Textarea value={values.notes} onChange={(e) => set("notes", e.target.value)} />
      </label>

      {mode === "create" && (
        <label className="flex max-w-xs flex-col gap-1 text-xs font-medium">
          Initial Status
          <Select value={values.status} onChange={(e) => set("status", e.target.value as "DRAFT" | "ACTIVE")}>
            <option value="DRAFT">Draft</option>
            <option value="ACTIVE">Active</option>
          </Select>
        </label>
      )}

      {values.endDate < values.startDate && <p className="text-xs text-red-700">End date must be on or after start date.</p>}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={!valid || saving}
          onClick={() => onSubmit(values)}
        >
          {saving ? "Saving..." : mode === "create" ? "Create Contract" : "Save Changes"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}

function RenewForm({
  contract,
  saving,
  error,
  onSubmit,
  onCancel,
}: {
  contract: MilkContract;
  saving: boolean;
  error: string | null;
  onSubmit: (values: RenewFormValues) => void;
  onCancel: () => void;
}) {
  const startDate = addDaysIso(contract.endDate, 1);
  const [values, setValues] = useState<RenewFormValues>({
    quantity: contract.quantity,
    unitPrice: contract.unitPrice,
    startDate,
    endDate: addDaysIso(startDate, durationDays(contract.startDate, contract.endDate)),
    paymentArrangement: contract.paymentArrangement,
    deliveryDays: contract.deliveryDays ?? "",
    deliveryArrangement: contract.deliveryArrangement ?? "",
    notes: contract.notes ?? "",
    status: "ACTIVE",
  });

  const set = <K extends keyof RenewFormValues>(key: K, value: RenewFormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  const total = Number(values.quantity || 0) * Number(values.unitPrice || 0);
  const valid =
    Number(values.quantity) > 0 &&
    Number(values.unitPrice) >= 0 &&
    values.startDate !== "" &&
    values.endDate !== "" &&
    values.endDate >= values.startDate &&
    values.paymentArrangement.trim() !== "";

  return (
    <Card className="flex flex-col gap-3 border-leaf/40">
      <h2 className="text-sm font-semibold">Renew {contract.contractNumber}</h2>
      <p className="text-xs text-ink/65">
        {contract.customerName} • {contract.productName} • Previous period {contract.startDate} to {contract.endDate}
      </p>

      <div className="grid gap-2.5 md:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-medium">
          Agreed Quantity (liters)
          <Input type="number" min="0" step="0.001" value={values.quantity} onChange={(e) => set("quantity", e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Unit Price (ETB per liter)
          <Input type="number" min="0" step="0.01" value={values.unitPrice} onChange={(e) => set("unitPrice", e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          New Start Date
          <Input type="date" value={values.startDate} onChange={(e) => set("startDate", e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          New End Date
          <Input type="date" value={values.endDate} onChange={(e) => set("endDate", e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Payment Arrangement
          <Input value={values.paymentArrangement} onChange={(e) => set("paymentArrangement", e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Agreed Delivery Days
          <Input value={values.deliveryDays} onChange={(e) => set("deliveryDays", e.target.value)} />
        </label>
        <div className="flex flex-col justify-end rounded-lg bg-cream px-3 py-2 text-xs">
          <span className="text-ink/65">New Total Contract Value</span>
          <span className="text-base font-bold text-leaf">{formatEtb(total)}</span>
        </div>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Initial Status
          <Select value={values.status} onChange={(e) => set("status", e.target.value as "DRAFT" | "ACTIVE")}>
            <option value="DRAFT">Draft</option>
            <option value="ACTIVE">Active</option>
          </Select>
        </label>
      </div>

      <label className="flex flex-col gap-1 text-xs font-medium">
        Delivery Arrangement
        <Textarea value={values.deliveryArrangement} onChange={(e) => set("deliveryArrangement", e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium">
        Additional Notes
        <Textarea value={values.notes} onChange={(e) => set("notes", e.target.value)} />
      </label>

      {values.endDate < values.startDate && <p className="text-xs text-red-700">End date must be on or after start date.</p>}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}

      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!valid || saving} onClick={() => onSubmit(values)}>
          {saving ? "Renewing..." : "Renew Contract"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}

function statusBadge(status: ContractStatus) {
  const label = status.charAt(0) + status.slice(1).toLowerCase();
  switch (status) {
    case "ACTIVE":
      return <Badge>{label}</Badge>;
    case "DRAFT":
      return <Badge variant="gray">{label}</Badge>;
    case "EXPIRED":
      return <Badge variant="amber">{label}</Badge>;
    case "TERMINATED":
      return <Badge variant="red">{label}</Badge>;
    case "RENEWED":
      return <Badge variant="gray">{label}</Badge>;
  }
}

function ContractDetail({
  contract,
  loading,
  canManage,
  onSettle,
  onMarkPaid,
  onDeleteDelivery,
  settling,
  markingPaid,
  deletingDelivery,
}: {
  contract: MilkContractDetail | undefined;
  loading: boolean;
  canManage: boolean;
  onSettle: (contract: MilkContractDetail) => void;
  onMarkPaid: (contract: MilkContractDetail) => void;
  onDeleteDelivery: (contract: MilkContractDetail, deliveryId: string) => void;
  settling: boolean;
  markingPaid: boolean;
  deletingDelivery: boolean;
}) {
  if (loading) return <p className="text-xs text-ink/65">Loading contract details...</p>;
  if (!contract) return null;

  const ended = contract.endDate <= todayAddisDate();
  const settlementBadge = contract.paidAt ? (
    <Badge>Paid</Badge>
  ) : contract.settledAt ? (
    <Badge variant="amber">Settled · payment pending</Badge>
  ) : ended && contract.status !== "DRAFT" ? (
    <Badge variant="red">Awaiting settlement</Badge>
  ) : (
    <Badge variant="gray">Open</Badge>
  );

  return (
    <div className="flex flex-col gap-2.5 rounded-lg bg-cream p-3 text-xs">
      <div className="grid gap-1.5 md:grid-cols-2">
        <p><span className="text-ink/60">Customer:</span> {contract.customer.name}{contract.customer.username ? ` (@${contract.customer.username})` : ""}</p>
        <p><span className="text-ink/60">Phone:</span> {contract.customerPhone}</p>
        <p>
          <span className="text-ink/60">Address:</span> {contract.building}
          {contract.block ? ` (${contract.block})` : ""}, Fl {contract.floor}, Apt {contract.apartment}
        </p>
        <p><span className="text-ink/60">Product:</span> {contract.productName} ({contract.unitLabel})</p>
        <p><span className="text-ink/60">Agreed quantity:</span> {formatQty(contract.quantity)} {contract.unitLabel} per delivery</p>
        <p><span className="text-ink/60">Unit price:</span> {formatEtb(contract.unitPrice)}</p>
        <p><span className="text-ink/60">Daily deliveries:</span> {contract.deliveryCount} recorded</p>
        <p><span className="text-ink/60">Skipped days:</span> {contract.skippedCount}</p>
        <p><span className="text-ink/60">Milk received:</span> {formatQty(contract.deliveredQuantity)} {contract.unitLabel}</p>
        <p><span className="text-ink/60">Amount due:</span> <span className="font-bold text-leaf">{formatEtb(contract.amountDue)}</span></p>
        <p><span className="text-ink/60">Duration:</span> {contract.startDate} to {contract.endDate} ({durationDays(contract.startDate, contract.endDate)} days)</p>
        <p><span className="text-ink/60">Payment arrangement:</span> {contract.paymentArrangement}</p>
        <p><span className="text-ink/60">Delivery days:</span> {contract.deliveryDays ?? "Daily"}</p>
        <p><span className="text-ink/60">Settlement:</span> {settlementBadge}</p>
        <p className="md:col-span-2"><span className="text-ink/60">Delivery arrangement:</span> {contract.deliveryArrangement ?? "Not specified"}</p>
        <p className="md:col-span-2"><span className="text-ink/60">Notes:</span> {contract.notes ?? "None"}</p>
        <p><span className="text-ink/60">Created:</span> {formatAddisTime(contract.createdAt)}</p>
        <p><span className="text-ink/60">Last modified:</span> {formatAddisTime(contract.updatedAt)}</p>
        {contract.renewedFrom && (
          <p className="md:col-span-2">
            <span className="text-ink/60">Renewed from:</span> {contract.renewedFrom.contractNumber} ({contract.renewedFrom.startDate} to {contract.renewedFrom.endDate})
          </p>
        )}
        {contract.renewals.length > 0 && (
          <p className="md:col-span-2">
            <span className="text-ink/60">Renewed as:</span>{" "}
            {contract.renewals.map((r) => `${r.contractNumber} (${r.status})`).join(", ")}
          </p>
        )}
        {contract.terminatedAt && (
          <p className="md:col-span-2">
            <span className="text-ink/60">Terminated:</span> {formatAddisTime(contract.terminatedAt)}
            {contract.terminationReason ? ` — ${contract.terminationReason}` : ""}
          </p>
        )}
      </div>

      {contract.settledAt && (
        <div className="rounded-lg border border-leaf/30 bg-white p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">Settlement</p>
            <span className="font-bold text-leaf">{formatEtb(contract.settledAmount ?? contract.amountDue)}</span>
          </div>
          <p className="mt-1 text-ink/70">
            {formatQty(contract.settledQuantity ?? contract.deliveredQuantity)} {contract.unitLabel} received • Settled{" "}
            {formatAddisTime(contract.settledAt)}
          </p>
          {contract.settlementNote && <p className="text-ink/70">Note: {contract.settlementNote}</p>}
          <p className="text-ink/70">
            {contract.paidAt ? `Payment received ${formatAddisTime(contract.paidAt)}` : "Payment not received yet"}
          </p>
        </div>
      )}

      <div className="border-t border-black/10 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">Daily Delivery Check ({contract.recordedCount})</p>
          <div className="flex flex-wrap gap-2">
            {canManage && !contract.settledAt && ended && contract.status !== "DRAFT" && (
              <Button
                type="button"
                className="h-8 px-2.5 text-xs"
                disabled={settling}
                onClick={() => onSettle(contract)}
              >
                {settling ? "Settling..." : "Settle Contract"}
              </Button>
            )}
            {canManage && contract.settledAt && !contract.paidAt && (
              <Button
                type="button"
                className="h-8 px-2.5 text-xs"
                disabled={markingPaid}
                onClick={() => onMarkPaid(contract)}
              >
                {markingPaid ? "Saving..." : "Mark Paid"}
              </Button>
            )}
          </div>
        </div>
        <p className="mt-0.5 text-ink/60">Amount due is calculated from the milk actually delivered × unit price.</p>
        {contract.deliveries.length === 0 ? (
          <p className="mt-2 text-ink/60">No daily deliveries recorded yet. Use the Milk Deliveries page to check them off.</p>
        ) : (
          <div className="mt-2 flex max-h-64 flex-col overflow-y-auto">
            {contract.deliveries.map((delivery) => (
              <div
                key={delivery.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-black/5 py-1.5 last:border-0"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{delivery.deliveryDate}</span>
                  <Badge variant={delivery.status === "DELIVERED" ? "default" : "gray"}>{delivery.status}</Badge>
                  <span>
                    {delivery.status === "DELIVERED"
                      ? `${formatQty(delivery.quantity)} ${contract.unitLabel}`
                      : "No delivery"}
                  </span>
                  {delivery.note && <span className="text-ink/60">{delivery.note}</span>}
                </div>
                {canManage && !contract.settledAt && (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-7 border-red-300 px-2 text-[11px] text-red-700"
                    disabled={deletingDelivery}
                    onClick={() => onDeleteDelivery(contract, delivery.id)}
                  >
                    Remove
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="border-t border-black/10 pt-2">
        <p className="mb-1 font-semibold">Contract History</p>
        {contract.history.length === 0 ? (
          <p className="text-ink/60">No history recorded.</p>
        ) : (
          <div className="flex flex-col gap-1">
            {contract.history.map((h) => (
              <p key={h.id}>
                {formatAddisTime(h.createdAt)} — {h.action} by {h.changedByName}
                {h.note ? `: ${h.note}` : ""}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function ContractsPanel({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const [filters, setFilters] = useState<Filters>({ search: "", status: "", expiringSoon: false, from: "", to: "" });
  const [page, setPage] = useState(1);
  const [customerSearch, setCustomerSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<MilkContract | null>(null);
  const [renewing, setRenewing] = useState<MilkContract | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [filters]);

  const params = new URLSearchParams();
  if (filters.search.trim()) params.set("search", filters.search.trim());
  if (filters.status) params.set("status", filters.status);
  if (filters.expiringSoon) params.set("expiringSoon", "true");
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  params.set("page", String(page));
  params.set("pageSize", "20");

  const contracts = useQuery({
    queryKey: ["admin-contracts", filters, page],
    queryFn: () => adminApi<ContractListResponse>(`/contracts?${params.toString()}`),
  });

  const customers = useQuery({
    queryKey: ["contract-customers", customerSearch],
    queryFn: () =>
      adminApi<ContractCustomerOption[]>(
        `/contracts/customer-options${customerSearch.trim() ? `?search=${encodeURIComponent(customerSearch.trim())}` : ""}`,
      ),
    enabled: creating || editing !== null,
  });

  const products = useQuery({
    queryKey: ["admin-products"],
    queryFn: () => adminApi<Product[]>("/products?all=1"),
  });

  const detail = useQuery({
    queryKey: ["admin-contract", expandedId],
    queryFn: () => adminApi<MilkContractDetail>(`/contracts/${expandedId}`),
    enabled: expandedId !== null,
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["admin-contracts"] });
    void qc.invalidateQueries({ queryKey: ["admin-contract"] });
    void qc.invalidateQueries({ queryKey: ["admin-contract-summary"] });
    void qc.invalidateQueries({ queryKey: ["admin-contract-daily"] });
  };

  const createContract = useMutation({
    mutationFn: (values: ContractFormValues) =>
      adminApi<MilkContract>("/contracts", {
        method: "POST",
        body: { ...formToApi(values), status: values.status },
      }),
    onSuccess: () => {
      setCreating(false);
      invalidate();
    },
  });

  const updateContract = useMutation({
    mutationFn: (values: ContractFormValues) =>
      adminApi<MilkContract>(`/contracts/${editing!.id}`, { method: "PATCH", body: formToApi(values) }),
    onSuccess: () => {
      setEditing(null);
      invalidate();
    },
  });

  const renewContract = useMutation({
    mutationFn: (values: RenewFormValues) =>
      adminApi<MilkContract>(`/contracts/${renewing!.id}/renew`, {
        method: "POST",
        body: {
          quantity: Number(values.quantity),
          unitPrice: Number(values.unitPrice),
          startDate: values.startDate,
          endDate: values.endDate,
          paymentArrangement: values.paymentArrangement.trim(),
          deliveryArrangement: values.deliveryArrangement.trim() || null,
          deliveryDays: values.deliveryDays.trim() || null,
          notes: values.notes.trim() || null,
          status: values.status,
        },
      }),
    onSuccess: () => {
      setRenewing(null);
      invalidate();
    },
  });

  const changeStatus = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "activate" | "deactivate" }) =>
      adminApi(`/contracts/${id}/${action}`, { method: "POST" }),
    onSuccess: invalidate,
  });

  const terminateContract = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      adminApi(`/contracts/${id}/terminate`, { method: "POST", body: { reason } }),
    onSuccess: invalidate,
  });

  const settleContract = useMutation({
    mutationFn: ({ id, note }: { id: string; note?: string }) =>
      adminApi(`/contracts/${id}/settle`, { method: "POST", body: { note } }),
    onSuccess: invalidate,
  });

  const markPaid = useMutation({
    mutationFn: ({ id, note }: { id: string; note?: string }) =>
      adminApi(`/contracts/${id}/mark-paid`, { method: "POST", body: { note } }),
    onSuccess: invalidate,
  });

  const deleteDelivery = useMutation({
    mutationFn: ({ contractId, deliveryId }: { contractId: string; deliveryId: string }) =>
      adminApi(`/contracts/${contractId}/deliveries/${deliveryId}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });

  const openCreate = () => {
    setCreating(true);
    setEditing(null);
    setRenewing(null);
    setCustomerSearch("");
    createContract.reset();
  };

  const openEdit = (contract: MilkContract) => {
    setEditing(contract);
    setCreating(false);
    setRenewing(null);
    setCustomerSearch("");
    updateContract.reset();
  };

  const openRenew = (contract: MilkContract) => {
    setRenewing(contract);
    setCreating(false);
    setEditing(null);
    renewContract.reset();
  };

  const terminate = async (contract: MilkContract) => {
    const reason = await sweetPrompt({
      title: `Terminate ${contract.contractNumber}?`,
      text: "This stops the contract immediately. You can add an optional reason.",
      placeholder: "Optional reason",
      confirmButtonText: "Terminate",
      danger: true,
    });
    if (reason === null) return;
    terminateContract.mutate({ id: contract.id, reason: reason.trim() || undefined });
  };

  const settle = async (contract: MilkContractDetail) => {
    const note = await sweetPrompt({
      title: `Settle ${contract.contractNumber}?`,
      text: `${formatQty(contract.deliveredQuantity)} delivered. Amount due: ${formatEtb(contract.amountDue)}. Add an optional settlement note.`,
      placeholder: "Optional settlement note",
      confirmButtonText: "Settle Contract",
    });
    if (note === null) return;
    settleContract.mutate({ id: contract.id, note: note.trim() || undefined });
  };

  const markContractPaid = async (contract: MilkContractDetail) => {
    const note = await sweetPrompt({
      title: `Record payment for ${contract.contractNumber}?`,
      text: `Amount: ${formatEtb(contract.settledAmount ?? contract.amountDue)}. Add an optional payment note.`,
      placeholder: "Optional payment note",
      confirmButtonText: "Record Payment",
    });
    if (note === null) return;
    markPaid.mutate({ id: contract.id, note: note.trim() || undefined });
  };

  const removeDelivery = async (contract: MilkContractDetail, deliveryId: string) => {
    const confirmed = await sweetConfirm({
      title: "Remove delivery record?",
      text: `This removes the record from ${contract.contractNumber} and cannot be undone.`,
      confirmButtonText: "Remove Record",
      danger: true,
    });
    if (!confirmed) return;
    deleteDelivery.mutate({ contractId: contract.id, deliveryId });
  };

  const items = contracts.data?.items ?? [];
  const mutationError =
    createContract.error?.message ??
    updateContract.error?.message ??
    renewContract.error?.message ??
    changeStatus.error?.message ??
    terminateContract.error?.message ??
    settleContract.error?.message ??
    markPaid.error?.message ??
    deleteDelivery.error?.message ??
    null;

  return (
    <div className="flex flex-col gap-3">
      {creating && (
        <ContractForm
          key="create"
          mode="create"
          initial={emptyForm()}
          customers={customers.data ?? []}
          products={products.data ?? []}
          customerSearch={customerSearch}
          onCustomerSearch={setCustomerSearch}
          saving={createContract.isPending}
          error={createContract.error?.message ?? null}
          onSubmit={(values) => createContract.mutate(values)}
          onCancel={() => setCreating(false)}
        />
      )}

      {editing && (
        <ContractForm
          key={editing.id}
          mode="edit"
          initial={contractToForm(editing)}
          customers={customers.data ?? []}
          products={products.data ?? []}
          customerSearch={customerSearch}
          onCustomerSearch={setCustomerSearch}
          saving={updateContract.isPending}
          error={updateContract.error?.message ?? null}
          onSubmit={(values) => updateContract.mutate(values)}
          onCancel={() => setEditing(null)}
        />
      )}

      {renewing && (
        <RenewForm
          key={renewing.id}
          contract={renewing}
          saving={renewContract.isPending}
          error={renewContract.error?.message ?? null}
          onSubmit={(values) => renewContract.mutate(values)}
          onCancel={() => setRenewing(null)}
        />
      )}

      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Search
            <Input
              className="w-56"
              value={filters.search}
              onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
              placeholder="Contract no, name, phone..."
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Status
            <Select
              className="w-40"
              value={filters.status}
              onChange={(e) => setFilters((prev) => ({ ...prev, status: e.target.value as Filters["status"] }))}
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="DRAFT">Draft</option>
              <option value="EXPIRED">Expired</option>
              <option value="RENEWED">Renewed</option>
              <option value="TERMINATED">Terminated</option>
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            From
            <Input
              className="w-40"
              type="date"
              value={filters.from}
              onChange={(e) => setFilters((prev) => ({ ...prev, from: e.target.value }))}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            To
            <Input
              className="w-40"
              type="date"
              value={filters.to}
              onChange={(e) => setFilters((prev) => ({ ...prev, to: e.target.value }))}
            />
          </label>
          <label className="flex h-11 items-center gap-1.5 text-xs font-medium">
            <input
              type="checkbox"
              checked={filters.expiringSoon}
              onChange={(e) => setFilters((prev) => ({ ...prev, expiringSoon: e.target.checked }))}
            />
            Expiring soon
          </label>
          <Button
            type="button"
            variant="outline"
            className="h-11 px-3 text-xs"
            onClick={() => setFilters({ search: "", status: "", expiringSoon: false, from: "", to: "" })}
          >
            Reset
          </Button>
          {canManage && (
            <Button type="button" className="ml-auto h-11 px-3 text-xs" onClick={openCreate}>
              New Contract
            </Button>
          )}
        </div>

        {mutationError && <p role="alert" className="text-xs text-red-700">{mutationError}</p>}
      </Card>

      {contracts.isPending ? (
        <p className="text-sm text-ink/70">Loading contracts...</p>
      ) : contracts.isError ? (
        <p role="alert" className="text-sm text-red-700">{contracts.error.message}</p>
      ) : items.length === 0 ? (
        <Card className="py-8 text-center text-sm text-ink/60">No contracts found.</Card>
      ) : (
        <div className="flex flex-col gap-3">
          {items.map((contract) => {
            const expanded = expandedId === contract.id;
            const canRenew = contract.status !== "TERMINATED" && contract.status !== "RENEWED";
            const canEdit = contract.status !== "TERMINATED" && contract.status !== "RENEWED";
            return (
              <Card
                key={contract.id}
                className={`flex flex-col gap-2.5 ${contract.isExpiringSoon ? "border-amber-400 bg-amber-50/50" : ""}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold">{contract.contractNumber}</span>
                      {statusBadge(contract.status)}
                      {contract.isExpiringSoon && <Badge variant="amber">Expiring soon</Badge>}
                    </div>
                    <p className="text-xs text-ink/65">
                      {contract.customerName} • {contract.customerPhone}
                    </p>
                  </div>
                  <span className="font-bold text-leaf">{formatEtb(contract.totalValue)}</span>
                </div>

                <p className="text-xs text-ink/80">
                  {contract.productName} • {formatQty(contract.quantity)} liters at {formatEtb(contract.unitPrice)}
                </p>
                <p className="text-xs text-ink/70">
                  {contract.startDate} to {contract.endDate} • Payment: {contract.paymentArrangement}
                  {contract.deliveryDays ? ` • Delivery: ${contract.deliveryDays}` : ""}
                </p>
                <p className="text-xs text-ink/70">
                  {contract.building}
                  {contract.block ? ` (${contract.block})` : ""}, Fl {contract.floor}, Apt {contract.apartment}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-9 px-3 text-xs"
                    onClick={() => setExpandedId(expanded ? null : contract.id)}
                  >
                    {expanded ? "Hide Details" : "View Details"}
                  </Button>
                  {canManage && canEdit && (
                    <Button type="button" variant="outline" className="h-9 px-3 text-xs" onClick={() => openEdit(contract)}>
                      Edit
                    </Button>
                  )}
                  {canManage && contract.status === "DRAFT" && (
                    <Button
                      type="button"
                      className="h-9 px-3 text-xs"
                      disabled={changeStatus.isPending}
                      onClick={() => changeStatus.mutate({ id: contract.id, action: "activate" })}
                    >
                      Activate
                    </Button>
                  )}
                  {canManage && contract.status === "ACTIVE" && (
                    <Button
                      type="button"
                      variant="outline"
                      className="h-9 px-3 text-xs"
                      disabled={changeStatus.isPending}
                      onClick={() => changeStatus.mutate({ id: contract.id, action: "deactivate" })}
                    >
                      Deactivate
                    </Button>
                  )}
                  {canManage && canRenew && (
                    <Button type="button" variant="outline" className="h-9 px-3 text-xs" onClick={() => openRenew(contract)}>
                      Renew
                    </Button>
                  )}
                  {canManage && canRenew && (
                    <Button
                      type="button"
                      variant="outline"
                      className="h-9 border-red-300 px-3 text-xs text-red-700"
                      disabled={terminateContract.isPending}
                      onClick={() => terminate(contract)}
                    >
                      Terminate
                    </Button>
                  )}
                </div>

                {expanded && (
                  <ContractDetail
                    contract={detail.data?.id === contract.id ? detail.data : undefined}
                    loading={detail.isPending || detail.isFetching}
                    canManage={canManage}
                    onSettle={settle}
                    onMarkPaid={markContractPaid}
                    onDeleteDelivery={removeDelivery}
                    settling={settleContract.isPending}
                    markingPaid={markPaid.isPending}
                    deletingDelivery={deleteDelivery.isPending}
                  />
                )}
              </Card>
            );
          })}
        </div>
      )}

      {contracts.data && contracts.data.total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink/70">
          <span>
            {contracts.data.total} contract{contracts.data.total === 1 ? "" : "s"} • Page {contracts.data.page} of{" "}
            {Math.max(1, contracts.data.totalPages)}
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3 text-xs"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3 text-xs"
              disabled={page >= Math.max(1, contracts.data.totalPages)}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
