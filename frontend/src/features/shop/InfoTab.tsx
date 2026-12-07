"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Swal from "sweetalert2";
import { MapPin, Phone, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { dictionaries, type Language } from "@/i18n";
import { api } from "@/lib/api";
import { pickHeroImage } from "@/lib/gallery";
import type { ApartmentBuilding, CustomerAddress, PublicSettings } from "@/types/shop";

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
  const [showAdd, setShowAdd] = useState(false);
  const [buildingId, setBuildingId] = useState("");
  const [blockId, setBlockId] = useState("");
  const [floor, setFloor] = useState("");
  const [apartment, setApartment] = useState("");
  const [addrPhone, setAddrPhone] = useState(customerPhone ?? "");
  const [instructions, setInstructions] = useState("");

  const addresses = useQuery({
    queryKey: ["customer-addresses", token],
    queryFn: () => api<CustomerAddress[]>("/customers/addresses", { token }),
  });
  const buildings = useQuery({
    queryKey: ["apartments"],
    queryFn: () => api<ApartmentBuilding[]>("/apartments"),
    enabled: showAdd,
  });

  const selectedBuilding = buildings.data?.find((b) => b.id === buildingId);
  const deliveryBuildings = (buildings.data ?? []).filter((b) => b.deliveryEnabled);

  const removeAddress = useMutation({
    mutationFn: (id: string) => api(`/customers/addresses/${id}`, { method: "DELETE", token }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customer-addresses"] }),
  });

  const addAddress = useMutation({
    mutationFn: () =>
      api<CustomerAddress>("/customers/addresses", {
        method: "POST",
        token,
        body: {
          buildingId,
          blockId: blockId || null,
          floor: floor.trim(),
          apartment: apartment.trim(),
          phone: addrPhone.trim(),
          instructions: instructions.trim() || null,
        },
      }),
    onSuccess: () => {
      setShowAdd(false);
      setBuildingId("");
      setBlockId("");
      setFloor("");
      setApartment("");
      setInstructions("");
      void qc.invalidateQueries({ queryKey: ["customer-addresses"] });
    },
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
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <MapPin className="size-4 text-leaf" aria-hidden />
            {t.savedAddresses}
          </p>
          <Button type="button" variant="outline" className="h-8 px-2.5 text-xs" onClick={() => { setShowAdd((v) => !v); setAddrPhone(customerPhone ?? ""); }}>
            <Plus className="size-3.5" aria-hidden />
            {t.addAddress}
          </Button>
        </div>

        {showAdd && (
          <div className="flex flex-col gap-2 rounded-lg border border-black/10 bg-cream/40 p-2.5">
            <label className="flex flex-col gap-1 text-xs font-medium">
              {t.building}
              <Select value={buildingId} onChange={(e) => { setBuildingId(e.target.value); setBlockId(""); }}>
                <option value="">{t.selectBuilding}</option>
                {deliveryBuildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </label>
            {selectedBuilding && selectedBuilding.blocks.length > 0 && (
              <label className="flex flex-col gap-1 text-xs font-medium">
                {t.block}
                <Select value={blockId} onChange={(e) => setBlockId(e.target.value)}>
                  <option value="">{t.selectBlock}</option>
                  {selectedBuilding.blocks.map((bl) => <option key={bl.id} value={bl.id}>{bl.name}</option>)}
                </Select>
              </label>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-xs font-medium">{t.floor}<Input value={floor} onChange={(e) => setFloor(e.target.value)} /></label>
              <label className="flex flex-col gap-1 text-xs font-medium">{t.apartmentNo}<Input value={apartment} onChange={(e) => setApartment(e.target.value)} /></label>
            </div>
            <label className="flex flex-col gap-1 text-xs font-medium">{t.contactPhone}<Input type="tel" value={addrPhone} onChange={(e) => setAddrPhone(e.target.value)} placeholder="09..." /></label>
            <label className="flex flex-col gap-1 text-xs font-medium">{t.instructions}<Input value={instructions} onChange={(e) => setInstructions(e.target.value)} /></label>
            {addAddress.isError && <p role="alert" className="text-xs text-red-700">{addAddress.error.message}</p>}
            <div className="flex gap-2">
              <Button type="button" className="h-9 text-xs" disabled={addAddress.isPending || !buildingId || !floor.trim() || !apartment.trim() || addrPhone.trim().length < 7} onClick={() => addAddress.mutate()}>{t.save}</Button>
              <Button type="button" variant="outline" className="h-9 text-xs" onClick={() => setShowAdd(false)}>{t.cancel}</Button>
            </div>
          </div>
        )}

        {!addresses.data || addresses.data.length === 0 ? (
          <p className="text-xs text-ink/60">{t.noAddresses}</p>
        ) : (
          addresses.data.map((a) => (
            <div key={a.id} className="flex items-start justify-between gap-2 border-t border-black/8 pt-2 text-xs">
              <div>
                <p className="font-medium">
                  {a.building.name}
                  {a.block ? ` (${a.block.name})` : ""} - Fl {a.floor}, Apt {a.apartment}
                </p>
                <p className="text-ink/65">{a.phone}</p>
              </div>
              <button
                type="button"
                aria-label={t.deleteAddress}
                className="text-red-700/80 hover:text-red-700"
                disabled={removeAddress.isPending}
                onClick={async () => {
                  const r = await Swal.fire({ text: t.confirmDeleteAddress, icon: "warning", showCancelButton: true, confirmButtonText: t.deleteAddress, cancelButtonText: t.cancel, confirmButtonColor: "#2f6b4f" });
                  if (r.isConfirmed) removeAddress.mutate(a.id);
                }}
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
