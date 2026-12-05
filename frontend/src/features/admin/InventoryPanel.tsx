"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { adminApi } from "@/lib/adminClient";
import { formatAddisTime, formatQty, todayAddisDate } from "@/lib/format";

type InventoryItem = {
  id: string;
  name: string;
  category: { name: string };
  unit: { symbol: string };
  unitSize: string;
  stockQuantity: string;
  lowStockThreshold: string;
  isLowStock: boolean;
  tracksBatches: boolean;
  batches: Array<{ id: string; batchNumber: string; remainingQuantity: string; expiryDate: string }>;
};

type Movement = {
  id: string;
  productName: string;
  unitSymbol: string;
  batchNumber: string | null;
  type: string;
  quantity: string;
  note: string | null;
  createdAt: string;
};

export function InventoryPanel() {
  const qc = useQueryClient();
  const [productId, setProductId] = useState("");
  const [mode, setMode] = useState<"RESTOCK" | "EXPIRED" | "DAMAGED" | "ADJUST_IN" | "ADJUST_OUT">("RESTOCK");
  const [quantity, setQuantity] = useState("");
  const [batchNumber, setBatchNumber] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(() => todayAddisDate());
  const [expiryDate, setExpiryDate] = useState("");
  const [batchId, setBatchId] = useState("");
  const [note, setNote] = useState("");

  const inventory = useQuery({
    queryKey: ["admin-inventory"],
    queryFn: () => adminApi<InventoryItem[]>("/inventory"),
  });
  const movements = useQuery({
    queryKey: ["admin-inventory-movements"],
    queryFn: () => adminApi<Movement[]>("/inventory/movements"),
  });

  const selectedProduct = (inventory.data ?? []).find((p) => p.id === (productId || inventory.data?.[0]?.id));

  const submit = useMutation({
    mutationFn: () => {
      const targetId = selectedProduct?.id;
      if (!targetId) throw new Error("Select a product");
      if (mode === "RESTOCK") {
        return adminApi("/inventory/restock", {
          method: "POST",
          body: {
            productId: targetId,
            quantity: Number(quantity),
            ...(batchNumber.trim() ? { batchNumber: batchNumber.trim() } : {}),
            ...(purchaseDate ? { purchaseDate } : {}),
            ...(expiryDate ? { expiryDate } : {}),
            note: note.trim() || undefined,
          },
        });
      }
      const direction = mode === "ADJUST_IN" ? "IN" : "OUT";
      const type = mode === "ADJUST_IN" || mode === "ADJUST_OUT" ? "ADJUSTMENT" : mode;
      return adminApi("/inventory/adjust", {
        method: "POST",
        body: {
          productId: targetId,
          direction,
          type,
          quantity: Number(quantity),
          ...(direction === "OUT" && batchId ? { batchId } : {}),
          ...(direction === "IN" && batchNumber.trim() ? { batchNumber: batchNumber.trim() } : {}),
          ...(direction === "IN" && expiryDate ? { expiryDate } : {}),
          note: note.trim() || undefined,
        },
      });
    },
    onSuccess: () => {
      setQuantity("");
      setBatchNumber("");
      setExpiryDate("");
      setBatchId("");
      setNote("");
      void qc.invalidateQueries({ queryKey: ["admin-inventory"] });
      void qc.invalidateQueries({ queryKey: ["admin-inventory-movements"] });
      void qc.invalidateQueries({ queryKey: ["admin-products"] });
      void qc.invalidateQueries({ queryKey: ["admin-dashboard"] });
      void qc.invalidateQueries({ queryKey: ["admin-alerts"] });
    },
  });

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="flex flex-col gap-2.5">
        <h2 className="text-sm font-semibold">Stock Restock / Adjustment</h2>
        <Select value={selectedProduct?.id ?? ""} onChange={(e) => { setProductId(e.target.value); setBatchId(""); }}>
          {(inventory.data ?? []).map((p) => (
            <option key={p.id} value={p.id}>{p.name} ({formatQty(p.stockQuantity)} {p.unit.symbol})</option>
          ))}
        </Select>
        <Select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
          <option value="RESTOCK">Purchase / Restock (+)</option>
          <option value="ADJUST_IN">Manual Adjustment (+)</option>
          <option value="ADJUST_OUT">Manual Adjustment (-)</option>
          <option value="EXPIRED">Mark Expired (-)</option>
          <option value="DAMAGED">Mark Damaged (-)</option>
        </Select>
        <Input type="number" step="0.001" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="Quantity" />

        {(mode === "RESTOCK" || mode === "ADJUST_IN") && (
          <>
            <Input value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} placeholder={selectedProduct?.tracksBatches ? "Batch number (required)" : "Batch number (optional)"} />
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-0.5 text-xs">
                Purchase Date
                <Input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
              </label>
              <label className="flex flex-col gap-0.5 text-xs">
                Expiry Date
                <Input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
              </label>
            </div>
          </>
        )}

        {(mode === "EXPIRED" || mode === "DAMAGED" || mode === "ADJUST_OUT") && (selectedProduct?.batches.length ?? 0) > 0 && (
          <Select value={batchId} onChange={(e) => setBatchId(e.target.value)}>
            <option value="">Select batch (optional)</option>
            {selectedProduct!.batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.batchNumber} (rem {formatQty(b.remainingQuantity)}, exp {b.expiryDate})
              </option>
            ))}
          </Select>
        )}

        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" />
        {submit.isError && <p role="alert" className="text-xs text-red-700">{submit.error.message}</p>}
        <Button type="button" disabled={!quantity || Number(quantity) <= 0 || submit.isPending} onClick={() => submit.mutate()}>
          {submit.isPending ? "Saving..." : "Apply Stock Change"}
        </Button>
      </Card>

      <div className="flex flex-col gap-4 lg:col-span-2">
        <Card className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Current Stock & Batches</h2>
          {(inventory.data ?? []).map((p) => (
            <div key={p.id} className="border-b border-black/8 py-2 text-xs last:border-none">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  {p.name} ({p.category.name})
                </span>
                <Badge variant={p.isLowStock ? "amber" : "default"}>
                  {formatQty(p.stockQuantity)} {p.unit.symbol}
                </Badge>
              </div>
              {p.batches.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-ink/70">
                  {p.batches.map((b) => (
                    <span key={b.id} className="rounded bg-cream px-2 py-0.5">
                      {b.batchNumber}: {formatQty(b.remainingQuantity)} (exp {b.expiryDate})
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </Card>

        <Card className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Recent Stock Movements</h2>
          <div className="max-h-72 overflow-y-auto">
            {(movements.data ?? []).map((m) => (
              <div key={m.id} className="flex items-center justify-between border-b border-black/8 py-1.5 text-xs last:border-none">
                <div>
                  <span className="font-medium">{m.productName}</span> • {m.type.replaceAll("_", " ")}
                  {m.batchNumber ? ` [${m.batchNumber}]` : ""}
                  {m.note ? ` — ${m.note}` : ""}
                  <p className="text-[11px] text-ink/55">{formatAddisTime(m.createdAt)}</p>
                </div>
                <span className={`font-bold ${Number(m.quantity) < 0 ? "text-red-700" : "text-leaf"}`}>
                  {Number(m.quantity) > 0 ? `+${formatQty(m.quantity)}` : formatQty(m.quantity)} {m.unitSymbol}
                </span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
