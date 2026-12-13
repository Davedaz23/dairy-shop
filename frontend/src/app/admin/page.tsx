"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Building2,
  ClipboardCheck,
  CreditCard,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Menu,
  Milk,
  Package,
  Settings,
  ShoppingBag,
  Store,
  Truck,
  Users,
  Warehouse,
  X,
  type LucideIcon,
} from "lucide-react";
import Script from "next/script";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ApartmentsPanel } from "@/features/admin/ApartmentsPanel";
import { CatalogPanel } from "@/features/admin/CatalogPanel";
import { ContractDeliveriesPanel } from "@/features/admin/ContractDeliveriesPanel";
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
  | "milk-deliveries"
  | "catalog"
  | "inventory"
  | "payments"
  | "apartments"
  | "customers"
  | "contracts"
  | "reports"
  | "settings";

type NavItem = { id: Section; label: string; description: string; icon: LucideIcon; show: boolean };

export default function Admin() {
  const client = useQueryClient();
  const [section, setSection] = useState<Section | null>(null);
  const [tgReady, setTgReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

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

  const navItems: NavItem[] = [
    { id: "overview", label: "Overview", description: "Today's shop pulse", icon: LayoutDashboard, show: has("dashboard.view", "reports.view") },
    { id: "orders", label: "Orders", description: "Telegram customer orders", icon: ShoppingBag, show: has("orders.manage") },
    { id: "walkin", label: "Walk-in POS", description: "In-store sales", icon: Store, show: has("sales.walkin", "orders.manage") },
    { id: "deliveries", label: "Deliveries", description: "Assign and complete order deliveries", icon: Truck, show: has("deliveries.manage", "deliveries.own", "orders.manage") },
    { id: "milk-deliveries", label: "Milk Deliveries", description: "Daily contract delivery check", icon: ClipboardCheck, show: has("contracts.view", "contracts.manage", "deliveries.manage", "deliveries.own") },
    { id: "payments", label: "Payments", description: "Verify and record payments", icon: CreditCard, show: has("payments.verify", "orders.manage") },
    { id: "catalog", label: "Products", description: "Products, prices and categories", icon: Package, show: has("products.manage") },
    { id: "inventory", label: "Inventory", description: "Stock, batches and movements", icon: Warehouse, show: has("inventory.manage") },
    { id: "apartments", label: "Apartments", description: "Buildings and delivery fees", icon: Building2, show: has("apartments.manage") },
    { id: "customers", label: "Customers", description: "Customer directory", icon: Users, show: has("customers.view") },
    { id: "contracts", label: "Contracts", description: "Milk contracts, renewals and billing", icon: Milk, show: has("contracts.view", "contracts.manage") },
    { id: "reports", label: "Reports & Expenses", description: "Sales, expenses and performance", icon: BarChart3, show: has("reports.view", "expenses.manage") },
    { id: "settings", label: "Settings & Staff", description: "Shop settings and team access", icon: Settings, show: has("settings.manage", "users.manage") },
  ];

  const navGroups: Array<{ title: string; ids: Section[] }> = [
    { title: "Workspace", ids: ["overview"] },
    { title: "Operations", ids: ["orders", "walkin", "deliveries", "milk-deliveries", "payments"] },
    { title: "Catalog", ids: ["catalog", "inventory", "apartments"] },
    { title: "Customers", ids: ["customers", "contracts"] },
    { title: "Insights", ids: ["reports"] },
    { title: "System", ids: ["settings"] },
  ];

  const visibleNav = navItems.filter((n) => n.show);
  const activeSection = section && visibleNav.some((n) => n.id === section) ? section : visibleNav[0]?.id ?? null;
  const activeItem = navItems.find((n) => n.id === activeSection) ?? null;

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

  const initials =
    staff.data.fullName
      .split(/\s+/)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "DS";

  const groupedNav = navGroups
    .map((group) => ({
      title: group.title,
      items: group.ids
        .map((id) => visibleNav.find((item) => item.id === id))
        .filter((item): item is NavItem => item !== undefined),
    }))
    .filter((group) => group.items.length > 0);

  return (
    <>
      {telegramScript}
      <div className="min-h-screen bg-cream lg:flex">
        {menuOpen && (
          <div
            className="fixed inset-0 z-30 bg-black/40 backdrop-blur-sm lg:hidden"
            onClick={() => setMenuOpen(false)}
            aria-hidden
          />
        )}

        <aside
          className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-black/10 bg-white shadow-xl transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 lg:shadow-none ${
            menuOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-black/10 px-4 py-4">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-xl bg-leaf text-white">
                <Milk className="size-5" aria-hidden />
              </span>
              <div>
                <p className="text-sm font-bold">Dairy Shop</p>
                <p className="text-[11px] text-ink/55">Admin workspace</p>
              </div>
            </div>
            <button
              type="button"
              className="rounded-lg p-1.5 text-ink/60 hover:bg-black/5 lg:hidden"
              onClick={() => setMenuOpen(false)}
              aria-label="Close menu"
            >
              <X className="size-4" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-2.5 py-3">
            {groupedNav.map((group) => (
              <div key={group.title} className="mb-4">
                <p className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-ink/40">
                  {group.title}
                </p>
                <div className="flex flex-col gap-0.5">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = item.id === activeSection;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSection(item.id);
                          setMenuOpen(false);
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                          active ? "bg-leaf text-white shadow-sm" : "text-ink/70 hover:bg-black/5 hover:text-ink"
                        }`}
                      >
                        <Icon className="size-4 shrink-0" aria-hidden />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          <div className="border-t border-black/10 p-3">
            <div className="flex items-center gap-2.5 rounded-lg px-1 py-1.5">
              <span className="flex size-9 items-center justify-center rounded-full bg-leaf/10 text-xs font-bold text-leaf">
                {initials}
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold">{staff.data.fullName}</p>
                <p className="truncate text-[11px] capitalize text-ink/55">{staff.data.role}</p>
              </div>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <a
                href="/shop/"
                className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-black/10 text-[11px] font-semibold text-ink hover:bg-black/5"
              >
                <ExternalLink className="size-3" aria-hidden />
                Shop
              </a>
              <Button
                variant="outline"
                className="h-8 gap-1 px-2 text-[11px]"
                disabled={logout.isPending}
                onClick={() => logout.mutate()}
              >
                <LogOut className="size-3" aria-hidden />
                Sign out
              </Button>
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-black/10 bg-cream/95 px-4 py-3 backdrop-blur md:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <Button
                variant="outline"
                className="h-9 w-9 shrink-0 px-0 lg:hidden"
                onClick={() => setMenuOpen(true)}
                aria-label="Open menu"
              >
                <Menu className="size-4" aria-hidden />
              </Button>
              <div className="min-w-0">
                <h1 className="truncate text-base font-bold">{activeItem?.label ?? "Dashboard"}</h1>
                <p className="hidden truncate text-xs text-ink/60 sm:block">{activeItem?.description}</p>
              </div>
            </div>
            <span className="hidden items-center gap-1.5 rounded-full bg-leaf/8 px-2.5 py-1 text-xs font-medium text-leaf sm:inline-flex">
              <span className="size-1.5 rounded-full bg-leaf" aria-hidden />
              Live workspace
            </span>
          </header>

          <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-6">
            <section>
              {activeSection === "overview" && <OverviewPanel canViewContracts={has("contracts.view", "contracts.manage")} />}
              {activeSection === "orders" && <OrdersPanel />}
              {activeSection === "walkin" && <WalkInPanel />}
              {activeSection === "deliveries" && <DeliveriesPanel canManage={has("deliveries.manage", "orders.manage")} />}
              {activeSection === "milk-deliveries" && (
                <ContractDeliveriesPanel canRecord={has("contracts.manage", "deliveries.manage", "deliveries.own")} />
              )}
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
        </div>
      </div>
    </>
  );
}
