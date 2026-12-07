"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Info, Milk, ShoppingBag, ShoppingCart } from "lucide-react";
import Script from "next/script";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CartCheckoutTab } from "@/features/shop/CartCheckoutTab";
import { CatalogTab } from "@/features/shop/CatalogTab";
import { InfoTab } from "@/features/shop/InfoTab";
import { OrdersTab } from "@/features/shop/OrdersTab";
import { dictionaries, type Language } from "@/i18n";
import { api } from "@/lib/api";
import { formatEtb } from "@/lib/format";
import { pickHeroImage } from "@/lib/gallery";
import type { CartEntry, Category, Product, PublicSettings } from "@/types/shop";

type WebApp = {
  initData: string;
  ready(): void;
  expand(): void;
  requestContact?(callback: (shared: boolean) => void): void;
};

type Session = {
  accessToken: string;
  customer: { firstName: string; phone: string | null };
  staff: { role: string } | null;
};
type Tab = "shop" | "cart" | "orders" | "info" | "admin";

const CART_STORAGE_KEY = "dairy_shop_cart_v1";

export default function Shop() {
  const qc = useQueryClient();
  const [webApp, setWebApp] = useState<WebApp | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [language, setLanguage] = useState<Language>("en");
  const [tab, setTab] = useState<Tab>("shop");
  const [cart, setCart] = useState<CartEntry[]>([]);
  const t = dictionaries[language];

  useEffect(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setCart(parsed);
      }
    } catch {
      // Ignore invalid local storage.
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage errors.
    }
  }, [cart]);

  const session = useQuery({
    queryKey: ["customer-session"],
    enabled: !!webApp?.initData,
    queryFn: () => api<Session>("/auth/telegram", { method: "POST", body: { initData: webApp!.initData } }),
    staleTime: 45 * 60_000,
  });

  const settings = useQuery({
    queryKey: ["public-settings"],
    queryFn: () => api<PublicSettings>("/settings/public"),
  });

  const categories = useQuery({
    queryKey: ["categories"],
    queryFn: () => api<Category[]>("/categories"),
  });

  const products = useQuery({
    queryKey: ["products"],
    queryFn: () => api<Product[]>("/products"),
  });

  const onTelegram = () => {
    const app = window.Telegram?.WebApp ?? null;
    app?.ready();
    app?.expand();
    setWebApp(app);
    setLoaded(true);
  };

  const setQty = (productId: string, quantity: number) => {
    setCart((prev) => {
      if (quantity <= 0) return prev.filter((item) => item.productId !== productId);
      const exists = prev.some((item) => item.productId === productId);
      if (exists) return prev.map((item) => (item.productId === productId ? { ...item, quantity } : item));
      return [...prev, { productId, quantity }];
    });
  };

  const handleReorder = (items: CartEntry[]) => {
    setCart(items);
    setTab("cart");
  };

  const productMap = new Map((products.data ?? []).map((p) => [p.id, p]));
  const totalCount = cart.length;
  const approxSubtotal = cart.reduce((sum, entry) => {
    const p = productMap.get(entry.productId);
    return sum + (p ? Number(p.price) * entry.quantity : 0);
  }, 0);

  const shopTitle =
    language === "am"
      ? (settings.data?.shopNameAm ?? t.shopName)
      : (settings.data?.shopName ?? t.shopName);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 px-4 pt-4 pb-28">
      <Script src="https://telegram.org/js/telegram-web-app.js" onReady={onTelegram} onError={() => setLoaded(true)} />

      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-linear-to-br from-leaf to-leaf/80 text-white shadow-md shadow-leaf/25">
            <Milk className="size-5" aria-hidden />
          </span>
          <div>
            <h1 className="text-base font-bold leading-tight">{shopTitle}</h1>
            <p className="text-[11px] text-ink/55">{t.dailyFresh}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {session.data?.staff && (
            <Button variant="outline" className="h-9 shrink-0 px-3 text-xs" onClick={() => setTab(tab === "admin" ? "shop" : "admin")}>
              {tab === "admin" ? t.tabShop : "Admin"}
            </Button>
          )}
          <Button variant="outline" className="h-9 shrink-0 px-3 text-xs" onClick={() => setLanguage(language === "en" ? "am" : "en")}>
            {language === "en" ? "አማ" : "EN"}
          </Button>
        </div>
      </header>

      {loaded && !webApp?.initData ? (
        <div className="relative overflow-hidden rounded-2xl text-white shadow-lg">
          <img src={pickHeroImage("telegram")} alt="" aria-hidden className="h-40 w-full object-cover" />
          <div className="absolute inset-0 bg-linear-to-t from-black/80 via-black/45 to-transparent" />
          <p className="absolute inset-x-4 bottom-4 text-sm font-medium">{t.openInTelegram}</p>
        </div>
      ) : session.isError ? (
        <div className="flex flex-col items-start gap-3 rounded-xl bg-white p-4">
          <p role="alert" className="text-sm text-red-700">{session.error.message}</p>
          <Button onClick={() => session.refetch()}>{t.retry}</Button>
        </div>
      ) : !session.data ? (
        <div className="relative overflow-hidden rounded-2xl text-white shadow-lg">
          <img src={pickHeroImage("loading")} alt="" aria-hidden className="h-52 w-full object-cover" />
          <div className="absolute inset-0 bg-linear-to-t from-black/80 via-black/40 to-transparent" />
          <div className="absolute inset-x-4 bottom-4">
            <p role="status" className="text-sm font-medium">{t.connecting}</p>
            <div className="mt-2 h-1.5 w-2/3 overflow-hidden rounded-full bg-white/25">
              <div className="h-full w-1/2 animate-pulse rounded-full bg-white/80" />
            </div>
          </div>
        </div>
      ) : (
        <>
          {tab === "admin" ? (
            <div className="flex flex-col gap-3">
              <Card className="flex flex-col gap-3">
                <p className="text-sm font-semibold">Admin Panel</p>
                <p className="text-xs text-ink/70">Open the admin dashboard in this Mini App (auto-signs in with your linked Telegram staff account).</p>
                <div className="flex gap-2">
                  <a href="/admin/" className="inline-flex h-11 items-center rounded-xl bg-leaf px-4 text-sm font-semibold text-white">Open Admin</a>
                  <Button variant="outline" onClick={() => setTab("shop")}>{t.tabShop}</Button>
                </div>
              </Card>
            </div>
          ) : (
            <>
              {tab === "shop" && (
                <CatalogTab
                  language={language}
                  customerName={session.data.customer.firstName}
                  settings={settings.data}
                  categories={categories.data ?? []}
                  products={products.data ?? []}
                  cart={cart}
                  onSetQty={setQty}
                />
              )}

          {tab === "cart" && (
            <CartCheckoutTab
              language={language}
              token={session.data.accessToken}
              customerPhone={session.data.customer.phone}
              settings={settings.data}
              cart={cart}
              onSetQty={setQty}
              onClearCart={() => setCart([])}
              onBrowse={() => setTab("shop")}
              onOrderCreated={() => {
                void qc.invalidateQueries({ queryKey: ["my-orders"] });
                void qc.invalidateQueries({ queryKey: ["products"] });
                void qc.invalidateQueries({ queryKey: ["customer-addresses"] });
              }}
            />
          )}

          {tab === "orders" && (
            <OrdersTab
              language={language}
              token={session.data.accessToken}
              onReorder={handleReorder}
            />
          )}

          {tab === "info" && (
            <InfoTab
              language={language}
              token={session.data.accessToken}
              customerName={session.data.customer.firstName}
              customerPhone={session.data.customer.phone}
              canRequestContact={!!webApp?.requestContact}
              onRequestContact={(cb) => webApp?.requestContact?.(cb)}
              settings={settings.data}
            />
          )}

          {tab === "shop" && totalCount > 0 && (
            <div className="fixed inset-x-0 bottom-16 z-20 mx-auto max-w-md px-4">
              <button
                type="button"
                onClick={() => setTab("cart")}
                className="flex w-full items-center justify-between rounded-xl bg-leaf px-4 py-3 text-sm font-semibold text-white shadow-lg"
              >
                <span className="flex items-center gap-2">
                  <ShoppingBag className="size-4" aria-hidden />
                  {t.viewCart} ({totalCount} {t.items})
                </span>
                <span>{formatEtb(approxSubtotal)}</span>
              </button>
            </div>
          )}
            </>
          )}

          <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-black/10 bg-white/95 backdrop-blur">
            <div className="mx-auto grid max-w-md grid-cols-4 gap-1 px-2 pt-1.5 pb-[calc(0.4rem+env(safe-area-inset-bottom))]">
              {(
                [
                  { id: "shop", label: t.tabShop, Icon: Milk },
                  { id: "cart", label: t.tabCart, Icon: ShoppingCart, badge: totalCount },
                  { id: "orders", label: t.tabOrders, Icon: ClipboardList },
                  { id: "info", label: t.tabInfo, Icon: Info },
                ] as const
              ).map(({ id, label, Icon, ...rest }) => {
                const active = tab === id;
                const badge = "badge" in rest ? rest.badge : 0;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    className={`relative flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11px] font-medium transition ${
                      active ? "text-leaf" : "text-ink/55"
                    }`}
                  >
                    <span className={`relative grid h-7 w-11 place-items-center rounded-full transition ${active ? "bg-leaf/12" : ""}`}>
                      <Icon className="size-5" aria-hidden />
                      {badge > 0 && (
                        <span className="absolute -top-1 right-1 min-w-4 rounded-full bg-butter px-1 text-center text-[10px] font-bold text-ink">
                          {badge}
                        </span>
                      )}
                    </span>
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </>
      )}
    </main>
  );
}
