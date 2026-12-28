import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { filterGroups, STOCK_QUERY, type StockBranch, type StockGroup, type StockLine } from "@/lib/stock";
import { ChipButton } from "./ChipButton";
import { QuantityStepper } from "./QuantityStepper";

const nameOf = (l: StockLine) => (l.option ? `${l.product.name}, ${l.option.variant_name}` : l.product.name);

export function MoveStockDialog({ groups, branches, start, startTo, onClose }: {
  groups: StockGroup[]; branches: StockBranch[]; start: StockLine | null; startTo?: string; onClose: () => void;
}) {
  const { isBranchLocked, assignedLocationId } = useAuth();
  const cache = useQueryClient();
  /** The branch with the most of it, leaving out the one it goes to. */
  const fullest = (l: StockLine | null, not?: string) =>
    [...branches].filter((b) => b.id !== not).sort((a, b) => (l?.at[b.id] ?? 0) - (l?.at[a.id] ?? 0))[0]?.id ?? "";
  const other = (id: string) => branches.find((b) => b.id !== id)?.id ?? "";

  const [line, setLine] = useState(start);
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState(() => fullest(start, startTo));
  const [to, setTo] = useState(() => startTo ?? other(fullest(start)));
  const [amount, setAmount] = useState(1);
  const [saving, setSaving] = useState(false);

  const found = useMemo(() => (search.trim() ? filterGroups(groups, search, new Set()).flatMap((g) => g.lines).filter((l) => l.total > 0).slice(0, 20) : []), [groups, search]);
  const here = line?.at[from] ?? 0;
  // Someone tied to one branch moves stock out of it or into it.
  const allowed = !isBranchLocked || from === assignedLocationId || to === assignedLocationId;

  const choose = (l: StockLine) => { setLine(l); const f = fullest(l); setFrom(f); setTo(other(f)); setAmount(1); };
  const chooseFrom = (id: string) => { setFrom(id); if (id === to) setTo(from); setAmount(1); };
  const chooseTo = (id: string) => { setTo(id); if (id === from) setFrom(to); setAmount(1); };

  const save = async () => {
    if (!line) return;
    setSaving(true);
    const where = { p_from_location: from, p_to_location: to, p_quantity: amount };
    const { error } = line.option
      ? await supabase.rpc("transfer_variant_stock", { p_variant_id: line.option.id, ...where })
      : await supabase.rpc("transfer_stock", { p_product_id: line.product.id, ...where });
    setSaving(false);
    cache.invalidateQueries({ queryKey: STOCK_QUERY });
    if (error) return void toast({ title: "Stock not moved", description: error.message, variant: "destructive" });
    toast({ title: `${amount} moved to ${branches.find((b) => b.id === to)?.name}`, description: nameOf(line) });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-md grid-cols-1 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Move stock</DialogTitle>
          <DialogDescription>{line ? nameOf(line) : "From one branch to another."}</DialogDescription>
        </DialogHeader>
        {!line ? (
          <div className="space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input autoFocus aria-label="Product to move" placeholder="Search product, option or SKU" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
            </div>
            {search.trim() && !found.length && <p className="text-sm text-muted-foreground">Nothing in stock matches.</p>}
            <ul className="divide-y">
              {found.map((l) => (
                <li key={l.key}>
                  <button type="button" className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-sm" onClick={() => choose(l)}>
                    <span>{nameOf(l)}</span><span className="font-semibold tabular-nums">{l.total}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="space-y-4">
            {([["From", from, chooseFrom], ["To", to, chooseTo]] as const).map(([title, value, set]) => (
              <div key={title} className="space-y-2">
                <Label>{title}</Label>
                <div className="flex flex-wrap gap-2" role="group" aria-label={title}>
                  {branches.map((b) => <ChipButton key={b.id} on={b.id === value} onClick={() => set(b.id)}>{b.name} ({line.at[b.id] ?? 0})</ChipButton>)}
                </div>
              </div>
            ))}
            <div className="space-y-2">
              <Label>How many?</Label>
              <QuantityStepper label="Quantity to move" value={amount} min={0} max={Math.max(here, 0)} onChange={setAmount} />
            </div>
            {!allowed && <p className="text-sm text-destructive">You can only move stock from or to your own branch.</p>}
            {here <= 0 && <p className="text-sm text-destructive">There is none in this branch to move.</p>}
            <Button className="h-11 w-full" disabled={saving || !allowed || amount < 1 || amount > here} onClick={save}>{saving ? "Moving..." : `Move ${amount}`}</Button>
            {!start && <Button variant="ghost" className="w-full" onClick={() => setLine(null)}>Choose another product</Button>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
