"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { adminApi } from "@/lib/adminClient";
import { formatAddisTime, formatEtb, formatQty } from "@/lib/format";
import type { Order } from "@/types/shop";

function nextActions(fulfillment: Order["fulfillment"], status: string): Array<{ label: string; next: string }> {
  if (fulfillment === "PICKUP") {
    switch (status) {
      case "PENDING": return [{ label: "Confirm", next: "CONFIRMED" }];
      case "CONFIRMED": return [{ label: "Start Preparing", next: "PREPARING" }];
      case "PREPARING": return [{ label: "Ready for Pickup", next: "READY_FOR_PICKUP" }];
      case "READY_FOR_PICKUP": return [{ label: "Mark Picked Up", next: "DELIVERED" }];
      default: return [];
    }
  }
  if (fulfillment === "DELIVERY") {
    switch (status) {
      case "PENDING": return [{ label: "Confirm", next: "CONFIRMED" }];
      case "CONFIRMED": return [{ label: "Start Preparing", next: "PREPARING" }];
      case "PREPARING": return [{ label: "Out for Delivery", next: "OUT_FOR_DELIVERY" }];
      case "OUT_FOR_DELIVERY": return [{ label: "Mark Delivered", next: "DELIVERED" }];
      default: return [];
    }
  }
  return [];
}

export function OrdersPanel() {
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("");
  const [channelFilter, setChannelFilter] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const params = new URLSearchParams();
  if (statusFilter) params.set("status", statusFilter);
  if (channelFilter) params.set("channel", channelFilter);
  const qs = params.toString() ? `?${params.toString()}` : "";

  const orders = useQuery({
    queryKey: ["admin-orders", statusFilter, channelFilter],
    queryFn: () => adminApi<Order[]>(`/orders${qs}`),
  });

  const changeStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      adminApi(`/orders/${id}/status`, { method: "PATCH", body: { status } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin-orders"] });
      void qc.invalidateQueries({ queryKey: ["admin-dashboard"] });
      void qc.invalidateQueries({ queryKey: ["admin-deliveries"] });
      void qc.invalidateQueries({ queryKey: ["admin-inventory"] });
    },
  });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Select className="w-48" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All Statuses</option>
          {["PENDING", "CONFIRMED", "PREPARING", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"].map((s) => (
            <option key={s} value={s}>{s.replaceAll("_", " ")}</option>
          ))}
        </Select>
        <Select className="w-44" value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)}>
          <option value="">All Channels</option>
          <option value="TELEGRAM">Telegram Order</option>
          <option value="WALK_IN">Physical Shop Sale</option>
        </Select>
      </div>

      {changeStatus.isError && (
        <p role="alert" className="text-sm text-red-700">{changeStatus.error.message}</p>
      )}

      {orders.isPending ? (
        <p className="text-sm text-ink/70">Loading orders...</p>
      ) : orders.isError ? (
        <p role="alert" className="text-sm text-red-700">{orders.error.message}</p>
      ) : orders.data.length === 0 ? (
        <Card className="py-8 text-center text-sm text-ink/60">No orders found.</Card>
      ) : (
        <div className="flex flex-col gap-3">
          {orders.data.map((o) => {
            const actions = nextActions(o.fulfillment, o.status);
            const canCancel = o.status !== "DELIVERED" && o.status !== "CANCELLED";
            const expanded = expandedId === o.id;

            return (
              <Card key={o.id} className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold">{o.orderNumber}</span>
                      <Badge variant="gray">{o.channel === "WALK_IN" ? "Physical Shop" : "Telegram"}</Badge>
                      <Badge variant="gray">{o.fulfillment}</Badge>
                    </div>
                    <p className="text-xs text-ink/65">
                      {o.customer?.name ?? "Walk-in Customer"} • {formatAddisTime(o.createdAt)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={o.status === "DELIVERED" ? "default" : o.status === "CANCELLED" ? "red" : "amber"}>
                      {o.status.replaceAll("_", " ")}
                    </Badge>
                    <Badge variant={o.paymentStatus === "PAID" ? "default" : "amber"}>
                      {o.paymentStatus.replaceAll("_", " ")}
                    </Badge>
                    <span className="ml-1 font-bold text-leaf">{formatEtb(o.total)}</span>
                  </div>
                </div>

                <div className="text-xs text-ink/80">
                  {o.items.map((i) => `${i.productName} (${i.unitLabel}) × ${formatQty(i.quantity)}`).join(", ")}
                </div>

                {o.addressSnapshot && (
                  <p className="text-xs text-ink/70">
                    Delivery: {o.addressSnapshot.buildingName}
                    {o.addressSnapshot.blockName ? ` (${o.addressSnapshot.blockName})` : ""}, Fl {o.addressSnapshot.floor}, Apt{" "}
                    {o.addressSnapshot.apartment} • Tel: {o.addressSnapshot.phone}
                    {o.scheduledSlot ? ` • Slot: ${o.scheduledSlot}` : ""}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {actions.map((a) => (
                    <Button
                      key={a.next}
                      type="button"
                      className="h-9 px-3 text-xs"
                      disabled={changeStatus.isPending}
                      onClick={() => changeStatus.mutate({ id: o.id, status: a.next })}
                    >
                      {a.label}
                    </Button>
                  ))}
                  {canCancel && (
                    <Button
                      type="button"
                      variant="outline"
                      className="h-9 border-red-300 px-3 text-xs text-red-700"
                      disabled={changeStatus.isPending}
                      onClick={() => changeStatus.mutate({ id: o.id, status: "CANCELLED" })}
                    >
                      Cancel
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    className="h-9 px-3 text-xs"
                    onClick={() => setExpandedId(expanded ? null : o.id)}
                  >
                    {expanded ? "Hide History" : "History"}
                  </Button>
                </div>

                {expanded && (
                  <div className="rounded-lg bg-cream p-2.5 text-xs">
                    {o.history.map((h) => (
                      <p key={h.id}>
                        {formatAddisTime(h.changedAt)} — {h.previousStatus ?? "NEW"} → {h.newStatus} (by {h.changedBy})
                        {h.note ? `: ${h.note}` : ""}
                      </p>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
