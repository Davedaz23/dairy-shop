"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ClipboardCheck, Milk, Phone, SkipForward } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { adminApi } from "@/lib/adminClient";
import { formatEtb, formatQty, todayAddisDate } from "@/lib/format";
import { sweetConfirm } from "@/lib/sweetalert";
import type { ContractDailyItem, ContractDailyResponse } from "@/types/contracts";

export function ContractDeliveriesPanel({ canRecord }: { canRecord: boolean }) {
  const qc = useQueryClient();
  const [date, setDate] = useState(todayAddisDate());
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const today = todayAddisDate();
  const isFuture = date > today;

  const daily = useQuery({
    queryKey: ["admin-contract-daily", date],
    queryFn: () => adminApi<ContractDailyResponse>(`/contracts/daily?date=${date}`),
    refetchInterval: 30_000,
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["admin-contract-daily"] });
    void qc.invalidateQueries({ queryKey: ["admin-contracts"] });
    void qc.invalidateQueries({ queryKey: ["admin-contract"] });
    void qc.invalidateQueries({ queryKey: ["admin-contract-summary"] });
  };

  const record = useMutation({
    mutationFn: ({
      contractId,
      status,
      quantity,
      note,
    }: {
      contractId: string;
      status: "DELIVERED" | "SKIPPED";
      quantity?: number;
      note?: string;
    }) =>
      adminApi(`/contracts/${contractId}/deliveries`, {
        method: "POST",
        body: {
          deliveryDate: date,
          status,
          quantity: status === "DELIVERED" ? quantity : undefined,
          note: note || undefined,
        },
      }),
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: ({ contractId, deliveryId }: { contractId: string; deliveryId: string }) =>
      adminApi(`/contracts/${contractId}/deliveries/${deliveryId}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });

  const quantityFor = (item: ContractDailyItem) =>
    quantities[item.contractId] ?? item.delivery?.quantity ?? item.contractedQuantity;

  const submit = (item: ContractDailyItem, status: "DELIVERED" | "SKIPPED") => {
    if (date > todayAddisDate()) return;
    const quantity = Number(quantityFor(item));
    if (status === "DELIVERED" && (!Number.isFinite(quantity) || quantity <= 0)) return;
    record.mutate({
      contractId: item.contractId,
      status,
      quantity,
      note: notes[item.contractId]?.trim(),
    });
  };

  const summary = daily.data;

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold">
              <ClipboardCheck className="size-4 text-leaf" aria-hidden />
              Daily Milk Delivery Check
            </h2>
            <p className="text-xs text-ink/65">
              Check off today&apos;s deliveries. End-of-contract billing uses the milk actually received.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-xs font-medium">
              Date
              <Input
                className="h-9 w-40 text-xs"
                type="date"
                max={today}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3 text-xs"
              onClick={() => setDate(today)}
            >
              Today
            </Button>
          </div>
        </div>

        {isFuture && (
          <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
            Future deliveries cannot be recorded. Select today or an earlier date.
          </p>
        )}

        {summary && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {[
              { label: "Due Contracts", value: String(summary.dueCount) },
              { label: "Delivered", value: String(summary.deliveredCount) },
              { label: "Pending", value: String(summary.pendingCount) },
              { label: "Milk Delivered", value: `${formatQty(summary.deliveredQuantity)} L` },
              { label: "Value Today", value: formatEtb(summary.amountDue) },
            ].map((item) => (
              <div key={item.label} className="rounded-lg bg-cream px-3 py-2">
                <p className="text-xs text-ink/65">{item.label}</p>
                <p className="mt-0.5 text-base font-bold text-ink">{item.value}</p>
              </div>
            ))}
          </div>
        )}
      </Card>

      {record.isError && <p role="alert" className="text-sm text-red-700">{record.error.message}</p>}
      {remove.isError && <p role="alert" className="text-sm text-red-700">{remove.error.message}</p>}

      {daily.isPending ? (
        <p className="text-sm text-ink/70">Loading daily deliveries...</p>
      ) : daily.isError ? (
        <p role="alert" className="text-sm text-red-700">{daily.error.message}</p>
      ) : summary!.items.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 py-10 text-center">
          <Milk className="size-8 text-leaf/50" aria-hidden />
          <p className="text-sm font-medium">No milk contracts are due on this date.</p>
          <p className="text-xs text-ink/60">Active daily contracts will appear here automatically.</p>
        </Card>
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
          {summary!.items.map((item) => {
            const delivered = item.delivery?.status === "DELIVERED";
            const skipped = item.delivery?.status === "SKIPPED";
            return (
              <Card key={item.contractId} className={`flex flex-col gap-3 ${skipped ? "bg-black/[0.02]" : ""}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold">{item.contractNumber}</span>
                      <Badge variant={delivered ? "default" : skipped ? "gray" : "amber"}>
                        {delivered ? "Delivered" : skipped ? "Skipped" : "Pending"}
                      </Badge>
                      {!item.isDue && <Badge variant="gray">Extra record</Badge>}
                    </div>
                    <p className="text-xs text-ink/65">{item.customerName}</p>
                  </div>
                  <div className="text-right text-xs">
                    <p className="font-semibold text-leaf">{item.productName}</p>
                    <p className="text-ink/60">
                      {formatQty(item.contractedQuantity)} {item.unitLabel} • {formatEtb(item.unitPrice)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink/70">
                  <span>
                    {item.building}
                    {item.block ? ` (${item.block})` : ""}, Fl {item.floor}, Apt {item.apartment}
                  </span>
                  {item.customerPhone && (
                    <a
                      href={`tel:${item.customerPhone}`}
                      className="inline-flex items-center gap-1 font-medium text-leaf underline"
                    >
                      <Phone className="size-3" aria-hidden />
                      {item.customerPhone}
                    </a>
                  )}
                </div>

                <p className="text-xs text-ink/60">Delivery days: {item.deliveryDays ?? "Daily"}</p>

                {canRecord ? (
                  <div className="flex flex-col gap-2 border-t border-black/8 pt-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1.5 text-xs font-medium">
                        Quantity
                        <Input
                          type="number"
                          min="0"
                          step="0.001"
                          className="h-9 w-24 text-xs"
                          value={quantityFor(item)}
                          onChange={(e) =>
                            setQuantities((prev) => ({ ...prev, [item.contractId]: e.target.value }))
                          }
                        />
                        <span className="text-ink/60">{item.unitLabel}</span>
                      </label>
                      <Input
                        className="h-9 min-w-40 flex-1 text-xs"
                        placeholder="Note (optional)"
                        value={notes[item.contractId] ?? ""}
                        onChange={(e) => setNotes((prev) => ({ ...prev, [item.contractId]: e.target.value }))}
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        className="h-9 px-3 text-xs"
                        disabled={record.isPending || isFuture}
                        onClick={() => submit(item, "DELIVERED")}
                      >
                        <CheckCircle2 className="size-4" aria-hidden />
                        {delivered ? "Update Delivery" : "Mark Delivered"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-9 px-3 text-xs"
                        disabled={record.isPending || isFuture}
                        onClick={() => submit(item, "SKIPPED")}
                      >
                        <SkipForward className="size-4" aria-hidden />
                        Skip Day
                      </Button>
                      {item.delivery && (
                        <Button
                          type="button"
                          variant="outline"
                          className="h-9 border-red-300 px-3 text-xs text-red-700"
                          disabled={remove.isPending}
                          onClick={async () => {
                            const confirmed = await sweetConfirm({
                              title: "Remove delivery record?",
                              text: `This removes the record from ${item.contractNumber} and cannot be undone.`,
                              confirmButtonText: "Remove Record",
                              danger: true,
                            });
                            if (confirmed) {
                              remove.mutate({ contractId: item.contractId, deliveryId: item.delivery!.id });
                            }
                          }}
                        >
                          Remove Record
                        </Button>
                      )}
                    </div>
                    {delivered && (
                      <p className="text-xs text-leaf">
                        Recorded {formatQty(item.delivery!.quantity)} {item.unitLabel}
                        {item.delivery!.note ? ` • ${item.delivery!.note}` : ""}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="border-t border-black/8 pt-2 text-xs text-ink/60">
                    {delivered
                      ? `Delivered ${formatQty(item.delivery!.quantity)} ${item.unitLabel}`
                      : skipped
                        ? "Skipped on this day"
                        : "Delivery not recorded yet"}
                  </p>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
