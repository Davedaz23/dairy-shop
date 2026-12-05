"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImagePlus, Milk } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { adminApi, adminUpload } from "@/lib/adminClient";
import { formatEtb, formatQty } from "@/lib/format";
import type { Category, Product, ProductUnit } from "@/types/shop";

async function resizeImageToJpeg(file: File, maxSize = 640): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Image conversion failed"))), "image/jpeg", 0.82);
  });
}

export function CatalogPanel() {
  const qc = useQueryClient();
  const [subTab, setSubTab] = useState<"products" | "categories" | "units">("products");

  const [catName, setCatName] = useState("");
  const [catNameAm, setCatNameAm] = useState("");
  const [unitName, setUnitName] = useState("");
  const [unitSymbol, setUnitSymbol] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [pName, setPName] = useState("");
  const [pNameAm, setPNameAm] = useState("");
  const [pDesc, setPDesc] = useState("");
  const [pCatId, setPCatId] = useState("");
  const [pUnitId, setPUnitId] = useState("");
  const [pUnitSize, setPUnitSize] = useState("1");
  const [pPrice, setPPrice] = useState("");
  const [pMinQty, setPMinQty] = useState("1");
  const [pLowStock, setPLowStock] = useState("5");
  const [pInitialStock, setPInitialStock] = useState("0");
  const [pBatchNo, setPBatchNo] = useState("");
  const [pExpiry, setPExpiry] = useState("");
  const [pTracksBatches, setPTracksBatches] = useState(false);
  const [pFeatured, setPFeatured] = useState(false);
  const [pAvailable, setPAvailable] = useState(true);
  const [pActive, setPActive] = useState(true);

  const categories = useQuery({
    queryKey: ["admin-categories"],
    queryFn: () => adminApi<Category[]>("/categories?all=1"),
  });
  const units = useQuery({
    queryKey: ["admin-units"],
    queryFn: () => adminApi<ProductUnit[]>("/units"),
  });
  const products = useQuery({
    queryKey: ["admin-products"],
    queryFn: () => adminApi<Product[]>("/products?all=1"),
  });

  const resetProductForm = () => {
    setEditingId(null);
    setPName("");
    setPNameAm("");
    setPDesc("");
    setPUnitSize("1");
    setPPrice("");
    setPMinQty("1");
    setPLowStock("5");
    setPInitialStock("0");
    setPBatchNo("");
    setPExpiry("");
    setPTracksBatches(false);
    setPFeatured(false);
    setPAvailable(true);
    setPActive(true);
  };

  const createCategory = useMutation({
    mutationFn: () =>
      adminApi("/categories", {
        method: "POST",
        body: { name: catName.trim(), nameAm: catNameAm.trim() || null },
      }),
    onSuccess: () => {
      setCatName("");
      setCatNameAm("");
      void qc.invalidateQueries({ queryKey: ["admin-categories"] });
    },
  });

  const toggleCategory = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      adminApi(`/categories/${id}`, { method: "PATCH", body: { isActive } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin-categories"] }),
  });

  const createUnit = useMutation({
    mutationFn: () =>
      adminApi("/units", { method: "POST", body: { name: unitName.trim(), symbol: unitSymbol.trim() } }),
    onSuccess: () => {
      setUnitName("");
      setUnitSymbol("");
      void qc.invalidateQueries({ queryKey: ["admin-units"] });
    },
  });

  const saveProduct = useMutation({
    mutationFn: () => {
      const catId = pCatId || categories.data?.[0]?.id;
      const unitId = pUnitId || units.data?.[0]?.id;
      if (!catId || !unitId) throw new Error("Create a category and select a unit first");

      if (editingId) {
        return adminApi(`/products/${editingId}`, {
          method: "PATCH",
          body: {
            categoryId: catId,
            unitId,
            unitSize: Number(pUnitSize),
            name: pName.trim(),
            nameAm: pNameAm.trim() || null,
            description: pDesc.trim() || null,
            price: Number(pPrice),
            minOrderQuantity: Number(pMinQty),
            lowStockThreshold: Number(pLowStock),
            tracksBatches: pTracksBatches,
            isFeatured: pFeatured,
            isAvailable: pAvailable,
            isActive: pActive,
          },
        });
      }

      const initQty = Number(pInitialStock || 0);
      return adminApi("/products", {
        method: "POST",
        body: {
          categoryId: catId,
          unitId,
          unitSize: Number(pUnitSize),
          name: pName.trim(),
          nameAm: pNameAm.trim() || null,
          description: pDesc.trim() || null,
          price: Number(pPrice),
          minOrderQuantity: Number(pMinQty),
          lowStockThreshold: Number(pLowStock),
          tracksBatches: pTracksBatches,
          isFeatured: pFeatured,
          isAvailable: pAvailable,
          isActive: pActive,
          ...(initQty > 0
            ? {
                initialStock: initQty,
                ...(pBatchNo.trim() ? { batchNumber: pBatchNo.trim() } : {}),
                ...(pExpiry ? { expiryDate: pExpiry } : {}),
              }
            : {}),
        },
      });
    },
    onSuccess: () => {
      resetProductForm();
      void qc.invalidateQueries({ queryKey: ["admin-products"] });
      void qc.invalidateQueries({ queryKey: ["admin-inventory"] });
    },
  });

  const uploadImage = useMutation({
    mutationFn: async ({ id, file }: { id: string; file: File }) => {
      const blob = await resizeImageToJpeg(file);
      return adminUpload(`/products/${id}/image`, blob);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin-products"] }),
  });

  const startEdit = (p: Product) => {
    setEditingId(p.id);
    setPName(p.name);
    setPNameAm(p.nameAm ?? "");
    setPDesc(p.description ?? "");
    setPCatId(p.categoryId);
    setPUnitId(p.unitId);
    setPUnitSize(p.unitSize);
    setPPrice(p.price);
    setPMinQty(p.minOrderQuantity);
    setPLowStock(p.lowStockThreshold);
    setPTracksBatches(p.tracksBatches);
    setPFeatured(p.isFeatured);
    setPAvailable(p.isAvailable);
    setPActive(p.isActive);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        {(["products", "categories", "units"] as const).map((t) => (
          <Button
            key={t}
            type="button"
            variant={subTab === t ? "default" : "outline"}
            className="h-9 px-3 text-xs capitalize"
            onClick={() => setSubTab(t)}
          >
            {t}
          </Button>
        ))}
      </div>

      {subTab === "categories" && (
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold">Add Category</h2>
            <Input value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="Category name (e.g. Yogurt)" />
            <Input value={catNameAm} onChange={(e) => setCatNameAm(e.target.value)} placeholder="Amharic name (optional)" />
            {createCategory.isError && <p role="alert" className="text-xs text-red-700">{createCategory.error.message}</p>}
            <Button type="button" disabled={!catName.trim() || createCategory.isPending} onClick={() => createCategory.mutate()}>
              Add Category
            </Button>
          </Card>

          <Card className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">Categories</h2>
            {(categories.data ?? []).map((c) => (
              <div key={c.id} className="flex items-center justify-between border-b border-black/8 py-2 text-sm last:border-none">
                <span>
                  {c.name} {c.nameAm ? `(${c.nameAm})` : ""}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  className="h-8 px-2.5 text-xs"
                  onClick={() => toggleCategory.mutate({ id: c.id, isActive: !c.isActive })}
                >
                  {c.isActive ? "Active" : "Inactive"}
                </Button>
              </div>
            ))}
          </Card>
        </div>
      )}

      {subTab === "units" && (
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold">Add Custom Unit</h2>
            <Input value={unitName} onChange={(e) => setUnitName(e.target.value)} placeholder="Unit name (e.g. Jerrycan)" />
            <Input value={unitSymbol} onChange={(e) => setUnitSymbol(e.target.value)} placeholder="Symbol (e.g. jcn)" />
            <Button type="button" disabled={!unitName.trim() || !unitSymbol.trim() || createUnit.isPending} onClick={() => createUnit.mutate()}>
              Add Unit
            </Button>
          </Card>
          <Card className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">Units</h2>
            <div className="flex flex-wrap gap-2">
              {(units.data ?? []).map((u) => (
                <Badge key={u.id} variant="gray">{u.name} ({u.symbol})</Badge>
              ))}
            </div>
          </Card>
        </div>
      )}

      {subTab === "products" && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="flex flex-col gap-2.5">
            <h2 className="text-sm font-semibold">{editingId ? "Edit Product" : "New Product"}</h2>
            <Select value={pCatId || categories.data?.[0]?.id || ""} onChange={(e) => setPCatId(e.target.value)}>
              {(categories.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
            <Input value={pName} onChange={(e) => setPName(e.target.value)} placeholder="Product name" />
            <Input value={pNameAm} onChange={(e) => setPNameAm(e.target.value)} placeholder="Amharic name (optional)" />
            <Input value={pDesc} onChange={(e) => setPDesc(e.target.value)} placeholder="Short description (optional)" />
            <div className="grid grid-cols-2 gap-2">
              <Select value={pUnitId || units.data?.[0]?.id || ""} onChange={(e) => setPUnitId(e.target.value)}>
                {(units.data ?? []).map((u) => (
                  <option key={u.id} value={u.id}>{u.name} ({u.symbol})</option>
                ))}
              </Select>
              <Input type="number" step="0.001" value={pUnitSize} onChange={(e) => setPUnitSize(e.target.value)} placeholder="Unit size" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="flex flex-col gap-0.5 text-xs">
                Price (ETB)
                <Input type="number" step="0.01" value={pPrice} onChange={(e) => setPPrice(e.target.value)} />
              </label>
              <label className="flex flex-col gap-0.5 text-xs">
                Min Qty
                <Input type="number" step="0.001" value={pMinQty} onChange={(e) => setPMinQty(e.target.value)} />
              </label>
              <label className="flex flex-col gap-0.5 text-xs">
                Low Alert
                <Input type="number" step="0.001" value={pLowStock} onChange={(e) => setPLowStock(e.target.value)} />
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={pTracksBatches} onChange={(e) => setPTracksBatches(e.target.checked)} className="accent-leaf" />
              Track expiry batches (FEFO)
            </label>
            {!editingId && (
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-0.5 text-xs">
                  Initial Stock
                  <Input type="number" step="0.001" value={pInitialStock} onChange={(e) => setPInitialStock(e.target.value)} />
                </label>
                {pTracksBatches && (
                  <>
                    <label className="flex flex-col gap-0.5 text-xs">
                      Batch #
                      <Input value={pBatchNo} onChange={(e) => setPBatchNo(e.target.value)} />
                    </label>
                    <label className="col-span-2 flex flex-col gap-0.5 text-xs">
                      Expiry Date
                      <Input type="date" value={pExpiry} onChange={(e) => setPExpiry(e.target.value)} />
                    </label>
                  </>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-3 text-xs">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={pActive} onChange={(e) => setPActive(e.target.checked)} className="accent-leaf" />
                Active
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={pAvailable} onChange={(e) => setPAvailable(e.target.checked)} className="accent-leaf" />
                Available
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={pFeatured} onChange={(e) => setPFeatured(e.target.checked)} className="accent-leaf" />
                Featured
              </label>
            </div>
            {saveProduct.isError && <p role="alert" className="text-xs text-red-700">{saveProduct.error.message}</p>}
            <div className="flex gap-2">
              <Button type="button" className="flex-1" disabled={!pName.trim() || !pPrice || saveProduct.isPending} onClick={() => saveProduct.mutate()}>
                {editingId ? "Save Changes" : "Create Product"}
              </Button>
              {editingId && (
                <Button type="button" variant="outline" onClick={resetProductForm}>Cancel</Button>
              )}
            </div>
          </Card>

          <div className="flex flex-col gap-2.5 lg:col-span-2">
            {(products.data ?? []).map((p) => (
              <Card key={p.id} className="flex items-center justify-between gap-3 p-3">
                <div className="flex items-center gap-3">
                  <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-cream">
                    {p.imageUrl ? <img src={p.imageUrl} alt={p.name} className="h-full w-full object-cover" /> : <Milk className="size-6 text-leaf/50" />}
                  </div>
                  <div>
                    <p className="text-sm font-semibold">
                      {p.name} <span className="text-xs font-normal text-ink/60">({p.category.name})</span>
                    </p>
                    <p className="text-xs text-ink/70">
                      {formatEtb(p.price)} / {formatQty(p.unitSize)} {p.unit.symbol} • Stock: {formatQty(p.stockQuantity)}
                    </p>
                    <div className="mt-1 flex gap-1.5">
                      {!p.isActive && <Badge variant="red">Inactive</Badge>}
                      {!p.isAvailable && <Badge variant="amber">Unavailable</Badge>}
                      {p.isFeatured && <Badge variant="default">Featured</Badge>}
                      {p.tracksBatches && <Badge variant="gray">FEFO</Badge>}
                    </div>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <Button type="button" variant="outline" className="h-8 px-2.5 text-xs" onClick={() => startEdit(p)}>
                    Edit
                  </Button>
                  <label className="inline-flex cursor-pointer items-center gap-1 text-xs text-leaf underline">
                    <ImagePlus className="size-3.5" aria-hidden />
                    Photo
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) uploadImage.mutate({ id: p.id, file });
                      }}
                    />
                  </label>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
