"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Milk } from "lucide-react";
import Script from "next/script";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ApartmentsPanel } from "@/features/admin/ApartmentsPanel";
import { CatalogPanel } from "@/features/admin/CatalogPanel";
import { ContractsPanel } from "@/features/admin/ContractsPanel";
import { CustomersPanel } from "@/features/admin/CustomersPanel";
import { DeliveriesPanel } from "@/features/admin/DeliveriesPanel";
import { InventoryPanel } from "@/features/admin/InventoryPanel";
import { OrdersPanel } from "@/features/admin/OrdersPanel";
import { OverviewPanel } from "@/features/admin/OverviewPanel";
import { PaymentsPanel } from "@/features/admin/PaymentsPanel";
import { ReportsExpensesPanel } from "@/features/admin/ReportsExpensesPanel";
import { SettingsStaffPanel } from "@/features/admin/SettingsStaffPanel";
import { WalkInPanel } from "@/features/admin/WalkInPanel";
import {
  adminApi,
  refreshAdminToken,
  setAdminAccessToken,
  setTelegramInitData,
  type StaffProfile,
} from "@/lib/adminClient";
import { api } from "@/lib/api";

const schema = z.object({
  username: z.string().min(1, "Enter your username").max(64),
  password: z.string().min(1, "Enter your password").max(72),
});

async function loadStaff(): Promise<StaffProfile | null> {
  const token = await refreshAdminToken();
  if (!token) return null;
  return adminApi<StaffProfile>("/auth/admin/me");
}

type Section =
  | "overview"
  | "orders"
  | "walkin"
  | "deliveries"
  | "catalog"
  | "inventory"
  | "payments"
  | "apartments"
  | "customers"
  | "contracts"
  | "reports"
  | "settings";

