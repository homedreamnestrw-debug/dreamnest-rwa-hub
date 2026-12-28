import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { loadStaffNames } from "@/lib/staffNames";
import { STOCK_QUERY, type StockBranch } from "@/lib/stock";
import { cancelMove, lineName, receiveMove, type StockTransfer } from "@/lib/stockMoves";
import { cn } from "@/lib/utils";
import { ChipButton } from "./ChipButton";
import { NumberBox } from "./NumberBox";

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The moves that wait for somebody to confirm them, above the stock list. */
export function MovesOnTheWay({ transfers, branches }: { transfers: StockTransfer[]; branches: StockBranch[] }) {
  const { isBranchLocked, assignedLocationId } = useAuth();
  const cache = useQueryClient();
  const { data: names = {} } = useQuery({ queryKey: ["staff-names"], queryFn: loadStaffNames, staleTime: 5 * 60_000 });
  const [confirming, setConfirming] = useState<StockTransfer | null>(null);
  const [busy, setBusy] = useState(false);
  const nameAt = (id: string) => branches.find((b) => b.id === id)?.name ?? "a closed branch";
  const mine = (id: string) => !isBranchLocked || id === assignedLocationId;

  const cancel = async (t: StockTransfer) => {
    if (!window.confirm(`Cancel this move? Everything goes back to ${nameAt(t.from_location_id)}.`)) return;
    setBusy(true);
    const { error } = await cancelMove(t.id);
    setBusy(false);
    cache.invalidateQueries({ queryKey: STOCK_QUERY });
    toast(error ? { title: "Move not cancelled", description: error, variant: "destructive" } : { title: "Move cancelled", description: `Everything is back in ${nameAt(t.from_location_id)}.` });
  };

  return (
    <section aria-label="On the way" className="rounded-lg border bg-card">
      <h2 className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold"><Truck className="h-4 w-4" /> On the way between branches</h2>
      <ul className="divide-y">
        {transfers.map((t) => {
          const old = Date.now() - new Date(t.sent_at).getTime() > 86_400_000;
          return (
            <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1 basis-60">
                <p className="font-medium">{nameAt(t.from_location_id)} → {nameAt(t.to_location_id)}</p>
                <p>{t.stock_transfer_lines.map((l) => `${l.quantity} ${lineName(l)}`).join(", ") || "Nothing left in this move"}</p>
                <p className={cn("text-xs", old ? "font-semibold text-destructive" : "text-muted-foreground")}>{[t.sent_by ? names[t.sent_by] ?? "Staff" : null, when.format(new Date(t.sent_at))].filter(Boolean).join(", ")}</p>
              </div>
              <div className="flex gap-2">
                {(mine(t.from_location_id) || mine(t.to_location_id)) && <Button variant="ghost" size="sm" disabled={busy} onClick={() => cancel(t)}>Cancel</Button>}
                {mine(t.to_location_id) && <Button size="sm" disabled={busy} onClick={() => setConfirming(t)}>Confirm arrival</Button>}
              </div>
            </li>
          );
        })}
      </ul>
      {confirming && <ConfirmMove transfer={confirming} from={nameAt(confirming.from_location_id)} to={nameAt(confirming.to_location_id)} onClose={() => setConfirming(null)} />}
    </section>
  );
}

function ConfirmMove({ transfer: t, from, to, onClose }: { transfer: StockTransfer; from: string; to: string; onClose: () => void }) {
  const cache = useQueryClient();
  const [arrived, setArrived] = useState<Record<string, number>>(() => Object.fromEntries(t.stock_transfer_lines.map((l) => [l.id, l.quantity])));
  const [lost, setLost] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const missing = t.stock_transfer_lines.reduce((s, l) => s + l.quantity - arrived[l.id], 0);
  const pieces = Object.values(arrived).reduce((a, b) => a + b, 0);

  const save = async () => {
    setSaving(true);
    const { error } = await receiveMove(t.id, t.stock_transfer_lines.map((l) => ({ line_id: l.id, quantity: arrived[l.id] })), missing > 0 && lost === true);
    setSaving(false);
    cache.invalidateQueries({ queryKey: STOCK_QUERY });
    if (error) return void toast({ title: "Not confirmed", description: error, variant: "destructive" });
    toast({ title: `${pieces} arrived in ${to}`, description: missing ? `${missing} ${lost ? "written off as lost" : `back in ${from}`}` : undefined });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-md grid-cols-1 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>What arrived in {to}?</DialogTitle>
          <DialogDescription>From {from}. Count the pieces and correct the numbers.</DialogDescription>
        </DialogHeader>
        <ul className="divide-y rounded-lg border">
          {t.stock_transfer_lines.map((l) => (
            <li key={l.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1"><span className="block font-medium leading-snug">{lineName(l)}</span><span className="block text-xs text-muted-foreground">{l.quantity} sent</span></span>
              <NumberBox label={`Arrived ${lineName(l)}`} value={arrived[l.id]} max={l.quantity} onChange={(n) => setArrived({ ...arrived, [l.id]: n })} />
            </li>
          ))}
        </ul>
        {missing > 0 && (
          <div className="space-y-2">
            <Label>{missing} missing. Where {missing === 1 ? "is it" : "are they"}?</Label>
            <div className="flex flex-wrap gap-2">
              <ChipButton on={lost === false} onClick={() => setLost(false)}>Still in {from}</ChipButton>
              <ChipButton on={lost === true} onClick={() => setLost(true)}>Lost</ChipButton>
            </div>
          </div>
        )}
        <Button className="h-11 w-full" disabled={saving || (missing > 0 && lost === null)} onClick={save}>{saving ? "Saving..." : pieces ? `Add ${pieces} to ${to}` : "Nothing arrived"}</Button>
      </DialogContent>
    </Dialog>
  );
}
