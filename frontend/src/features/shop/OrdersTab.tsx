"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Swal from "sweetalert2";
import { RotateCcw, XCircle } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { dictionaries, orderStatusLabel, paymentStatusLabel, type Language } from "@/i18n";
import { api } from "@/lib/api";
import { formatAddisTime, formatEtb, formatQty } from "@/lib/format";
import { pickHeroImage } from "@/lib/gallery";
import type { CartEntry, Order } from "@/types/shop";

function statusVariant(status: string): "default" | "amber" | "red" | "gray" {
  if (status === "DELIVERED") return "default";
  if (status === "CANCELLED") return "red";
  if (status === "PENDING") return "amber";
  return "gray";
}

export function OrdersTab({
  language,
  token,
  onReorder,
}: {
  language: Language;
  token: string;
  onReorder: (items: CartEntry[]) => void;
}) {
  const t = dictionaries[language];
  const qc = useQueryClient();
  const [refInputs, setRefInputs] = useState<Record<string, string>>({});

  const orders = useQuery({
    queryKey: ["my-orders", token],
    queryFn: () => api<Order[]>("/orders", { token }),
    refetchInterval: 30_000,
  });

  const cancelOrder = useMutation({
    mutationFn: (id: string) => api(`/orders/${id}/cancel`, { method: "POST", token, body: {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["my-orders"] }),
  });

  const saveRef = useMutation({
    mutationFn: ({ id, reference }: { id: string; reference: string }) =>
      api(`/orders/${id}/payment-reference`, { method: "POST", token, body: { reference } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["my-orders"] }),
  });

  if (orders.isPending) return <p role="status" className="text-sm text-ink/70">Loading orders...</p>;
  if (orders.isError) return <p role="alert" className="text-sm text-red-700">{orders.error.message}</p>;
  if (!orders.data || orders.data.length === 0) {
    return (
      <Card className="relative overflow-hidden border-0 p-0 text-white shadow-lg">
        <img src={pickHeroImage("no-orders")} alt="" aria-hidden className="h-52 w-full object-cover" />
        <div className="absolute inset-0 bg-linear-to-t from-black/80 via-black/40 to-transparent" />
        <p className="absolute inset-x-4 bottom-4 text-sm font-medium">{t.noOrders}</p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {orders.data.map((o) => {
        const refVal = refInputs[o.id] ?? o.payments[0]?.reference ?? "";
        const canSubmitRef =
          o.status !== "CANCELLED" &&
          o.paymentMethod.requiresVerification &&
          o.paymentStatus !== "PAID";

        return (
          <Card key={o.id} className="flex flex-col gap-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-bold">{o.orderNumber}</p>
                <p className="text-xs text-ink/60">{formatAddisTime(o.createdAt)}</p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <Badge variant={statusVariant(o.status)}>{orderStatusLabel(o.status, t)}</Badge>
                <Badge variant={o.paymentStatus === "PAID" ? "default" : "amber"}>
                  {paymentStatusLabel(o.paymentStatus, t)}
                </Badge>
              </div>
            </div>

            <div className="flex flex-col gap-1 border-y border-black/8 py-2 text-xs">
              {o.items.map((item) => (
                <div key={item.id} className="flex justify-between">
                  <span>
                    {item.productName} ({item.unitLabel}) × {formatQty(item.quantity)}
                  </span>
                  <span className="font-medium">{formatEtb(item.lineTotal)}</span>
                </div>
              ))}
              {Number(o.deliveryFee) > 0 && (
                <div className="flex justify-between text-ink/70">
                  <span>{t.deliveryFee}</span>
                  <span>{formatEtb(o.deliveryFee)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 text-sm font-bold">
                <span>{t.total}</span>
                <span className="text-leaf">{formatEtb(o.total)}</span>
              </div>
            </div>

            <div className="text-xs text-ink/70">
              {o.fulfillment === "PICKUP" ? (
                <span>{t.pickup}</span>
              ) : (
                <span>
                  {o.addressSnapshot?.buildingName}
                  {o.addressSnapshot?.blockName ? ` (${o.addressSnapshot.blockName})` : ""}, Fl{" "}
                  {o.addressSnapshot?.floor}, Apt {o.addressSnapshot?.apartment}
                </span>
              )}
              {o.scheduledSlot ? ` • ${o.scheduledSlot}` : ""}
            </div>

            {canSubmitRef && (
              <div className="flex gap-2">
                <Input
                  value={refVal}
                  onChange={(e) => setRefInputs((prev) => ({ ...prev, [o.id]: e.target.value }))}
                  placeholder={t.transactionRef}
                  className="h-9 text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 shrink-0 px-3 text-xs"
                  disabled={saveRef.isPending || refVal.trim().length < 2}
                  onClick={() => saveRef.mutate({ id: o.id, reference: refVal.trim() })}
                >
                  {t.submitReference}
                </Button>
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                className="h-9 flex-1 text-xs"
                onClick={() =>
                  onReorder(o.items.map((i) => ({ productId: i.productId, quantity: Number(i.quantity) })))
                }
              >
                <RotateCcw className="size-3.5" aria-hidden />
                {t.reorder}
              </Button>
              {o.status === "PENDING" && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 border-red-300 text-xs text-red-700"
                  disabled={cancelOrder.isPending}
                  onClick={async () => {
                    const r = await Swal.fire({ text: t.confirmCancelOrder, icon: "warning", showCancelButton: true, confirmButtonText: t.cancelOrder, cancelButtonText: t.cancel, confirmButtonColor: "#b42318" });
                    if (r.isConfirmed) cancelOrder.mutate(o.id);
                  }}
                >
                  <XCircle className="size-3.5" aria-hidden />
                  {cancelOrder.isPending ? t.cancelling : t.cancelOrder}
                </Button>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
