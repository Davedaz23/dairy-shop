"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Phone } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { adminApi } from "@/lib/adminClient";
import { formatEtb, formatQty } from "@/lib/format";
import type { ApartmentBuilding } from "@/types/shop";

type DeliveryItem = {
  id: string;
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  paymentMethod: { code: string; name: string };
  total: string;
  scheduledSlot: string | null;
  buildingId: string;
  buildingName: string;
  addressSnapshot: { blockName?: string | null; floor?: string; apartment?: string; instructions?: string | null } | null;
  customerName: string;
  customerPhone: string;
  items: Array<{ productName: string; unitLabel: string; quantity: string }>;
  status: string;
  deliveredAt: string | null;
  assignedTo: { id: string; fullName: string } | null;
};

type DeliveriesResponse = {
  deliveries: DeliveryItem[];
  groups: Array<{ buildingId: string; buildingName: string; deliveries: DeliveryItem[] }>;
};

export function DeliveriesPanel({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const [buildingFilter, setBuildingFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [groupedView, setGroupedView] = useState(true);
  const [selectedStaff, setSelectedStaff] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [cashChecked, setCashChecked] = useState<Record<string, boolean>>({});

  const params = new URLSearchParams();
  if (buildingFilter) params.set("buildingId", buildingFilter);
  if (statusFilter) params.set("status", statusFilter);
  const qs = params.toString() ? `?${params.toString()}` : "";

  const deliveries = useQuery({
    queryKey: ["admin-deliveries", buildingFilter, statusFilter],
    queryFn: () => adminApi<DeliveriesResponse>(`/deliveries${qs}`),
  });

  const buildings = useQuery({
    queryKey: ["apartments-all"],
    enabled: canManage,
    queryFn: () => adminApi<ApartmentBuilding[]>("/apartments?all=1"),
  });

  const staff = useQuery({
    queryKey: ["delivery-staff"],
    enabled: canManage,
    queryFn: () => adminApi<Array<{ id: string; fullName: string; username: string }>>("/deliveries/staff"),
  });

  const assign = useMutation({
    mutationFn: ({ id, staffId }: { id: string; staffId: string }) =>
      adminApi(`/deliveries/${id}/assign`, { method: "POST", body: { staffId } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-deliveries"] }),
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status, note, cashCollected }: { id: string; status: string; note?: string; cashCollected?: boolean }) =>
      adminApi(`/deliveries/${id}/status`, { method: "PATCH", body: { status, note: note || undefined, cashCollected } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin-deliveries"] });
      void qc.invalidateQueries({ queryKey: ["admin-orders"] });
      void qc.invalidateQueries({ queryKey: ["admin-dashboard"] });
    },
  });

  const renderDelivery = (d: DeliveryItem) => {
    const staffChoice = selectedStaff[d.id] ?? d.assignedTo?.id ?? "";
    const noteVal = notes[d.id] ?? "";
    const isCashPending = d.paymentMethod.code === "CASH" && d.paymentStatus !== "PAID";
    const collectCash = cashChecked[d.id] ?? isCashPending;

    return (
      <Card key={d.id} className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-bold">
              {d.orderNumber} — {d.customerName}
            </p>
            <p className="text-xs text-ink/70">
              {d.buildingName}
              {d.addressSnapshot?.blockName ? ` (${d.addressSnapshot.blockName})` : ""}, Fl {d.addressSnapshot?.floor}, Apt{" "}
              {d.addressSnapshot?.apartment}
            </p>
            {d.customerPhone && (
              <a href={`tel:${d.customerPhone}`} className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-leaf underline">
                <Phone className="size-3" aria-hidden />
                {d.customerPhone}
              </a>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={d.status === "DELIVERED" ? "default" : d.status === "FAILED" || d.status === "CANCELLED" ? "red" : "amber"}>
              {d.status.replaceAll("_", " ")}
            </Badge>
            <Badge variant={d.paymentStatus === "PAID" ? "default" : "amber"}>
              {d.paymentMethod.name}: {d.paymentStatus}
            </Badge>
            <span className="font-bold text-leaf">{formatEtb(d.total)}</span>
          </div>
        </div>

        <p className="text-xs text-ink/80">
          {d.items.map((i) => `${i.productName} (${i.unitLabel}) × ${formatQty(i.quantity)}`).join(", ")}
        </p>
        {d.addressSnapshot?.instructions && (
          <p className="text-xs text-ink/65">Instructions: {d.addressSnapshot.instructions}</p>
        )}
        {d.assignedTo && <p className="text-xs text-ink/70">Assigned to: {d.assignedTo.fullName}</p>}

        {canManage && d.status !== "DELIVERED" && d.status !== "CANCELLED" && (
          <div className="flex flex-wrap items-center gap-2">
            <Select
              className="h-9 w-48 text-xs"
              value={staffChoice}
              onChange={(e) => setSelectedStaff((prev) => ({ ...prev, [d.id]: e.target.value }))}
            >
              <option value="">Select delivery person</option>
              {(staff.data ?? []).map((u) => (
                <option key={u.id} value={u.id}>{u.fullName}</option>
              ))}
            </Select>
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3 text-xs"
              disabled={!staffChoice || assign.isPending}
              onClick={() => assign.mutate({ id: d.id, staffId: staffChoice })}
            >
              Assign
            </Button>
          </div>
        )}

        {d.status !== "DELIVERED" && d.status !== "CANCELLED" && (
          <div className="flex flex-col gap-2 border-t border-black/8 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                className="h-9 flex-1 text-xs"
                value={noteVal}
                onChange={(e) => setNotes((prev) => ({ ...prev, [d.id]: e.target.value }))}
                placeholder="Delivery note (optional, or reason if failed)"
              />
              {isCashPending && d.orderStatus === "OUT_FOR_DELIVERY" && (
                <label className="flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={collectCash}
                    onChange={(e) => setCashChecked((prev) => ({ ...prev, [d.id]: e.target.checked }))}
                    className="accent-leaf"
                  />
                  Cash collected
                </label>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {d.orderStatus === "PREPARING" && (
                <Button
                  type="button"
                  className="h-9 px-3 text-xs"
                  disabled={updateStatus.isPending}
                  onClick={() => updateStatus.mutate({ id: d.id, status: "OUT_FOR_DELIVERY", note: noteVal })}
                >
                  Start Delivery
                </Button>
              )}
              {d.orderStatus === "OUT_FOR_DELIVERY" && (
                <Button
                  type="button"
                  className="h-9 px-3 text-xs"
                  disabled={updateStatus.isPending}
                  onClick={() =>
                    updateStatus.mutate({ id: d.id, status: "DELIVERED", note: noteVal, cashCollected: collectCash })
                  }
                >
                  Mark Delivered
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                className="h-9 border-red-300 px-3 text-xs text-red-700"
                disabled={updateStatus.isPending}
                onClick={() => updateStatus.mutate({ id: d.id, status: "FAILED", note: noteVal })}
              >
                Failed Attempt
              </Button>
            </div>
          </div>
        )}
      </Card>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant={groupedView ? "default" : "outline"}
          className="h-9 px-3 text-xs"
          onClick={() => setGroupedView(true)}
        >
          Grouped by Building
        </Button>
        <Button
          type="button"
          variant={!groupedView ? "default" : "outline"}
          className="h-9 px-3 text-xs"
          onClick={() => setGroupedView(false)}
        >
          Flat List
        </Button>

        {canManage && (
          <Select className="h-9 w-48 text-xs" value={buildingFilter} onChange={(e) => setBuildingFilter(e.target.value)}>
            <option value="">All Buildings</option>
            {(buildings.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </Select>
        )}

        <Select className="h-9 w-44 text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All Statuses</option>
          {["UNASSIGNED", "ASSIGNED", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED", "CANCELLED"].map((s) => (
            <option key={s} value={s}>{s.replaceAll("_", " ")}</option>
          ))}
        </Select>
      </div>

      {updateStatus.isError && <p role="alert" className="text-sm text-red-700">{updateStatus.error.message}</p>}
      {assign.isError && <p role="alert" className="text-sm text-red-700">{assign.error.message}</p>}

      {deliveries.isPending ? (
        <p className="text-sm text-ink/70">Loading deliveries...</p>
      ) : deliveries.isError ? (
        <p role="alert" className="text-sm text-red-700">{deliveries.error.message}</p>
      ) : deliveries.data.deliveries.length === 0 ? (
        <Card className="py-8 text-center text-sm text-ink/60">No deliveries match your filter.</Card>
      ) : groupedView ? (
        <div className="flex flex-col gap-4">
          {deliveries.data.groups.map((g) => (
            <section key={g.buildingId} className="flex flex-col gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-bold text-leaf">
                <Building2 className="size-4" aria-hidden />
                {g.buildingName} ({g.deliveries.length})
              </h2>
              {g.deliveries.map(renderDelivery)}
            </section>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-3">{deliveries.data.deliveries.map(renderDelivery)}</div>
      )}
    </div>
  );
}
