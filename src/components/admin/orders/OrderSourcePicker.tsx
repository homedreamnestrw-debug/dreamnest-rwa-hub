import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { toast } from "sonner";

export const ORDER_SOURCES = [
  { value: "walk_in", label: "Walk-in" },
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
  { value: "whatsapp", label: "WhatsApp / Phone" },
  { value: "referral", label: "Referral" },
  { value: "website", label: "Website" },
  { value: "other", label: "Other" },
] as const;

export const sourceLabel = (v?: string | null) => ORDER_SOURCES.find((s) => s.value === v)?.label ?? "Not set";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  orderId: string | null;
  orderTotal: number;
  customerId?: string | null;
  initialSource?: string | null;
  initialReferrer?: { user_id: string; full_name: string | null } | null;
  onSaved?: () => void;
}

export function OrderSourceDialog({ open, onOpenChange, orderId, orderTotal, customerId, initialSource, initialReferrer, onSaved }: Props) {
  const [source, setSource] = useState<string>(initialSource || "walk_in");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ user_id: string; full_name: string | null; phone: string | null }[]>([]);
  const [referrer, setReferrer] = useState(initialReferrer ?? null);
  const [settings, setSettings] = useState<{ enabled: boolean; pct: number }>({ enabled: true, pct: 1 });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSource(initialSource || "walk_in");
    setReferrer(initialReferrer ?? null);
    setQ("");
    supabase.from("business_settings").select("referral_points_enabled, referral_points_percent").limit(1).maybeSingle()
      .then(({ data }: any) => data && setSettings({ enabled: data.referral_points_enabled, pct: Number(data.referral_points_percent) }));
  }, [open, initialSource, initialReferrer]);

  useEffect(() => {
    if (source !== "referral" || q.trim().length < 2) { setResults([]); return; }
    const t = setTimeout(async () => {
      const term = q.trim().replace(/[,%()]/g, "");
      const { data } = await supabase.from("profiles").select("user_id, full_name, phone")
        .or(`full_name.ilike.%${term}%,phone.ilike.%${term}%`).limit(8);
      setResults((data || []).filter((r) => r.user_id !== customerId));
    }, 250);
    return () => clearTimeout(t);
  }, [q, source, customerId]);

  const points = settings.enabled ? Math.floor((orderTotal * settings.pct) / 100) : 0;

  const save = async () => {
    if (!orderId) return;
    if (source === "referral" && !referrer) { toast.error("Pick who referred this customer"); return; }
    setSaving(true);
    const { data, error } = await (supabase.rpc as any)("set_order_source", {
      p_order_id: orderId, p_source: source, p_referrer: source === "referral" ? referrer!.user_id : null,
    });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(data > 0 ? `Source saved • ${data} pts to ${referrer?.full_name ?? "referrer"}` : "Order source saved");
    onSaved?.();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-left">How did this customer find us?</DialogTitle>
          <DialogDescription>Tap a source. You can change it later from the order.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          {ORDER_SOURCES.map((s) => (
            <Button key={s.value} type="button" variant={source === s.value ? "default" : "outline"} className="h-12" onClick={() => setSource(s.value)}>
              {s.label}
            </Button>
          ))}
        </div>
        {source === "referral" && (
          <div className="space-y-2">
            {referrer ? (
              <div className="flex items-center justify-between rounded-md border p-2 text-sm">
                <span>Referred by <strong>{referrer.full_name || "Customer"}</strong></span>
                <Button size="sm" variant="ghost" onClick={() => setReferrer(null)}>Change</Button>
              </div>
            ) : (
              <>
                <Input autoFocus placeholder="Search referrer by name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {results.map((r) => (
                    <button key={r.user_id} type="button" className="w-full rounded-md border p-2 text-left text-sm hover:bg-muted"
                      onClick={() => setReferrer({ user_id: r.user_id, full_name: r.full_name })}>
                      {r.full_name || "Customer"} <span className="text-muted-foreground">{r.phone}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            <p className="text-xs text-muted-foreground">
              {settings.enabled ? `Referrer earns ${points.toLocaleString()} pts (${settings.pct}% of order).` : "Referral points are turned off in Settings."}
            </p>
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Skip</Button>
          <Button onClick={save} disabled={saving}>{saving ? "Saving..." : "Save"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
