"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { adminApi } from "@/lib/adminClient";
import { formatEtb, formatQty, todayAddisDate } from "@/lib/format";

type SalesReport = {
  from: string;
  to: string;
  orderCount: number;
  totalRevenue: string;
  totalDeliveryFees: string;
  expensesTotal: string;
  netAfterExpenses: string;
  byChannel: {
    TELEGRAM: { count: number; revenue: string };
    WALK_IN: { count: number; revenue: string };
  };
  byPaymentMethod: Array<{ name: string; count: number; revenue: string }>;
  byProduct: Array<{ productId: string; productName: string; quantity: string; revenue: string }>;
  byCategory: Array<{ categoryName: string; quantity: string; revenue: string }>;
};

type DeliveryReport = {
  summary: { total: number; completed: number; pending: number; failed: number; cancelled: number };
  byBuilding: Array<{ buildingId: string; buildingName: string; total: number; completed: number; pending: number; failed: number; cancelled: number }>;
};

type ExpenseRow = {
  id: string;
  category: string;
  amount: string;
  description: string | null;
  spentOn: string;
};

export function ReportsExpensesPanel({ canViewReports, canManageExpenses }: { canViewReports: boolean; canManageExpenses: boolean }) {
  const qc = useQueryClient();
  const [period, setPeriod] = useState<"daily" | "weekly" | "monthly" | "custom">("daily");
  const [from, setFrom] = useState(() => todayAddisDate());
  const [to, setTo] = useState(() => todayAddisDate());

  const [expCat, setExpCat] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expDate, setExpDate] = useState(() => todayAddisDate());
  const [expDesc, setExpDesc] = useState("");

  const salesQs = period === "custom" ? `?period=custom&from=${from}&to=${to}` : `?period=${period}`;

  const sales = useQuery({
    queryKey: ["report-sales", period, from, to],
    enabled: canViewReports,
    queryFn: () => adminApi<SalesReport>(`/reports/sales${salesQs}`),
  });

  const deliveries = useQuery({
    queryKey: ["report-deliveries", from, to],
    enabled: canViewReports,
    queryFn: () => adminApi<DeliveryReport>(`/reports/deliveries?from=${from}&to=${to}`),
  });

  const expenses = useQuery({
    queryKey: ["admin-expenses"],
    queryFn: () => adminApi<ExpenseRow[]>("/expenses"),
  });

  const addExpense = useMutation({
    mutationFn: () =>
      adminApi("/expenses", {
        method: "POST",
        body: {
          category: expCat.trim(),
          amount: Number(expAmount),
          spentOn: expDate,
          description: expDesc.trim() || null,
        },
      }),
    onSuccess: () => {
      setExpCat("");
      setExpAmount("");
      setExpDesc("");
      void qc.invalidateQueries({ queryKey: ["admin-expenses"] });
      void qc.invalidateQueries({ queryKey: ["report-sales"] });
    },
  });

  const deleteExpense = useMutation({
    mutationFn: (id: string) => adminApi(`/expenses/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin-expenses"] });
      void qc.invalidateQueries({ queryKey: ["report-sales"] });
    },
  });

  return (
    <div className="flex flex-col gap-5">
      {canViewReports && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Select className="w-40" value={period} onChange={(e) => setPeriod(e.target.value as typeof period)}>
              <option value="daily">Daily (Today)</option>
              <option value="weekly">Last 7 Days</option>
              <option value="monthly">This Month</option>
              <option value="custom">Custom Range</option>
            </Select>
            {period === "custom" && (
              <>
                <Input type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
                <Input type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
              </>
            )}
          </div>

          {sales.data && (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Card className="p-3.5">
                  <p className="text-xs text-ink/65">Completed Sales ({sales.data.orderCount})</p>
                  <p className="mt-1 text-lg font-bold text-leaf">{formatEtb(sales.data.totalRevenue)}</p>
                </Card>
                <Card className="p-3.5">
                  <p className="text-xs text-ink/65">Telegram vs Physical Shop</p>
                  <p className="mt-1 text-xs font-semibold">
                    TG: {formatEtb(sales.data.byChannel.TELEGRAM.revenue)} ({sales.data.byChannel.TELEGRAM.count})
                  </p>
                  <p className="text-xs font-semibold">
                    Shop: {formatEtb(sales.data.byChannel.WALK_IN.revenue)} ({sales.data.byChannel.WALK_IN.count})
                  </p>
                </Card>
                <Card className="p-3.5">
                  <p className="text-xs text-ink/65">Expenses ({sales.data.from}..{sales.data.to})</p>
                  <p className="mt-1 text-lg font-bold text-red-700">{formatEtb(sales.data.expensesTotal)}</p>
                </Card>
                <Card className="p-3.5">
                  <p className="text-xs text-ink/65">Net After Expenses</p>
                  <p className="mt-1 text-lg font-bold">{formatEtb(sales.data.netAfterExpenses)}</p>
                </Card>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                <Card className="flex flex-col gap-1.5 text-xs">
                  <h3 className="text-sm font-semibold">By Payment Method</h3>
                  {sales.data.byPaymentMethod.map((m) => (
                    <div key={m.name} className="flex justify-between">
                      <span>{m.name} ({m.count})</span>
                      <span className="font-semibold">{formatEtb(m.revenue)}</span>
                    </div>
                  ))}
                </Card>

                <Card className="flex flex-col gap-1.5 text-xs">
                  <h3 className="text-sm font-semibold">By Category</h3>
                  {sales.data.byCategory.map((c) => (
                    <div key={c.categoryName} className="flex justify-between">
                      <span>{c.categoryName} ({formatQty(c.quantity)})</span>
                      <span className="font-semibold">{formatEtb(c.revenue)}</span>
                    </div>
                  ))}
                </Card>

                <Card className="flex flex-col gap-1.5 text-xs">
                  <h3 className="text-sm font-semibold">By Product</h3>
                  {sales.data.byProduct.map((p) => (
                    <div key={p.productId} className="flex justify-between">
                      <span>{p.productName} ({formatQty(p.quantity)})</span>
                      <span className="font-semibold">{formatEtb(p.revenue)}</span>
                    </div>
                  ))}
                </Card>
              </div>
            </>
          )}

          {deliveries.data && (
            <Card className="flex flex-col gap-2 text-xs">
              <h3 className="text-sm font-semibold">
                Delivery Summary (Completed: {deliveries.data.summary.completed}, Pending: {deliveries.data.summary.pending}, Failed:{" "}
                {deliveries.data.summary.failed}, Cancelled: {deliveries.data.summary.cancelled})
              </h3>
              {deliveries.data.byBuilding.map((b) => (
                <div key={b.buildingId} className="flex justify-between border-t border-black/8 pt-1.5">
                  <span className="font-medium">{b.buildingName}</span>
                  <span>
                    Total {b.total} • Delivered {b.completed} • Pending {b.pending}
                  </span>
                </div>
              ))}
            </Card>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {canManageExpenses && (
          <Card className="flex flex-col gap-2.5">
            <h2 className="text-sm font-semibold">Record Expense</h2>
            <Input value={expCat} onChange={(e) => setExpCat(e.target.value)} placeholder="Category (e.g. Milk supply, Transport)" />
            <Input type="number" step="0.01" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} placeholder="Amount (ETB)" />
            <Input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} />
            <Input value={expDesc} onChange={(e) => setExpDesc(e.target.value)} placeholder="Description (optional)" />
            <Button type="button" disabled={!expCat.trim() || !expAmount || addExpense.isPending} onClick={() => addExpense.mutate()}>
              Save Expense
            </Button>
          </Card>
        )}

        <Card className="flex flex-col gap-2 lg:col-span-2">
          <h2 className="text-sm font-semibold">Recent Expenses</h2>
          {(expenses.data ?? []).map((e) => (
            <div key={e.id} className="flex items-center justify-between border-b border-black/8 py-1.5 text-xs last:border-none">
              <div>
                <p className="font-semibold">{e.category}</p>
                <p className="text-ink/65">
                  {e.spentOn}
                  {e.description ? ` — ${e.description}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-bold">{formatEtb(e.amount)}</span>
                {canManageExpenses && (
                  <button type="button" onClick={() => deleteExpense.mutate(e.id)} className="text-red-700">
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
