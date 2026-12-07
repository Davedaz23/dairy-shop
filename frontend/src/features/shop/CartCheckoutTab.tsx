"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import Swal from "sweetalert2";
import { CheckCircle2, Minus, Plus, ShoppingBag, Store, Trash2, Truck } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { dictionaries, type Language } from "@/i18n";
import { api } from "@/lib/api";
import { formatEtb, formatQty } from "@/lib/format";
import { pickHeroImage } from "@/lib/gallery";
import type {
  ApartmentBuilding,
  CartEntry,
  CartQuote,
  CustomerAddress,
  Order,
  PaymentMethod,
  PublicSettings,
} from "@/types/shop";

export function CartCheckoutTab({
  language,
  token,
  customerPhone,
  settings,
  cart,
  onSetQty,
  onClearCart,
  onBrowse,
  onOrderCreated,
}: {
  language: Language;
  token: string;
  customerPhone: string | null;
  settings?: PublicSettings;
  cart: CartEntry[];
  onSetQty: (productId: string, quantity: number) => void;
  onClearCart: () => void;
  onBrowse: () => void;
  onOrderCreated: (order: Order) => void;
}) {
  const t = dictionaries[language];
  const [fulfillment, setFulfillment] = useState<"PICKUP" | "DELIVERY">("DELIVERY");
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [selectedAddressId, setSelectedAddressId] = useState<string>("NEW");
  const [buildingId, setBuildingId] = useState<string>("");
  const [blockId, setBlockId] = useState<string>("");
  const [floor, setFloor] = useState("");
  const [apartment, setApartment] = useState("");
  const [phone, setPhone] = useState(customerPhone ?? "");
  const [instructions, setInstructions] = useState("");
  const [saveAddress, setSaveAddress] = useState(true);
  const [scheduledSlot, setScheduledSlot] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [note, setNote] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null);

  useEffect(() => {
    if (customerPhone && !phone) setPhone(customerPhone);
  }, [customerPhone, phone]);

  const buildings = useQuery({
    queryKey: ["apartments"],
    queryFn: () => api<ApartmentBuilding[]>("/apartments"),
  });

  const addresses = useQuery({
    queryKey: ["customer-addresses", token],
    queryFn: () => api<CustomerAddress[]>("/customers/addresses", { token }),
  });

  const paymentMethods = useQuery({
    queryKey: ["payment-methods"],
    queryFn: () => api<PaymentMethod[]>("/payments/methods"),
  });

  useEffect(() => {
    if (addresses.data && addresses.data.length > 0 && selectedAddressId === "NEW" && !buildingId) {
      setSelectedAddressId(addresses.data[0]!.id);
    }
  }, [addresses.data, selectedAddressId, buildingId]);

  useEffect(() => {
    if (paymentMethods.data && paymentMethods.data.length > 0 && !paymentMethodId) {
      setPaymentMethodId(paymentMethods.data[0]!.id);
    }
  }, [paymentMethods.data, paymentMethodId]);

  const activeAddress = addresses.data?.find((a) => a.id === selectedAddressId);
  const effectiveBuildingId =
    fulfillment === "DELIVERY"
      ? selectedAddressId !== "NEW"
        ? activeAddress?.buildingId
        : buildingId || undefined
      : undefined;

  const selectedBuilding = buildings.data?.find((b) => b.id === buildingId);
  const selectedMethod = paymentMethods.data?.find((m) => m.id === paymentMethodId);

  const quote = useQuery({
    queryKey: ["cart-quote", cart, fulfillment, effectiveBuildingId],
    enabled: cart.length > 0,
    queryFn: () =>
      api<CartQuote>("/cart/quote", {
        method: "POST",
        body: {
          items: cart,
          fulfillment,
          ...(effectiveBuildingId ? { buildingId: effectiveBuildingId } : {}),
        },
      }),
  });

  const createOrder = useMutation({
    mutationFn: () => {
      if (!paymentMethodId) throw new Error("Select a payment method");
      const payload: Record<string, unknown> = {
        idempotencyKey,
        items: cart,
        fulfillment,
        paymentMethodId,
        note: note.trim() || null,
      };
      if (selectedMethod?.requiresVerification && paymentReference.trim()) {
        payload.paymentReference = paymentReference.trim();
      }
      if (fulfillment === "DELIVERY") {
        if (scheduledSlot) payload.scheduledSlot = scheduledSlot;
        if (selectedAddressId !== "NEW") {
          payload.addressId = selectedAddressId;
        } else {
          payload.address = {
            buildingId,
            blockId: blockId || null,
            floor: floor.trim(),
            apartment: apartment.trim(),
            phone: phone.trim(),
            instructions: instructions.trim() || null,
            saveAddress,
          };
        }
      }
      return api<Order>("/orders", { method: "POST", token, body: payload });
    },
    onSuccess: (order) => {
      setPlacedOrder(order);
      setIdempotencyKey(crypto.randomUUID());
      setPaymentReference("");
      setNote("");
      onClearCart();
      onOrderCreated(order);
    },
  });

  if (placedOrder) {
    return (
      <Card className="overflow-hidden border-0 p-0">
        <div className="relative h-32 w-full">
          <img src={pickHeroImage(placedOrder.id)} alt="" aria-hidden className="h-full w-full object-cover" />
          <div className="absolute inset-0 bg-linear-to-t from-white via-white/20 to-transparent" />
          <span className="absolute bottom-3 left-1/2 grid size-14 -translate-x-1/2 place-items-center rounded-full bg-white shadow-lg">
            <CheckCircle2 className="size-8 text-leaf" aria-hidden />
          </span>
        </div>
        <div className="flex flex-col items-center gap-2 px-4 pt-3 pb-6 text-center">
          <h2 className="text-lg font-bold">{t.orderConfirmed}</h2>
          <p className="text-sm font-medium text-leaf">
            {t.orderNumber}: {placedOrder.orderNumber}
          </p>
          <p className="text-sm text-ink/75">
            {t.total}: {formatEtb(placedOrder.total)}
          </p>
          <Button
            className="mt-1"
            onClick={() => {
              setPlacedOrder(null);
              onBrowse();
            }}
          >
            {t.browseProducts}
          </Button>
        </div>
      </Card>
    );
  }

  if (cart.length === 0) {
    return (
      <Card className="relative overflow-hidden border-0 p-0 text-white shadow-lg">
        <img src={pickHeroImage("empty-cart")} alt="" aria-hidden className="h-60 w-full object-cover" />
        <div className="absolute inset-0 bg-linear-to-t from-black/85 via-black/45 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 p-5 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-white/15 ring-1 ring-white/25">
            <ShoppingBag className="size-6" aria-hidden />
          </span>
          <p className="text-sm font-medium">{t.emptyCart}</p>
          <Button onClick={onBrowse} className="bg-white text-leaf">
            {t.browseProducts}
          </Button>
        </div>
      </Card>
    );
  }

  const deliveryBuildings = (buildings.data ?? []).filter((b) => b.deliveryEnabled);
  const missingFields: string[] = [];
  if (!paymentMethodId) missingFields.push(t.paymentMethod);
  if (fulfillment === "DELIVERY" && selectedAddressId === "NEW") {
    if (!buildingId) missingFields.push(t.building);
    if (!floor.trim()) missingFields.push(t.floor);
    if (!apartment.trim()) missingFields.push(t.apartmentNo);
    if (phone.trim().length < 7) missingFields.push(t.contactPhone);
  }
  const deliveryReady = fulfillment === "PICKUP" || selectedAddressId !== "NEW" || missingFields.filter((f) => f !== t.paymentMethod).length === 0;
  const hasIssues = (quote.data?.issues.length ?? 0) > 0;

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3">
        {(quote.data?.items ?? []).map((item) => (
          <div key={item.productId} className="flex items-center justify-between gap-2 border-b border-black/8 pb-2.5 last:border-none last:pb-0">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">
                {language === "am" && item.nameAm ? item.nameAm : item.name}
              </p>
              <p className="text-xs text-ink/65">
                {formatEtb(item.unitPrice)} × {formatQty(item.quantity)} ({item.unitSize} {item.unitSymbol})
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg border border-black/15 px-1 py-0.5">
                <button
                  type="button"
                  aria-label="Decrease"
                  className="flex size-7 items-center justify-center rounded hover:bg-black/5"
                  onClick={() => {
                    const minQ = Number(item.minOrderQuantity);
                    const step = minQ > 0 && minQ < 1 ? minQ : 1;
                    setQtyDrafts((prev) => { const n = { ...prev }; delete n[item.productId]; return n; });
                    onSetQty(item.productId, item.quantity <= minQ ? 0 : Math.round(Math.max(0, item.quantity - step) * 1000) / 1000);
                  }}
                >
                  <Minus className="size-3.5" />
                </button>
                <input
                  type="text"
                  inputMode="decimal"
                  value={qtyDrafts[item.productId] ?? formatQty(item.quantity)}
                  aria-label={t.qty}
                  className="w-14 bg-transparent text-center text-xs font-semibold outline-none"
                  onChange={(e) => {
                    const raw = e.target.value.replace(",", ".");
                    if (!/^\d*\.?\d*$/.test(raw)) return;
                    setQtyDrafts((prev) => ({ ...prev, [item.productId]: raw }));
                    if (raw === "" || raw === "." || raw.endsWith(".")) return;
                    const v = Number(raw);
                    if (!Number.isFinite(v) || v <= 0) return;
                    const max = Number(item.stockQuantity);
                    onSetQty(item.productId, Math.round(Math.min(max, v) * 1000) / 1000);
                  }}
                  onBlur={() => {
                    const raw = (qtyDrafts[item.productId] ?? String(item.quantity)).trim();
                    const v = Number(raw);
                    const minQ = Number(item.minOrderQuantity);
                    const max = Number(item.stockQuantity);
                    if (!raw || !Number.isFinite(v) || v <= 0) {
                      setQtyDrafts((prev) => { const n = { ...prev }; delete n[item.productId]; return n; });
                      onSetQty(item.productId, minQ > 0 ? minQ : 1);
                      return;
                    }
                    const clamped = Math.round(Math.min(max, Math.max(minQ > 0 ? minQ : 0.001, v)) * 1000) / 1000;
                    setQtyDrafts((prev) => { const n = { ...prev }; delete n[item.productId]; return n; });
                    onSetQty(item.productId, clamped);
                  }}
                  onFocus={(e) => e.target.select()}
                />
                <button
                  type="button"
                  aria-label="Increase"
                  disabled={Math.round((item.quantity + (Number(item.minOrderQuantity) > 0 && Number(item.minOrderQuantity) < 1 ? Number(item.minOrderQuantity) : 1)) * 1000) / 1000 > Number(item.stockQuantity)}
                  className="flex size-7 items-center justify-center rounded hover:bg-black/5 disabled:opacity-40"
                  onClick={() => {
                    const minQ = Number(item.minOrderQuantity);
                    const step = minQ > 0 && minQ < 1 ? minQ : 1;
                    setQtyDrafts((prev) => { const n = { ...prev }; delete n[item.productId]; return n; });
                    onSetQty(item.productId, Math.round(Math.min(Number(item.stockQuantity), item.quantity + step) * 1000) / 1000);
                  }}
                >
                  <Plus className="size-3.5" />
                </button>
              </div>
              <span className="min-w-16 text-right text-sm font-semibold">{formatEtb(item.lineTotal)}</span>
              <button
                type="button"
                aria-label="Remove"
                className="text-red-700/75 hover:text-red-700"
                onClick={() => { setQtyDrafts((prev) => { const n = { ...prev }; delete n[item.productId]; return n; }); onSetQty(item.productId, 0); }}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          </div>
        ))}
        {quote.data?.issues.map((iss) => (
          <p key={iss.productId} role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
            {iss.reason}
          </p>
        ))}
      </Card>

      <Card className="flex flex-col gap-3">
        <p className="text-sm font-semibold">{t.fulfillment}</p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setFulfillment("DELIVERY")}
            className={`flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition ${
              fulfillment === "DELIVERY" ? "border-leaf bg-leaf/8" : "border-black/15 bg-white"
            }`}
          >
            <Truck className="size-4 text-leaf" aria-hidden />
            <span className="text-sm font-semibold">{t.delivery}</span>
            <span className="text-xs text-ink/65">{t.deliveryHint}</span>
          </button>
          <button
            type="button"
            onClick={() => setFulfillment("PICKUP")}
            className={`flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition ${
              fulfillment === "PICKUP" ? "border-leaf bg-leaf/8" : "border-black/15 bg-white"
            }`}
          >
            <Store className="size-4 text-leaf" aria-hidden />
            <span className="text-sm font-semibold">{t.pickup}</span>
            <span className="text-xs text-ink/65">{t.pickupHint}</span>
          </button>
        </div>

        {fulfillment === "DELIVERY" && (
          <div className="flex flex-col gap-3 pt-1">
            {(addresses.data?.length ?? 0) > 0 && (
              <div className="flex flex-col gap-2">
                <p className="text-xs font-medium text-ink/75">{t.savedAddresses}</p>
                {addresses.data!.map((addr) => (
                  <label
                    key={addr.id}
                    className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm ${
                      selectedAddressId === addr.id ? "border-leaf bg-leaf/5" : "border-black/12"
                    }`}
                  >
                    <input
                      type="radio"
                      name="savedAddress"
                      checked={selectedAddressId === addr.id}
                      onChange={() => setSelectedAddressId(addr.id)}
                      className="mt-1 accent-leaf"
                    />
                    <div className="flex-1">
                      <p className="font-medium">
                        {addr.building.name}
                        {addr.block ? ` (${addr.block.name})` : ""} — Fl {addr.floor}, Apt {addr.apartment}
                      </p>
                      <p className="text-xs text-ink/65">
                        {addr.phone} • {formatEtb(addr.building.deliveryFee)}
                      </p>
                    </div>
                  </label>
                ))}
                <label
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border p-2.5 text-sm ${
                    selectedAddressId === "NEW" ? "border-leaf bg-leaf/5" : "border-black/12"
                  }`}
                >
                  <input
                    type="radio"
                    name="savedAddress"
                    checked={selectedAddressId === "NEW"}
                    onChange={() => setSelectedAddressId("NEW")}
                    className="accent-leaf"
                  />
                  <span>{t.useNewAddress}</span>
                </label>
              </div>
            )}

            {selectedAddressId === "NEW" && (
              <div className="flex flex-col gap-2.5">
                <label className="flex flex-col gap-1 text-xs font-medium">
                  {t.building}
                  <Select
                    value={buildingId}
                    onChange={(e) => {
                      setBuildingId(e.target.value);
                      setBlockId("");
                    }}
                  >
                    <option value="">{t.selectBuilding}</option>
                    {deliveryBuildings.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({Number(b.deliveryFee) === 0 ? t.free : formatEtb(b.deliveryFee)})
                      </option>
                    ))}
                  </Select>
                </label>

                {selectedBuilding && selectedBuilding.blocks.length > 0 && (
                  <label className="flex flex-col gap-1 text-xs font-medium">
                    {t.block}
                    <Select value={blockId} onChange={(e) => setBlockId(e.target.value)}>
                      <option value="">{t.selectBlock}</option>
                      {selectedBuilding.blocks.map((bl) => (
                        <option key={bl.id} value={bl.id}>
                          {bl.name}
                        </option>
                      ))}
                    </Select>
                  </label>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1 text-xs font-medium">
                    {t.floor}
                    <Input value={floor} onChange={(e) => setFloor(e.target.value)} placeholder="e.g. 3" />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium">
                    {t.apartmentNo}
                    <Input value={apartment} onChange={(e) => setApartment(e.target.value)} placeholder="e.g. 304" />
                  </label>
                </div>

                <label className="flex flex-col gap-1 text-xs font-medium">
                  {t.contactPhone}
                  <Input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="09..."
                  />
                </label>

                <label className="flex flex-col gap-1 text-xs font-medium">
                  {t.instructions}
                  <Input value={instructions} onChange={(e) => setInstructions(e.target.value)} />
                </label>

                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={saveAddress}
                    onChange={(e) => setSaveAddress(e.target.checked)}
                    className="accent-leaf"
                  />
                  {t.saveAddress}
                </label>
              </div>
            )}

            {settings?.scheduledDeliveryEnabled && settings.deliverySlots.length > 0 && (
              <label className="flex flex-col gap-1 text-xs font-medium">
                {t.deliverySlot}
                <Select value={scheduledSlot} onChange={(e) => setScheduledSlot(e.target.value)}>
                  <option value="">ASAP</option>
                  {settings.deliverySlots.map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </Select>
              </label>
            )}
          </div>
        )}
      </Card>

      <Card className="flex flex-col gap-3">
        <p className="text-sm font-semibold">{t.paymentMethod}</p>
        <div className="flex flex-col gap-2">
          {(paymentMethods.data ?? []).map((m) => (
            <label
              key={m.id}
              className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-2.5 text-sm ${
                paymentMethodId === m.id ? "border-leaf bg-leaf/5" : "border-black/12"
              }`}
            >
              <div className="flex items-center gap-2">
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={paymentMethodId === m.id}
                  onChange={() => setPaymentMethodId(m.id)}
                  className="accent-leaf"
                />
                <span className="font-medium">{m.name}</span>
              </div>
              {paymentMethodId === m.id && m.instructions && (
                <p className="pl-6 text-xs text-ink/70">{m.instructions}</p>
              )}
            </label>
          ))}
        </div>

        {selectedMethod?.requiresVerification && (
          <label className="flex flex-col gap-1 text-xs font-medium">
            {t.transactionRef}
            <Input
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.target.value)}
              placeholder={t.transactionRefHint}
            />
          </label>
        )}

        <label className="flex flex-col gap-1 text-xs font-medium">
          {t.orderNote}
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </Card>

      <Card className="flex flex-col gap-2">
        <div className="flex justify-between text-sm">
          <span className="text-ink/70">{t.subtotal}</span>
          <span>{formatEtb(quote.data?.subtotal ?? 0)}</span>
        </div>
        <div className="flex justify-between text-sm">
          <span className="text-ink/70">{t.deliveryFee}</span>
          <span>{Number(quote.data?.deliveryFee ?? 0) === 0 ? t.free : formatEtb(quote.data?.deliveryFee ?? 0)}</span>
        </div>
        <div className="flex justify-between border-t border-black/10 pt-2 text-base font-bold">
          <span>{t.total}</span>
          <span className="text-leaf">{formatEtb(quote.data?.total ?? 0)}</span>
        </div>

        {createOrder.isError && (
          <p role="alert" className="text-xs text-red-700">
            {createOrder.error.message}
          </p>
        )}

        {missingFields.length > 0 && (
          <p className="text-xs text-amber-800">
            {t.missingFields} {missingFields.join(", ")}
          </p>
        )}

        <Button
          type="button"
          className="mt-2 w-full"
          disabled={createOrder.isPending || !deliveryReady || hasIssues || !paymentMethodId}
          onClick={async () => {
            const r = await Swal.fire({ text: t.confirmOrderPrompt, icon: "question", showCancelButton: true, confirmButtonText: t.confirmOrder, cancelButtonText: t.cancel, confirmButtonColor: "#2f6b4f" });
            if (r.isConfirmed) createOrder.mutate();
          }}
        >
          {createOrder.isPending ? t.placingOrder : t.confirmOrder}
        </Button>
      </Card>
    </div>
  );
}
