"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Phone, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { dictionaries, type Language } from "@/i18n";
import { api } from "@/lib/api";
import { pickHeroImage } from "@/lib/gallery";
import type { CustomerAddress, PublicSettings } from "@/types/shop";

export function InfoTab({
  language,
  token,
  customerName,
  customerPhone,
  canRequestContact,
  onRequestContact,
  settings,
}: {
  language: Language;
  token: string;
  customerName: string;
  customerPhone: string | null;
  canRequestContact: boolean;
  onRequestContact: (cb: (shared: boolean) => void) => void;
  settings?: PublicSettings;
}) {
  const t = dictionaries[language];
  const qc = useQueryClient();
  const [phoneSent, setPhoneSent] = useState(false);

  const addresses = useQuery({
    queryKey: ["customer-addresses", token],
    queryFn: () => api<CustomerAddress[]>("/customers/addresses", { token }),
  });

  const removeAddress = useMutation({
    mutationFn: (id: string) => api(`/customers/addresses/${id}`, { method: "DELETE", token }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customer-addresses"] }),
  });

  return (
    <div className="flex flex-col gap-4">
      <Card className="relative overflow-hidden border-0 p-0 text-white shadow-lg">
        <img src={pickHeroImage(customerName)} alt="" aria-hidden className="h-36 w-full object-cover" />
        <div className="absolute inset-0 bg-linear-to-tr from-leaf/95 via-leaf/70 to-leaf/10" />
        <div className="absolute inset-0 flex flex-col justify-end gap-1.5 p-4">
          <p className="text-lg font-bold">{customerName}</p>
          {customerPhone ? (
            <p className="flex items-center gap-1.5 text-sm text-white/90">
              <Phone className="size-4" aria-hidden />
              {t.phone}: {customerPhone}
            </p>
          ) : phoneSent ? (
            <p role="status" className="text-sm text-white/90">
              {t.phoneSent}
            </p>
          ) : canRequestContact ? (
            <Button
              type="button"
              className="w-fit bg-white text-leaf"
              onClick={() => onRequestContact((shared) => setPhoneSent(shared))}
            >
              {t.sharePhone}
            </Button>
          ) : null}
        </div>
      </Card>

      <Card className="flex flex-col gap-2.5">
        <p className="flex items-center gap-1.5 text-sm font-semibold">
          <MapPin className="size-4 text-leaf" aria-hidden />
          {t.savedAddresses}
        </p>
        {!addresses.data || addresses.data.length === 0 ? (
          <p className="text-xs text-ink/60">{t.noAddresses}</p>
        ) : (
          addresses.data.map((a) => (
            <div key={a.id} className="flex items-start justify-between gap-2 border-t border-black/8 pt-2 text-xs">
              <div>
                <p className="font-medium">
                  {a.building.name}
                  {a.block ? ` (${a.block.name})` : ""} — Fl {a.floor}, Apt {a.apartment}
                </p>
                <p className="text-ink/65">{a.phone}</p>
              </div>
              <button
                type="button"
                aria-label={t.deleteAddress}
                className="text-red-700/80 hover:text-red-700"
                onClick={() => removeAddress.mutate(a.id)}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))
        )}
      </Card>

      {settings && (
        <Card className="flex flex-col gap-1.5 text-sm">
          <p className="font-semibold">{t.shopInfo}</p>
          <p className="text-ink/80">{language === "am" ? settings.shopNameAm : settings.shopName}</p>
          {settings.address && (
            <p className="text-xs text-ink/70">
              {t.address}: {settings.address}
            </p>
          )}
          {settings.phone && (
            <p className="text-xs text-ink/70">
              {t.phone}: {settings.phone}
            </p>
          )}
          {settings.workingHours && (
            <p className="text-xs text-ink/70">
              {t.hours}: {settings.workingHours}
            </p>
          )}
        </Card>
      )}
    </div>
  );
}
