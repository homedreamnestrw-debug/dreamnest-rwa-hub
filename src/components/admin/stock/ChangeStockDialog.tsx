import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { loadStaffNames } from "@/lib/staffNames";
import { changeStock, STOCK_CAUSES, STOCK_QUERY, type StockBranch, type StockLine, type StockMove } from "@/lib/stock";
import { ChipButton } from "./ChipButton";
import { MoveRow } from "./MoveRow";
import { QuantityStepper } from "./QuantityStepper";

export function ChangeStockDialog({ line, branches, startAt, onMove, onClose }: {
  line: StockLine; branches: StockBranch[]; startAt: string | null; onMove?: () => void; onClose: () => void;
}) {
  const cache = useQueryClient();
  const [branch, setBranch] = useState(branches.find((b) => b.id === startAt)?.id ?? branches[0]?.id ?? "");
  const [cause, setCause] = useState(STOCK_CAUSES[0]);
  const here = line.at[branch] ?? 0;
  const [amount, setAmount] = useState(1);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const branchName = branches.find((b) => b.id === branch)?.name ?? "";

  const { data: recent } = useQuery({
    queryKey: ["stock-moves-of", line.key],
    refetchOnMount: "always",
    queryFn: async () => {
      let query = supabase.from("stock_movements").select("*, stock_locations(name)").eq("product_id", line.product.id);
      if (line.option) query = query.eq("variant_id", line.option.id);
      const [moves, names] = await Promise.all([query.order("created_at", { ascending: false }).limit(5), loadStaffNames()]);
      if (moves.error) throw moves.error;
      return { moves: moves.data as unknown as (StockMove & { stock_locations: { name: string } | null })[], names };
    },
  });

  const after = cause.effect === "set" ? amount : cause.effect === "in" ? here + amount : here - amount;
  const pick = (next: typeof cause, at = here) => {
    setCause(next);
    // A count starts from what the system says; the other causes from one piece.
    setAmount(next.effect === "set" ? at : cause.effect === "set" ? 1 : amount);
  };

  const save = async () => {
    setSaving(true);
    const { quantity, error } = await changeStock({
      productId: line.product.id, variantId: line.option?.id, locationId: branch, cause: cause.key, note,
      ...(cause.effect === "set" ? { counted: amount } : { change: cause.effect === "in" ? amount : -amount }),
    });
    setSaving(false);
    // Refresh in both cases: a refusal usually means that the stock moved meanwhile.
    cache.invalidateQueries({ queryKey: STOCK_QUERY });
    if (error) return void toast({ title: "Stock not changed", description: error, variant: "destructive" });
    toast({ title: "Stock changed", description: `${line.product.name}${line.option ? `, ${line.option.variant_name}` : ""}: ${quantity} in ${branchName}` });
    onClose();
  };

  const nothing = after === here || after < 0;
  const button = nothing ? "Change stock" : cause.effect === "set" ? `Set to ${amount}` : cause.effect === "in" ? `Add ${amount}` : `Take ${amount} out`;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-md grid-cols-1 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{line.product.name}</DialogTitle>
          <DialogDescription>
            {line.option ? `${line.option.variant_name} · ` : ""}{branches.map((b) => `${b.name} ${line.at[b.id] ?? 0}`).join(", ")}
          </DialogDescription>
        </DialogHeader>
        {!branches.length ? <p className="text-sm text-muted-foreground">Add a branch first, in the Locations tab.</p> : (
          <div className="space-y-4">
            {branches.length > 1 && (
              <div className="space-y-2">
                <Label>Where?</Label>
                <div className="flex flex-wrap gap-2">
                  {branches.map((b) => <ChipButton key={b.id} on={b.id === branch} onClick={() => { setBranch(b.id); if (cause.effect === "set") setAmount(line.at[b.id] ?? 0); }}>{b.name}</ChipButton>)}
                </div>
              </div>
            )}
            <div className="space-y-2">
              <Label>What happened?</Label>
              <div className="flex flex-wrap gap-2">
                {STOCK_CAUSES.map((c) => <ChipButton key={c.key} on={c.key === cause.key} onClick={() => pick(c)}>{c.label}</ChipButton>)}
              </div>
            </div>
            <div className="space-y-2">
              <Label>{cause.effect === "set" ? `How many are in ${branchName}?` : "How many?"}</Label>
              <QuantityStepper label="Quantity" value={amount} min={0} max={cause.effect === "out" ? Math.max(here, 0) : undefined} onChange={setAmount} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="stock-note">Note (optional)</Label>
              <Input id="stock-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
            </div>
            <p className="rounded-lg border bg-muted/40 px-3 py-2.5 text-sm"><b className="tabular-nums">{here} → {Math.max(after, 0)}</b> in {branchName}</p>
            <Button className="h-11 w-full" disabled={saving || nothing} onClick={save}>{saving ? "Saving..." : button}</Button>
            {onMove && <Button variant="outline" className="h-11 w-full" onClick={onMove}>Move to another branch</Button>}
            {!!recent?.moves.length && (
              <div>
                <Label>Last changes</Label>
                <ul className="mt-2 divide-y rounded-lg border px-3">
                  {recent.moves.map((m) => <MoveRow key={m.id} move={m} person={m.performed_by ? recent.names[m.performed_by] ?? "Staff" : null} where={m.stock_locations?.name} />)}
                </ul>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
