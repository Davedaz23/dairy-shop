"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { adminApi } from "@/lib/adminClient";
import { api } from "@/lib/api";
import { formatEtb, formatQty } from "@/lib/format";
import type { Order, PaymentMethod, Product } from "@/types/shop";

export function WalkInPanel() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<Array<{ product: Product; quantity: number }>>([]);
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [paidAmount, setPaidAmount] = useState("");
  const [paymentRef, setPaymentRef] = useState("");
  const [note, setNote] = useState("");
  const [lastSale, setLastSale] = useState<Order | null>(null);

  const products = useQuery({
    queryKey: ["admin-products"],
    queryFn: () => adminApi<Product[]>("/products?all=1"),
  });

  const methods = useQuery({
    queryKey: ["payment-methods"],
    queryFn: () => api<PaymentMethod[]>("/payments/methods"),
  });

  useEffect(() => {
    if (methods.data && methods.data.length > 0 && !paymentMethodId) {
      setPaymentMethodId(methods.data[0]!.id);
    }
  }, [methods.data, paymentMethodId]);

  const subtotal = cart.reduce((sum, line) => sum + Number(line.product.price) * line.quantity, 0);

  const addProduct = (product: Product) => {
    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      const minQty = Number(product.minOrderQuantity);
      const step = minQty > 0 && minQty < 1 ? minQty : 1;
      if (existing) {
        return prev.map((l) => (l.product.id === product.id ? { ...l, quantity: Math.round((l.quantity + step) * 1000) / 1000 } : l));
      }
      return [...prev, { product, quantity: minQty || 1 }];
    });
  };

  const completeSale = useMutation({
    mutationFn: () =>
      adminApi<Order>("/orders/walk-in", {
        method: "POST",
        body: {
          items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
          paymentMethodId,
          ...(paidAmount.trim() !== "" ? { paidAmount: Number(paidAmount) } : {}),
          paymentReference: paymentRef.trim() || null,
          note: note.trim() || null,
        },
      }),
    onSuccess: (order) => {
      setLastSale(order);
      setCart([]);
      setPaidAmount("");
      setPaymentRef("");
      setNote("");
      void qc.invalidateQueries({ queryKey: ["admin-products"] });
      void qc.invalidateQueries({ queryKey: ["admin-orders"] });
      void qc.invalidateQueries({ queryKey: ["admin-dashboard"] });
      void qc.invalidateQueries({ queryKey: ["admin-inventory"] });
    },
  });

  const activeProducts = (products.data ?? []).filter(
    (p) =>
      p.isActive &&
      Number(p.stockQuantity) > 0 &&
      (!search.trim() || p.name.toLowerCase().includes(search.trim().toLowerCase())),
  );

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold">Select Products (Physical Shop)</h2>
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search product..." />
        <div className="grid max-h-96 grid-cols-2 gap-2 overflow-y-auto">
          {activeProducts.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => addProduct(p)}
              className="flex flex-col items-start rounded-lg border border-black/12 bg-cream p-2.5 text-left hover:border-leaf"
            >
              <span className="text-sm font-semibold">{p.name}</span>
              <span className="text-xs text-ink/65">
                {formatQty(p.unitSize)} {p.unit.symbol} • Stock: {formatQty(p.stockQuantity)}
              </span>
              <span className="mt-1 text-xs font-bold text-leaf">{formatEtb(p.price)}</span>
            </button>
          ))}
        </div>
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold">Walk-In Sale Receipt</h2>
        {lastSale && (
          <p className="rounded-lg bg-leaf/10 p-2.5 text-xs font-medium text-leaf">
            Recorded sale {lastSale.orderNumber} — {formatEtb(lastSale.total)} ({lastSale.paymentStatus})
          </p>
        )}

        {cart.length === 0 ? (
          <p className="text-xs text-ink/60">Tap products on the left to add them to this walk-in sale.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {cart.map((line) => (
              <div key={line.product.id} className="flex items-center justify-between gap-2 border-b border-black/8 pb-2 text-xs">
                <div className="flex-1">
                  <p className="font-semibold">{line.product.name}</p>
                  <p className="text-ink/65">{formatEtb(line.product.price)}</p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className="rounded border px-1.5 py-0.5"
                    onClick={() =>
                      setCart((prev) => {
                        const minQty = Number(line.product.minOrderQuantity);
                        const step = minQty > 0 && minQty < 1 ? minQty : 1;
                        const next = Math.round((line.quantity - step) * 1000) / 1000;
                        return next < minQty
                          ? prev.filter((l) => l.product.id !== line.product.id)
                          : prev.map((l) => (l.product.id === line.product.id ? { ...l, quantity: next } : l));
                      })
                    }
                  >
                    <Minus className="size-3" />
                  </button>
                  <span className="w-10 text-center font-semibold">{formatQty(line.quantity)}</span>
                  <button
                    type="button"
                    className="rounded border px-1.5 py-0.5"
                    onClick={() =>
                      setCart((prev) => {
                        const minQty = Number(line.product.minOrderQuantity);
                        const step = minQty > 0 && minQty < 1 ? minQty : 1;
                        return prev.map((l) => (l.product.id === line.product.id ? { ...l, quantity: Math.round((l.quantity + step) * 1000) / 1000 } : l));
                      })
                    }
                  >
                    <Plus className="size-3" />
                  </button>
                </div>
                <span className="w-20 text-right font-semibold">{formatEtb(Number(line.product.price) * line.quantity)}</span>
                <button
                  type="button"
                  onClick={() => setCart((prev) => prev.filter((l) => l.product.id !== line.product.id))}
                  className="text-red-700"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex justify-between text-base font-bold">
          <span>Total</span>
          <span className="text-leaf">{formatEtb(subtotal)}</span>
        </div>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Payment Method
          <Select value={paymentMethodId} onChange={(e) => setPaymentMethodId(e.target.value)}>
            {(methods.data ?? []).map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </Select>
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Paid Amount (blank = full)
            <Input
              type="number"
              step="0.01"
              value={paidAmount}
              onChange={(e) => setPaidAmount(e.target.value)}
              placeholder={subtotal.toFixed(2)}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Reference (optional)
            <Input value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Note (optional)
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        {completeSale.isError && <p role="alert" className="text-xs text-red-700">{completeSale.error.message}</p>}

        <Button
          type="button"
          disabled={cart.length === 0 || !paymentMethodId || completeSale.isPending}
          onClick={() => completeSale.mutate()}
        >
          {completeSale.isPending ? "Recording sale..." : "Complete Physical Shop Sale"}
        </Button>
      </Card>
    </div>
  );
}