export default function Admin() {
  const client = useQueryClient();
  const [section, setSection] = useState<Section | null>(null);
  const [tgReady, setTgReady] = useState(false);

  const staff = useQuery({
    queryKey: ["staff"],
    queryFn: loadStaff,
    enabled: tgReady,
    retry: false,
    staleTime: Infinity,
    refetchOnReconnect: false,
  });

  const onTelegram = () => {
    const app = window.Telegram?.WebApp ?? null;
    app?.ready();
    app?.expand();
    setTelegramInitData(app?.initData || null);
    setTgReady(true);
  };

  const telegramScript = (
    <Script
      src="https://telegram.org/js/telegram-web-app.js"
      onReady={onTelegram}
      onError={() => setTgReady(true)}
    />
  );

  useEffect(() => {
    // The script may already be loaded when navigating from the shop page.
    if (window.Telegram?.WebApp) onTelegram();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { username: "", password: "" },
  });

  const login = useMutation({
    mutationFn: (body: z.infer<typeof schema>) =>
      api<{ accessToken: string }>("/auth/admin/login", { method: "POST", body }),
    onSuccess: async (res) => {
      form.reset();
      setAdminAccessToken(res.accessToken);
      const profile = await adminApi<StaffProfile>("/auth/admin/me");
      client.setQueryData(["staff"], profile);
    },
  });

  const logout = useMutation({
    mutationFn: () => api("/auth/admin/logout", { method: "POST" }),
    onSuccess: () => {
      setAdminAccessToken(null);
      setSection(null);
      client.setQueryData(["staff"], null);
    },
  });

  const perms = staff.data?.permissions ?? [];
  const has = (...needed: string[]) => needed.some((p) => perms.includes(p));

  const navItems: Array<{ id: Section; label: string; show: boolean }> = [
    { id: "overview", label: "Overview", show: has("dashboard.view", "reports.view") },
    { id: "orders", label: "Orders", show: has("orders.manage") },
    { id: "walkin", label: "Walk-in POS", show: has("sales.walkin", "orders.manage") },
    { id: "deliveries", label: "Deliveries", show: has("deliveries.manage", "deliveries.own", "orders.manage") },
    { id: "payments", label: "Payments", show: has("payments.verify", "orders.manage") },
    { id: "catalog", label: "Products", show: has("products.manage") },
    { id: "inventory", label: "Inventory", show: has("inventory.manage") },
    { id: "apartments", label: "Apartments", show: has("apartments.manage") },
    { id: "customers", label: "Customers", show: has("customers.view") },
    { id: "contracts", label: "Contracts", show: has("contracts.view", "contracts.manage") },
    { id: "reports", label: "Reports & Expenses", show: has("reports.view", "expenses.manage") },
    { id: "settings", label: "Settings & Staff", show: has("settings.manage", "users.manage") },
  ];

  const visibleNav = navItems.filter((n) => n.show);
  const activeSection = section && visibleNav.some((n) => n.id === section) ? section : visibleNav[0]?.id ?? null;

  useEffect(() => {
    if (visibleNav.length > 0 && !section) {
      setSection(visibleNav[0]!.id);
    }
  }, [visibleNav, section]);

  const { errors } = form.formState;

  if (staff.isPending) {
    return (
      <>
        {telegramScript}
        <main className="mx-auto max-w-md p-6">
          <p role="status" className="text-sm">Loading. The server can take a minute to wake up.</p>
        </main>
      </>
    );
  }

  if (staff.isError) {
    return (
      <>
        {telegramScript}
        <main className="mx-auto flex max-w-md flex-col gap-3 p-6">
          <p role="alert" className="text-sm text-red-700">{staff.error.message}</p>
          <Button onClick={() => staff.refetch()}>Try again</Button>
        </main>
      </>
    );
  }

  if (!staff.data) {
    return (
      <>
        {telegramScript}
        <main className="mx-auto flex max-w-sm flex-col gap-4 p-6">
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <Milk className="text-leaf" aria-hidden />
            Dairy Shop Staff
          </h1>
          <Card>
            <form className="flex flex-col gap-3" onSubmit={form.handleSubmit((v) => login.mutate(v))}>
              <label className="flex flex-col gap-1 text-sm">
                Username
                <Input autoComplete="username" {...form.register("username")} />
              </label>
              {errors.username && <p role="alert" className="text-sm text-red-700">{errors.username.message}</p>}
              <label className="flex flex-col gap-1 text-sm">
                Password
                <Input type="password" autoComplete="current-password" {...form.register("password")} />
              </label>
              {errors.password && <p role="alert" className="text-sm text-red-700">{errors.password.message}</p>}
              {login.isError && <p role="alert" className="text-sm text-red-700">{login.error.message}</p>}
              <Button type="submit" disabled={login.isPending}>
                {login.isPending ? "Signing in…" : "Sign in"}
              </Button>
            </form>
          </Card>
        </main>
      </>
    );
  }

  return (
    <>
      {telegramScript}
      <main className="mx-auto flex max-w-6xl flex-col gap-4 p-4 md:p-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-black/10 pb-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold">
              <Milk className="text-leaf" aria-hidden />
              Dairy Shop Management
            </h1>
            <p className="text-xs text-ink/65">
              {staff.data.fullName} ({staff.data.role})
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a href="/shop/" className="inline-flex h-9 items-center rounded-xl border border-ink/15 px-3 text-xs font-semibold text-ink hover:bg-black/5">Shop</a>
            <Button variant="outline" className="h-9 px-3 text-xs" disabled={logout.isPending} onClick={() => logout.mutate()}>
              Sign out
            </Button>
          </div>
        </header>

        <nav className="flex gap-1.5 overflow-x-auto pb-1">
          {visibleNav.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`shrink-0 rounded-lg px-3 py-2 text-xs font-medium transition ${
                activeSection === item.id ? "bg-leaf text-white" : "border border-black/12 bg-white text-ink hover:bg-black/5"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <section>
          {activeSection === "overview" && <OverviewPanel canViewContracts={has("contracts.view", "contracts.manage")} />}
          {activeSection === "orders" && <OrdersPanel />}
          {activeSection === "walkin" && <WalkInPanel />}
          {activeSection === "deliveries" && <DeliveriesPanel canManage={has("deliveries.manage", "orders.manage")} />}
          {activeSection === "payments" && <PaymentsPanel canVerify={has("payments.verify")} />}
          {activeSection === "catalog" && <CatalogPanel />}
          {activeSection === "inventory" && <InventoryPanel />}
          {activeSection === "apartments" && <ApartmentsPanel />}
          {activeSection === "customers" && <CustomersPanel />}
          {activeSection === "contracts" && <ContractsPanel canManage={has("contracts.manage")} />}
          {activeSection === "reports" && (
            <ReportsExpensesPanel canViewReports={has("reports.view")} canManageExpenses={has("expenses.manage")} />
          )}
          {activeSection === "settings" && (
            <SettingsStaffPanel canManageSettings={has("settings.manage")} canManageUsers={has("users.manage")} />
          )}
        </section>
      </main>
    </>
  );
}
