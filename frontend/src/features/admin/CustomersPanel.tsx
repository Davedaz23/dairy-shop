"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { adminApi } from "@/lib/adminClient";

type CustomerRow = {
  id: string;
  telegramId: string;
  firstName: string;
  lastName: string | null;
  username: string | null;
  phone: string | null;
  orderCount: number;
  addresses: Array<{
    id: string;
    floor: string;
    apartment: string;
    phone: string;
    building: { name: string };
    block: { name: string } | null;
  }>;
};

export function CustomersPanel() {
  const [search, setSearch] = useState("");
  const customers = useQuery({
    queryKey: ["admin-customers", search],
    queryFn: () => adminApi<CustomerRow[]>(`/customers${search.trim() ? `?search=${encodeURIComponent(search.trim())}` : ""}`),
  });

  return (
    <div className="flex flex-col gap-3">
      <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, username, or phone..." className="max-w-sm" />
      {customers.isPending ? (
        <p className="text-sm text-ink/70">Loading customers...</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {(customers.data ?? []).map((c) => (
            <Card key={c.id} className="flex flex-col gap-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">
                  {[c.firstName, c.lastName].filter(Boolean).join(" ")}
                  {c.username ? ` (@${c.username})` : ""}
                </span>
                <Badge>{c.orderCount} orders</Badge>
              </div>
              <p className="text-ink/70">Phone: {c.phone ?? "Not shared"}</p>
              {c.addresses.map((a) => (
                <p key={a.id} className="text-ink/70">
                  {a.building.name}
                  {a.block ? ` (${a.block.name})` : ""}, Fl {a.floor}, Apt {a.apartment} • {a.phone}
                </p>
              ))}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
