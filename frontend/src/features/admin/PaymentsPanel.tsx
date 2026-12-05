"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { adminApi } from "@/lib/adminClient";
import { api } from "@/lib/api";
import { formatAddisTime, formatEtb } from "@/lib/format";
import type { Order, PaymentMethod } from "@/types/shop";

type PaymentRow = {
  id: string;
  orderId: string;
  orderNumber: string;
  orderTotal: string;
  orderPaymentStatus: string;
  channel: string;
  customerName: string;
  paymentMethod: { id: string; code: string; name: string };
  kind: "PAYMENT" | "REFUND";
  amount: string;
  reference: string | null;
  status: "PENDING_VERIFICATION" | "VERIFIED" | "REJECTED";
  verifiedAt: string | null;
  createdAt: string;
};

export function PaymentsPanel({ canVerify }: { canVerify: boolean }) {
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("");
  const [orderId, setOrderId] = useState("");
  const [methodId, setMethodId] = useState("");
  const [kind, setKind] = useState<"PAYMENT" | "REFUND">("PAYMENT");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");

  const payments = useQuery({
    queryKey: ["admin-payments", statusFilter],
    queryFn: () => adminApi<PaymentRow[]>(`/payments${statusFilter ? `?status=${statusFilter}` : ""}`),
  });

  const orders = useQuery({
    queryKey: ["admin-orders-for-pay"],
    queryFn: () => adminApi<Order[]>("/orders"),
  });

  const methods = useQuery({
    queryKey: ["payment-methods"],
    queryFn: () => api<PaymentMethod[]>("/payments/methods"),
  });

  const verify = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "VERIFIED" | "REJECTED" }) =>
      adminApi(`/payments/${id}/verify`, { method: "POST", body: { decision } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin-payments"] });
      void qc.invalidateQueries({ queryKey: ["admin-orders"] });
      void qc.invalidateQueries({ queryKey: ["admin-dashboard"] });
    },
  });

  const recordPayment = useMutation({
    mutationFn: () => {
      const targetOrder = orderId || orders.data?.[0]?.id;
      const targetMethod = methodId || methods.data?.[0]?.id;
      if (!targetOrder || !targetMethod) throw new Error("Select order and payment method");
      return adminApi("/payments", {
        method: "POST",
        body: {
          orderId: targetOrder,
          paymentMethodId: targetMethod,
          kind,
          amount: Number(amount),
          reference: reference.trim() || null,
        },
      });
    },
    onSuccess: () => {
      setAmount("");
      setReference("");
      void qc.invalidateQueries({ queryKey: ["admin-payments"] });
      void qc.invalidateQueries({ queryKey: ["admin-orders"] });
      void qc.invalidateQueries({ queryKey: ["admin-dashboard"] });
    },
  });

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="flex flex-col gap-2.5">
        <h2 className="text-sm font-semibold">Record Payment / Refund</h2>
        <Select value={orderId || orders.data?.[0]?.id || ""} onChange={(e) => setOrderId(e.target.value)}>
          {(orders.data ?? [])
            .filter((o) => o.status !== "CANCELLED")
            .map((o) => (
              <option key={o.id} value={o.id}>
                {o.orderNumber} — {formatEtb(o.total)} ({o.paymentStatus})
              </option>
            ))}
        </Select>
        <Select value={methodId || methods.data?.[0]?.id || ""} onChange={(e) => setMethodId(e.target.value)}>
          {(methods.data ?? []).map((m) => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </Select>
        {canVerify && (
          <Select value={kind} onChange={(e) => setKind(e.target.value as "PAYMENT" | "REFUND")}>
            <option value="PAYMENT">Payment</option>
            <option value="REFUND">Refund</option>
          </Select>
        )}
        <Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount (ETB)" />
        <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Transaction reference (optional)" />
        {recordPayment.isError && <p role="alert" className="text-xs text-red-700">{recordPayment.error.message}</p>}
        <Button type="button" disabled={!amount || Number(amount) <= 0 || recordPayment.isPending} onClick={() => recordPayment.mutate()}>
          Record {kind === "REFUND" ? "Refund" : "Payment"}
        </Button>
      </Card>

      <div className="flex flex-col gap-3 lg:col-span-2">
        <div className="flex gap-2">
          <Select className="w-56" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Payment Entries</option>
            <option value="PENDING_VERIFICATION">Pending Verification</option>
            <option value="VERIFIED">Verified</option>
            <option value="REJECTED">Rejected</option>
          </Select>
        </div>

        {verify.isError && <p role="alert" className="text-sm text-red-700">{verify.error.message}</p>}

        {(payments.data ?? []).map((p) => (
          <Card key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
            <div>
              <p className="text-sm font-semibold">
                {p.orderNumber} — {p.customerName} ({p.paymentMethod.name})
              </p>
              <p className="text-xs text-ink/70">
                {p.kind}: {formatEtb(p.amount)} • Order Total: {formatEtb(p.orderTotal)} • {formatAddisTime(p.createdAt)}
              </p>
              {p.reference && <p className="text-xs font-medium text-leaf">Ref: {p.reference}</p>}
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={p.status === "VERIFIED" ? "default" : p.status === "REJECTED" ? "red" : "amber"}>
                {p.status.replaceAll("_", " ")}
              </Badge>
              {canVerify && p.status === "PENDING_VERIFICATION" && (
                <>
                  <Button type="button" className="h-8 px-2.5 text-xs" disabled={verify.isPending} onClick={() => verify.mutate({ id: p.id, decision: "VERIFIED" })}>
                    Verify Paid
                  </Button>
                  <Button type="button" variant="outline" className="h-8 border-red-300 px-2.5 text-xs text-red-700" disabled={verify.isPending} onClick={() => verify.mutate({ id: p.id, decision: "REJECTED" })}>
                    Reject
                  </Button>
                </>
              )}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
