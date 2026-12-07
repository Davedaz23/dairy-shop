"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { adminApi } from "@/lib/adminClient";
import type { PaymentMethod, PublicSettings } from "@/types/shop";

type AdminSettings = PublicSettings & { adminNotifyChatIds: string[] };
type StaffUser = {
  id: string;
  username: string;
  fullName: string;
  role: { id: string; name: string };
  telegramId: string | null;
  isActive: boolean;
};

export function SettingsStaffPanel({ canManageSettings, canManageUsers }: { canManageSettings: boolean; canManageUsers: boolean }) {
  const qc = useQueryClient();

  const [shopName, setShopName] = useState("");
  const [shopNameAm, setShopNameAm] = useState("");
  const [welcome, setWelcome] = useState("");
  const [welcomeAm, setWelcomeAm] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [hours, setHours] = useState("");
  const [slotsEnabled, setSlotsEnabled] = useState(false);
  const [slotsText, setSlotsText] = useState("");
  const [expiryDays, setExpiryDays] = useState("5");
  const [chatIdsText, setChatIdsText] = useState("");

  const [pmCode, setPmCode] = useState("");
  const [pmName, setPmName] = useState("");
  const [pmInst, setPmInst] = useState("");
  const [pmVerify, setPmVerify] = useState(true);

  const [uUsername, setUUsername] = useState("");
  const [uFullName, setUFullName] = useState("");
  const [uPassword, setUPassword] = useState("");
  const [uRoleId, setURoleId] = useState("");
  const [uTelegramId, setUTelegramId] = useState("");

  const settings = useQuery({
    queryKey: ["admin-settings"],
    enabled: canManageSettings,
    queryFn: () => adminApi<AdminSettings>("/settings/admin"),
  });

  useEffect(() => {
    if (!settings.data) return;
    const s = settings.data;
    setShopName(s.shopName);
    setShopNameAm(s.shopNameAm);
    setWelcome(s.welcomeMessage);
    setWelcomeAm(s.welcomeMessageAm);
    setPhone(s.phone);
    setAddress(s.address);
    setHours(s.workingHours);
    setSlotsEnabled(s.scheduledDeliveryEnabled);
    setSlotsText(s.deliverySlots.join("\n"));
    setExpiryDays(String(s.expiryWarningDays));
    setChatIdsText(s.adminNotifyChatIds.join(", "));
  }, [settings.data]);

  const paymentMethods = useQuery({
    queryKey: ["admin-payment-methods"],
    enabled: canManageSettings,
    queryFn: () => adminApi<PaymentMethod[]>("/payments/methods?all=1"),
  });

  const roles = useQuery({
    queryKey: ["admin-roles"],
    enabled: canManageUsers,
    queryFn: () => adminApi<Array<{ id: string; name: string }>>("/admin/users/roles"),
  });

  const users = useQuery({
    queryKey: ["admin-users"],
    enabled: canManageUsers,
    queryFn: () => adminApi<StaffUser[]>("/admin/users"),
  });

  const saveSettings = useMutation({
    mutationFn: () =>
      adminApi("/settings/admin", {
        method: "PATCH",
        body: {
          shopName: shopName.trim(),
          shopNameAm: shopNameAm.trim(),
          welcomeMessage: welcome.trim(),
          welcomeMessageAm: welcomeAm.trim(),
          phone: phone.trim(),
          address: address.trim(),
          workingHours: hours.trim(),
          scheduledDeliveryEnabled: slotsEnabled,
          deliverySlots: slotsText.split("\n").map((s) => s.trim()).filter(Boolean),
          expiryWarningDays: Number(expiryDays || 5),
          adminNotifyChatIds: chatIdsText.split(",").map((s) => s.trim()).filter(Boolean),
        },
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin-settings"] }),
  });

  const addPaymentMethod = useMutation({
    mutationFn: () =>
      adminApi("/payments/methods", {
        method: "POST",
        body: {
          code: pmCode.trim().toUpperCase(),
          name: pmName.trim(),
          requiresVerification: pmVerify,
          instructions: pmInst.trim() || null,
        },
      }),
    onSuccess: () => {
      setPmCode("");
      setPmName("");
      setPmInst("");
      void qc.invalidateQueries({ queryKey: ["admin-payment-methods"] });
    },
  });

  const toggleMethod = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      adminApi(`/payments/methods/${id}`, { method: "PATCH", body: { isActive } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin-payment-methods"] }),
  });

  const createUser = useMutation({
    mutationFn: () =>
      adminApi("/admin/users", {
        method: "POST",
        body: {
          username: uUsername.trim(),
          fullName: uFullName.trim(),
          password: uPassword,
          roleId: uRoleId || roles.data?.[0]?.id,
          telegramId: uTelegramId.trim() || null,
        },
      }),
    onSuccess: () => {
      setUUsername("");
      setUFullName("");
      setUPassword("");
      setUTelegramId("");
      void qc.invalidateQueries({ queryKey: ["admin-users"] });
    },
  });

  const toggleUser = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      adminApi(`/admin/users/${id}`, { method: "PATCH", body: { isActive } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin-users"] }),
  });

  return (
    <div className="flex flex-col gap-5">
      {canManageSettings && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="flex flex-col gap-2.5">
            <h2 className="text-sm font-semibold">Shop Settings</h2>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-0.5 text-xs">
                Shop Name (EN)
                <Input value={shopName} onChange={(e) => setShopName(e.target.value)} />
              </label>
              <label className="flex flex-col gap-0.5 text-xs">
                Shop Name (AM)
                <Input value={shopNameAm} onChange={(e) => setShopNameAm(e.target.value)} />
              </label>
            </div>
            <label className="flex flex-col gap-0.5 text-xs">
              Welcome Message (EN)
              <Input value={welcome} onChange={(e) => setWelcome(e.target.value)} />
            </label>
            <label className="flex flex-col gap-0.5 text-xs">
              Welcome Message (AM)
              <Input value={welcomeAm} onChange={(e) => setWelcomeAm(e.target.value)} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-0.5 text-xs">
                Shop Phone
                <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
              </label>
              <label className="flex flex-col gap-0.5 text-xs">
                Working Hours
                <Input value={hours} onChange={(e) => setHours(e.target.value)} />
              </label>
            </div>
            <label className="flex flex-col gap-0.5 text-xs">
              Shop Address
              <Input value={address} onChange={(e) => setAddress(e.target.value)} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-0.5 text-xs">
                Expiry Warning Days
                <Input type="number" value={expiryDays} onChange={(e) => setExpiryDays(e.target.value)} />
              </label>
              <label className="flex flex-col gap-0.5 text-xs">
                Admin Telegram Chat IDs (comma separated)
                <Input value={chatIdsText} onChange={(e) => setChatIdsText(e.target.value)} placeholder="123456789" />
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={slotsEnabled} onChange={(e) => setSlotsEnabled(e.target.checked)} className="accent-leaf" />
              Enable scheduled delivery time slots
            </label>
            {slotsEnabled && (
              <label className="flex flex-col gap-0.5 text-xs">
                Delivery Slots (one per line)
                <Textarea value={slotsText} onChange={(e) => setSlotsText(e.target.value)} />
              </label>
            )}
            {saveSettings.isSuccess && <p className="text-xs text-leaf">Settings saved.</p>}
            {saveSettings.isError && <p role="alert" className="text-xs text-red-700">{saveSettings.error.message}</p>}
            <Button type="button" disabled={saveSettings.isPending} onClick={() => saveSettings.mutate()}>
              Save Settings
            </Button>
          </Card>

          <Card className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold">Payment Methods</h2>
            {(paymentMethods.data ?? []).map((m) => (
              <div key={m.id} className="flex items-center justify-between border-b border-black/8 pb-2 text-xs">
                <div>
                  <p className="font-semibold">{m.name} ({m.code})</p>
                  <p className="text-ink/65">{m.requiresVerification ? "Manual verification" : "Instant / Cash"}</p>
                </div>
                <Button type="button" variant="outline" className="h-8 px-2.5 text-xs" onClick={() => toggleMethod.mutate({ id: m.id, isActive: !m.isActive })}>
                  {m.isActive ? "Active" : "Inactive"}
                </Button>
              </div>
            ))}
            <div className="flex flex-col gap-2 pt-2">
              <p className="text-xs font-semibold">Add Payment Method</p>
              <div className="grid grid-cols-2 gap-2">
                <Input value={pmCode} onChange={(e) => setPmCode(e.target.value)} placeholder="Code (e.g. MPESA)" />
                <Input value={pmName} onChange={(e) => setPmName(e.target.value)} placeholder="Display Name" />
              </div>
              <Input value={pmInst} onChange={(e) => setPmInst(e.target.value)} placeholder="Customer instructions (optional)" />
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={pmVerify} onChange={(e) => setPmVerify(e.target.checked)} className="accent-leaf" />
                Requires admin verification
              </label>
              <Button type="button" variant="outline" disabled={!pmCode.trim() || !pmName.trim()} onClick={() => addPaymentMethod.mutate()}>
                Add Payment Method
              </Button>
            </div>
          </Card>
        </div>
      )}

      {canManageUsers && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="flex flex-col gap-2.5">
            <h2 className="text-sm font-semibold">Add Staff Account</h2>
            <Input value={uUsername} onChange={(e) => setUUsername(e.target.value)} placeholder="Username (lowercase)" />
            <Input value={uFullName} onChange={(e) => setUFullName(e.target.value)} placeholder="Full Name" />
            <Input type="password" value={uPassword} onChange={(e) => setUPassword(e.target.value)} placeholder="Password (min 12 chars)" />
            <Select value={uRoleId || roles.data?.[0]?.id || ""} onChange={(e) => setURoleId(e.target.value)}>
              {(roles.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </Select>
            <Input value={uTelegramId} onChange={(e) => setUTelegramId(e.target.value)} placeholder="Telegram ID (alerts + admin Mini App login)" />
            {createUser.isError && <p role="alert" className="text-xs text-red-700">{createUser.error.message}</p>}
            <Button type="button" disabled={!uUsername.trim() || !uFullName.trim() || uPassword.length < 12 || createUser.isPending} onClick={() => createUser.mutate()}>
              Create Staff Account
            </Button>
          </Card>

          <Card className="flex flex-col gap-2 lg:col-span-2">
            <h2 className="text-sm font-semibold">Staff Accounts</h2>
            {(users.data ?? []).map((u) => (
              <div key={u.id} className="flex items-center justify-between border-b border-black/8 py-2 text-xs last:border-none">
                <div>
                  <p className="font-semibold">{u.fullName} ({u.username})</p>
                  <p className="text-ink/65">
                    Role: {u.role.name}
                    {u.telegramId ? ` • TG: ${u.telegramId}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={u.isActive ? "default" : "red"}>{u.isActive ? "Active" : "Disabled"}</Badge>
                  <Button type="button" variant="outline" className="h-8 px-2.5 text-xs" onClick={() => toggleUser.mutate({ id: u.id, isActive: !u.isActive })}>
                    {u.isActive ? "Disable" : "Enable"}
                  </Button>
                </div>
              </div>
            ))}
          </Card>
        </div>
      )}
    </div>
  );
}
