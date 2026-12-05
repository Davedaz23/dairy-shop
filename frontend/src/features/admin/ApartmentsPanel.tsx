"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { adminApi } from "@/lib/adminClient";
import { formatEtb } from "@/lib/format";
import type { ApartmentBuilding } from "@/types/shop";

export function ApartmentsPanel() {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [fee, setFee] = useState("20");
  const [blockInputs, setBlockInputs] = useState<Record<string, string>>({});
  const [feeEdits, setFeeEdits] = useState<Record<string, string>>({});

  const buildings = useQuery({
    queryKey: ["apartments-all"],
    queryFn: () => adminApi<ApartmentBuilding[]>("/apartments?all=1"),
  });

  const createBuilding = useMutation({
    mutationFn: () =>
      adminApi("/apartments", { method: "POST", body: { name: name.trim(), deliveryFee: Number(fee || 0) } }),
    onSuccess: () => {
      setName("");
      setFee("20");
      void qc.invalidateQueries({ queryKey: ["apartments-all"] });
    },
  });

  const updateBuilding = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      adminApi(`/apartments/${id}`, { method: "PATCH", body: patch }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["apartments-all"] }),
  });

  const addBlock = useMutation({
    mutationFn: ({ buildingId, blockName }: { buildingId: string; blockName: string }) =>
      adminApi(`/apartments/${buildingId}/blocks`, { method: "POST", body: { name: blockName } }),
    onSuccess: (_d, vars) => {
      setBlockInputs((prev) => ({ ...prev, [vars.buildingId]: "" }));
      void qc.invalidateQueries({ queryKey: ["apartments-all"] });
    },
  });

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="flex flex-col gap-2.5">
        <h2 className="text-sm font-semibold">Add Apartment Building</h2>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Building 01" />
        <label className="flex flex-col gap-1 text-xs">
          Delivery Fee (ETB)
          <Input type="number" step="0.01" value={fee} onChange={(e) => setFee(e.target.value)} />
        </label>
        {createBuilding.isError && <p role="alert" className="text-xs text-red-700">{createBuilding.error.message}</p>}
        <Button type="button" disabled={!name.trim() || createBuilding.isPending} onClick={() => createBuilding.mutate()}>
          Add Building
        </Button>
      </Card>

      <div className="flex flex-col gap-3 lg:col-span-2">
        {(buildings.data ?? []).map((b) => {
          const feeVal = feeEdits[b.id] ?? b.deliveryFee;
          const blockVal = blockInputs[b.id] ?? "";
          return (
            <Card key={b.id} className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{b.name}</p>
                  <p className="text-xs text-ink/65">Current fee: {formatEtb(b.deliveryFee)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-8 px-2.5 text-xs"
                    onClick={() => updateBuilding.mutate({ id: b.id, patch: { isActive: !b.isActive } })}
                  >
                    {b.isActive ? "Active" : "Inactive"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-8 px-2.5 text-xs"
                    onClick={() => updateBuilding.mutate({ id: b.id, patch: { deliveryEnabled: !b.deliveryEnabled } })}
                  >
                    {b.deliveryEnabled ? "Delivery On" : "Delivery Off"}
                  </Button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  step="0.01"
                  className="h-9 w-36 text-xs"
                  value={feeVal}
                  onChange={(e) => setFeeEdits((prev) => ({ ...prev, [b.id]: e.target.value }))}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 px-3 text-xs"
                  onClick={() => updateBuilding.mutate({ id: b.id, patch: { deliveryFee: Number(feeVal) } })}
                >
                  Update Fee
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 border-t border-black/8 pt-2">
                {b.blocks.map((bl) => (
                  <Badge key={bl.id} variant={bl.isActive ? "gray" : "red"}>{bl.name}</Badge>
                ))}
                <div className="ml-auto flex gap-1.5">
                  <Input
                    className="h-8 w-36 text-xs"
                    value={blockVal}
                    onChange={(e) => setBlockInputs((prev) => ({ ...prev, [b.id]: e.target.value }))}
                    placeholder="Add block/entrance"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="h-8 px-2.5 text-xs"
                    disabled={!blockVal.trim()}
                    onClick={() => addBlock.mutate({ buildingId: b.id, blockName: blockVal.trim() })}
                  >
                    Add
                  </Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
