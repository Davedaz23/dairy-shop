"use client";
import { Minus, Plus, Search, Sparkles } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { AiAssistant } from "@/features/shop/AiAssistant";
import { dictionaries, type Language } from "@/i18n";
import { matchesQuery, recommend } from "@/lib/assistant";
import { formatEtb, formatQty } from "@/lib/format";
import { pickHeroImage, pickProductImage } from "@/lib/gallery";
import type { CartEntry, Category, Product, PublicSettings } from "@/types/shop";

export function CatalogTab({
  language,
  customerName,
  settings,
  categories,
  products,
  cart,
  onSetQty,
}: {
  language: Language;
  customerName: string;
  settings?: PublicSettings;
  categories: Category[];
  products: Product[];
  cart: CartEntry[];
  onSetQty: (productId: string, quantity: number) => void;
}) {
  const t = dictionaries[language];
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});

  const qtyMap = new Map(cart.map((c) => [c.productId, c.quantity]));
  const trimmedSearch = search.trim();

  const filtered = products.filter((p) => {
    if (selectedCategory !== "ALL" && p.categoryId !== selectedCategory) return false;
    if (!trimmedSearch) return true;
    return matchesQuery(p, trimmedSearch);
  });

  const smartPicks = recommend(products, "", language, 6);
  const showPicks = smartPicks.length > 0 && selectedCategory === "ALL" && !trimmedSearch;
  const welcomeMsg = language === "am" ? settings?.welcomeMessageAm : settings?.welcomeMessage;

  const renderCard = (p: Product, opts: { compact?: boolean; reason?: string } = {}) => {
    const qty = qtyMap.get(p.id) ?? 0;
    const minQty = Number(p.minOrderQuantity);
    const maxQty = Number(p.stockQuantity);
    const step = minQty > 0 && minQty < 1 ? minQty : 1;
    const defaultQty = minQty > 0 && minQty < 1 ? Math.min(maxQty, 1) : minQty;
    const roundQty = (v: number) => Math.round(v * 1000) / 1000;
    const displayName = language === "am" && p.nameAm ? p.nameAm : p.name;
    const categoryName = language === "am" && p.category.nameAm ? p.category.nameAm : p.category.name;

    return (
      <Card
        key={p.id}
        className={`flex flex-col justify-between gap-2.5 overflow-hidden p-3 transition active:scale-[0.99] ${
          opts.compact ? "w-44 shrink-0" : ""
        }`}
      >
        <div className="flex flex-col gap-2">
          <div className="relative flex aspect-4/3 w-full items-center justify-center overflow-hidden rounded-xl bg-cream">
            <img
              src={pickProductImage(p.id, p.imageUrl)}
              alt={displayName}
              loading="lazy"
              className={`h-full w-full object-cover transition duration-300 ${
                p.canOrder ? "" : "opacity-60 grayscale"
              }`}
            />
            {opts.reason && (
              <span className="absolute top-1.5 left-1.5 inline-flex max-w-[85%] items-center gap-1 truncate rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-leaf shadow-sm backdrop-blur-sm">
                <Sparkles className="size-2.5 shrink-0" aria-hidden />
                <span className="truncate">{opts.reason}</span>
              </span>
            )}
            {!p.canOrder && (
              <span className="absolute inset-x-2 bottom-2 rounded-md bg-black/75 px-2 py-0.5 text-center text-xs font-medium text-white">
                {t.outOfStock}
              </span>
            )}
          </div>
          <div>
            <p className="text-[10px] font-medium tracking-wide text-leaf/70 uppercase">{categoryName}</p>
            <p className="line-clamp-2 text-sm font-semibold leading-snug">{displayName}</p>
            <p className="text-xs text-ink/65">
              {formatQty(p.unitSize)} {p.unit.symbol}
              {minQty > 1 ? ` • ${t.minOrder} ${formatQty(minQty)}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-sm font-bold text-leaf">{formatEtb(p.price)}</span>
          {!p.canOrder ? null : qty === 0 ? (
            <Button
              type="button"
              className="h-8 px-3 text-xs"
              onClick={() => { setQtyDrafts((prev) => { const n = { ...prev }; delete n[p.id]; return n; }); onSetQty(p.id, defaultQty); }}
            >
              <Plus className="size-3.5" aria-hidden />
              {t.add}
            </Button>
          ) : (
            <div className="flex items-center gap-1 rounded-lg border border-leaf/30 bg-cream px-1 py-0.5">
              <button
                type="button"
                aria-label="Decrease"
                className="flex size-7 items-center justify-center rounded text-leaf hover:bg-leaf/10"
                onClick={() => { setQtyDrafts((prev) => { const n = { ...prev }; delete n[p.id]; return n; }); onSetQty(p.id, qty <= minQty ? 0 : roundQty(Math.max(0, qty - step))); }}
              >
                <Minus className="size-3.5" />
              </button>
              <input
                type="text"
                inputMode="decimal"
                value={qtyDrafts[p.id] ?? formatQty(qty)}
                aria-label={t.qty}
                className="w-12 bg-transparent text-center text-xs font-semibold outline-none"
                onChange={(e) => {
                  const raw = e.target.value.replace(",", ".");
                  if (!/^\d*\.?\d*$/.test(raw)) return;
                  setQtyDrafts((prev) => ({ ...prev, [p.id]: raw }));
                  if (raw === "" || raw === "." || raw.endsWith(".")) return;
                  const v = Number(raw);
                  if (!Number.isFinite(v) || v <= 0) return;
                  onSetQty(p.id, roundQty(Math.min(maxQty, v)));
                }}
                onBlur={() => {
                  const raw = (qtyDrafts[p.id] ?? String(qty)).trim();
                  const v = Number(raw);
                  if (!raw || !Number.isFinite(v) || v <= 0) {
                    setQtyDrafts((prev) => { const n = { ...prev }; delete n[p.id]; return n; });
                    onSetQty(p.id, 0);
                    return;
                  }
                  const clamped = roundQty(Math.min(maxQty, Math.max(minQty > 0 ? minQty : 0.001, v)));
                  setQtyDrafts((prev) => { const n = { ...prev }; delete n[p.id]; return n; });
                  onSetQty(p.id, clamped);
                }}
                onFocus={(e) => e.target.select()}
              />
              <button
                type="button"
                aria-label="Increase"
                disabled={roundQty(qty + step) > maxQty}
                className="flex size-7 items-center justify-center rounded text-leaf hover:bg-leaf/10 disabled:opacity-40"
                onClick={() => { setQtyDrafts((prev) => { const n = { ...prev }; delete n[p.id]; return n; }); onSetQty(p.id, roundQty(Math.min(maxQty, qty + step))); }}
              >
                <Plus className="size-3.5" />
              </button>
            </div>
          )}
        </div>
      </Card>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <Card className="relative overflow-hidden border-0 p-0 text-white shadow-lg shadow-leaf/20">
        <img
          src={pickHeroImage(customerName)}
          alt=""
          aria-hidden
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-linear-to-br from-leaf/95 via-leaf/80 to-leaf/25" />
        <div className="relative flex flex-col gap-1.5 p-4">
          <span className="inline-flex w-fit items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-medium ring-1 ring-white/25">
            <Sparkles className="size-2.5" aria-hidden />
            {t.dailyFresh}
          </span>
          <p className="text-lg font-bold leading-tight">
            {t.welcome}, {customerName}
          </p>
          <p className="text-xs text-white/90">{welcomeMsg || t.heroTagline}</p>
          <button
            type="button"
            onClick={() => setAssistantOpen(true)}
            className="mt-2 inline-flex w-fit items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-leaf shadow-md transition active:scale-95"
          >
            <Sparkles className="size-3.5" aria-hidden />
            {t.aiAskButton}
          </button>
        </div>
      </Card>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-3.5 left-3 size-4 text-ink/50" aria-hidden />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.searchPlaceholder}
            className="pl-9"
            aria-label={t.smartSearch}
          />
        </div>
        <button
          type="button"
          aria-label={t.aiAskButton}
          onClick={() => setAssistantOpen(true)}
          className="grid size-11 shrink-0 place-items-center rounded-lg bg-linear-to-br from-leaf to-leaf/80 text-white shadow-md shadow-leaf/25 transition active:scale-95"
        >
          <Sparkles className="size-5" aria-hidden />
        </button>
      </div>

      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedCategory("ALL")}
          className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
            selectedCategory === "ALL" ? "bg-leaf text-white shadow-sm" : "border border-black/15 bg-white text-ink"
          }`}
        >
          {t.allCategories}
        </button>
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setSelectedCategory(cat.id)}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              selectedCategory === cat.id ? "bg-leaf text-white shadow-sm" : "border border-black/15 bg-white text-ink"
            }`}
          >
            {language === "am" && cat.nameAm ? cat.nameAm : cat.name}
          </button>
        ))}
      </div>

      {showPicks && (
        <section className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5">
            <Sparkles className="size-4 text-leaf" aria-hidden />
            <h2 className="text-sm font-semibold">{t.aiPicks}</h2>
            <Badge variant="amber">{smartPicks.length}</Badge>
          </div>
          <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
            {smartPicks.map(({ product, reason }) => renderCard(product, { compact: true, reason }))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{t.products}</h2>
        {filtered.length === 0 ? (
          <Card className="flex flex-col items-center gap-2 py-8 text-center">
            <Search className="size-6 text-ink/30" aria-hidden />
            <p className="text-sm text-ink/60">{t.aiNoResults}</p>
            <Button type="button" variant="outline" className="h-9 text-xs" onClick={() => setAssistantOpen(true)}>
              <Sparkles className="size-3.5" aria-hidden />
              {t.aiAskButton}
            </Button>
          </Card>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {filtered.map((p) => renderCard(p))}
          </div>
        )}
      </section>

      <AiAssistant
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        language={language}
        products={products}
        cart={cart}
        onSetQty={onSetQty}
      />
    </div>
  );
}
