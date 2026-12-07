"use client";
import { Check, Plus, Send, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dictionaries, type Language } from "@/i18n";
import { QUICK_PROMPTS, recommend } from "@/lib/assistant";
import { formatEtb, formatQty } from "@/lib/format";
import { pickProductImage } from "@/lib/gallery";
import type { CartEntry, Product } from "@/types/shop";

export function AiAssistant({
  open,
  onClose,
  language,
  products,
  cart,
  onSetQty,
}: {
  open: boolean;
  onClose: () => void;
  language: Language;
  products: Product[];
  cart: CartEntry[];
  onSetQty: (productId: string, quantity: number) => void;
}) {
  const t = dictionaries[language];
  const [query, setQuery] = useState("");

  const qtyMap = useMemo(() => new Map(cart.map((entry) => [entry.productId, entry.quantity])), [cart]);
  const suggestions = useMemo(() => recommend(products, query, language, 5), [products, query, language]);
  const trimmed = query.trim();

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  if (!open) return null;

  const addProduct = (product: Product) => {
    const existing = qtyMap.get(product.id) ?? 0;
    const minQty = Number(product.minOrderQuantity);
    const step = minQty > 0 && minQty < 1 ? minQty : 1;
    const next = existing === 0 ? minQty : Math.round((existing + step) * 1000) / 1000;
    onSetQty(product.id, Math.min(Number(product.stockQuantity), next));
  };

  const addAll = () => {
    for (const { product } of suggestions) addProduct(product);
  };

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.aiTitle}
        className="animate-sheet-up flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-cream shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="bg-linear-to-br from-leaf to-leaf/80 px-4 pt-4 pb-4 text-white">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="grid size-10 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25">
                <Sparkles className="size-5" aria-hidden />
              </span>
              <div>
                <p className="text-sm font-bold">{t.aiTitle}</p>
                <p className="text-[11px] text-white/85">{t.aiSubtitle}</p>
              </div>
            </div>
            <button
              type="button"
              aria-label={t.close}
              onClick={onClose}
              className="grid size-8 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          <p className="text-[11px] font-semibold tracking-wide text-ink/55 uppercase">{t.aiTryAsking}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt.query}
                type="button"
                onClick={() => setQuery(prompt.query)}
                className="rounded-full border border-leaf/25 bg-white px-3 py-1.5 text-xs font-medium text-leaf transition hover:bg-leaf/8 active:scale-95"
              >
                {prompt[language]}
              </button>
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between">
            <p className="text-xs font-semibold text-ink/70">
              {trimmed ? t.aiResults : t.aiPicks}
            </p>
            {suggestions.length > 1 && (
              <button
                type="button"
                onClick={addAll}
                className="inline-flex items-center gap-1 rounded-full bg-leaf/10 px-2.5 py-1 text-[11px] font-semibold text-leaf hover:bg-leaf/15"
              >
                <Plus className="size-3" aria-hidden />
                {t.aiAddAll}
              </button>
            )}
          </div>

          {suggestions.length === 0 ? (
            <div className="mt-3 rounded-2xl border border-dashed border-black/15 bg-white/70 p-6 text-center">
              <Sparkles className="mx-auto size-6 text-leaf/50" aria-hidden />
              <p className="mt-2 text-sm text-ink/70">{t.aiNoResults}</p>
            </div>
          ) : (
            <ul className="mt-3 flex flex-col gap-2.5">
              {suggestions.map(({ product, reason }) => {
                const qty = qtyMap.get(product.id) ?? 0;
                const inCart = qty > 0;
                const displayName = language === "am" && product.nameAm ? product.nameAm : product.name;
                return (
                  <li
                    key={product.id}
                    className="flex items-center gap-3 rounded-2xl bg-white p-2.5 shadow-xs"
                  >
                    <img
                      src={pickProductImage(product.id, product.imageUrl)}
                      alt={displayName}
                      className="size-14 shrink-0 rounded-xl object-cover"
                      loading="lazy"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{displayName}</p>
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] text-ink/60">
                        <Sparkles className="size-3 text-leaf" aria-hidden />
                        {reason}
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-leaf">
                        {formatEtb(product.price)}
                        <span className="ml-1 text-[10px] font-normal text-ink/50">
                          / {formatQty(product.unitSize)} {product.unit.symbol}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => addProduct(product)}
                      className={`flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold transition active:scale-95 ${
                        inCart ? "bg-leaf/12 text-leaf" : "bg-leaf text-white"
                      }`}
                    >
                      {inCart ? (
                        <>
                          <Check className="size-3.5" aria-hidden />
                          {formatQty(qty)}
                        </>
                      ) : (
                        <>
                          <Plus className="size-3.5" aria-hidden />
                          {t.add}
                        </>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <form
          className="border-t border-black/10 bg-white px-3 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
          onSubmit={(event) => event.preventDefault()}
        >
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t.aiPlaceholder}
                className="h-11 pr-9"
                aria-label={t.aiPlaceholder}
              />
              {query.length > 0 && (
                <button
                  type="button"
                  aria-label={t.close}
                  onClick={() => setQuery("")}
                  className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-ink/45 hover:bg-black/5"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              )}
            </div>
            <Button type="submit" className="size-11 shrink-0 rounded-full p-0" aria-label={t.aiSend}>
              <Send className="size-4" aria-hidden />
            </Button>
          </div>
          <p className="mt-1.5 text-center text-[10px] text-ink/45">{t.aiDisclaimer}</p>
        </form>
      </div>
    </div>
  );
}
