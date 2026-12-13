"use client";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { adminApi } from "@/lib/adminClient";
import { formatEtb, formatQty } from "@/lib/format";
import type { ContractSummary } from "@/types/contracts";

type DashboardData = {
  date: string;
  todaySales: string;
  todayOrderCount: number;
  pendingOrdersCount: number;
  completedOrdersTodayCount: number;
  deliveryOrdersTodayCount: number;
  pickupOrdersTodayCount: number;
  lowStockCount: number;
  expiringBatchesCount: number;
  outstandingPaymentsCount: number;
  outstandingPaymentsAmount: string;
  pendingVerificationPaymentsCount: number;
};

type AlertsData = {
  lowStock: Array<{ id: string; name: string; unitSymbol: string; stockQuantity: string; lowStockThreshold: string }>;
  expiring: Array<{
    batchId: string;
    productName: string;
    unitSymbol: string;
    batchNumber: string;
    remainingQuantity: string;
    expiryDate: string;
    isExpired: boolean;
  }>;
  expiryWarningDays: number;
};

export function OverviewPanel({ canViewContracts = false }: { canViewContracts?: boolean }) {
  const dash = useQuery({
    queryKey: ["admin-dashboard"],
    queryFn: () => adminApi<DashboardData>("/reports/dashboard"),
  });
  const alerts = useQuery({
    queryKey: ["admin-alerts"],
    queryFn: () => adminApi<AlertsData>("/inventory/alerts"),
  });
  const contracts = useQuery({
    queryKey: ["admin-contract-summary"],
    queryFn: () => adminApi<ContractSummary>("/contracts/summary"),
    enabled: canViewContracts,
  });

  if (dash.isPending) return <p className="text-sm text-ink/70">Loading overview...</p>;
  if (dash.isError) return <p role="alert" className="text-sm text-red-700">{dash.error.message}</p>;
  const d = dash.data;

  const stats = [
    { label: "Today's Sales", value: formatEtb(d.todaySales) },
    { label: "Orders Today", value: String(d.todayOrderCount) },
    { label: "Pending Orders", value: String(d.pendingOrdersCount) },
    { label: "Completed Today", value: String(d.completedOrdersTodayCount) },
    { label: "Delivery / Pickup", value: `${d.deliveryOrdersTodayCount} / ${d.pickupOrdersTodayCount}` },
    { label: "Outstanding Payments", value: `${d.outstandingPaymentsCount} (${formatEtb(d.outstandingPaymentsAmount)})` },
    { label: "Awaiting Verification", value: String(d.pendingVerificationPaymentsCount) },
    { label: "Low Stock / Expiring", value: `${d.lowStockCount} / ${d.expiringBatchesCount}` },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label} className="p-3.5">
            <p className="text-xs text-ink/65">{s.label}</p>
            <p className="mt-1 text-lg font-bold text-ink">{s.value}</p>
          </Card>
        ))}
      </div>

      {canViewContracts && contracts.data && (
        <Card className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Milk Contracts</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {[
              { label: "Active Contracts", value: String(contracts.data.totalActive) },
              { label: "Deliveries Today", value: `${contracts.data.todayDelivered}/${contracts.data.todayDeliveries}` },
              { label: "Pending Today", value: String(contracts.data.todayPending) },
              { label: "Awaiting Settlement", value: String(contracts.data.settlementsPending) },
              { label: "Expiring Soon", value: String(contracts.data.expiringSoon) },
              { label: "Contracted Milk", value: `${formatQty(contracts.data.totalContractedQuantity)} L` },
            ].map((item) => (
              <div key={item.label}>
                <p className="text-xs text-ink/65">{item.label}</p>
                <p className="mt-0.5 text-base font-bold text-ink">{item.value}</p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {alerts.data && (alerts.data.lowStock.length > 0 || alerts.data.expiring.length > 0) && (
        <div className="grid gap-3 md:grid-cols-2">
          {alerts.data.lowStock.length > 0 && (
            <Card className="flex flex-col gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold">
                <AlertTriangle className="size-4 text-amber-600" aria-hidden />
                Low Stock Products
              </h2>
              {alerts.data.lowStock.map((p) => (
                <div key={p.id} className="flex items-center justify-between text-xs">
                  <span>{p.name}</span>
                  <Badge variant="amber">
                    {formatQty(p.stockQuantity)} {p.unitSymbol} (min {formatQty(p.lowStockThreshold)})
                  </Badge>
                </div>
              ))}
            </Card>
          )}

          {alerts.data.expiring.length > 0 && (
            <Card className="flex flex-col gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold">
                <AlertTriangle className="size-4 text-red-700" aria-hidden />
                Expiring Within {alerts.data.expiryWarningDays} Days
              </h2>
              {alerts.data.expiring.map((b) => (
                <div key={b.batchId} className="flex items-center justify-between text-xs">
                  <span>
                    {b.productName} ({b.batchNumber})
                  </span>
                  <Badge variant={b.isExpired ? "red" : "amber"}>
                    {formatQty(b.remainingQuantity)} {b.unitSymbol} • {b.expiryDate}
                  </Badge>
                </div>
              ))}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
