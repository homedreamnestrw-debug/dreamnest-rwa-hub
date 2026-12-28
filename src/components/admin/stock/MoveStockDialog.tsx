import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { filterGroups, STOCK_QUERY, type StockBranch, type StockGroup, type StockLine } from "@/lib/stock";
import { sendStock } from "@/lib/stockMoves";
import { ChipButton } from "./ChipButton";
import { NumberBox } from "./NumberBox";

const nameOf = (l: StockLine) => (l.option ? `${l.product.name}, ${l.option.variant_name}` : l.product.name);

/** Sends one or more products to another branch, where somebody confirms them. */
export function MoveStockDialog({ groups, branches, start, startTo, onClose }: {
  groups: StockGroup[]; branches: StockBranch[]; start: StockLine | null; startTo?: string; onClose: () => void;
}) {
  const { isBranchLocked, assignedLocationId } = useAuth();
  const cache = useQueryClient();
  /** The branch with the most of it, leaving out the one it goes to. */
  const fullest = (l: StockLine | null, not?: string) =>
    [...branches].filter((b) => b.id !== not).sort((a, b) => (l?.at[b.id] ?? 0) - (l?.at[a.id] ?? 0))[0]?.id ?? "";
  const other = (id: string) => branches.find((b) => b.id !== id)?.id ?? "";

  const [rows, setRows] = useState<{ line: StockLine; amount: number }[]>(start ? [{ line: start, amount: 1 }] : []);
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState(() => fullest(start, startTo));
  const [to, setTo] = useState(() => startTo ?? other(fullest(start)));
  const [arrived, setArrived] = useState(false);
  const [saving, setSaving] = useState(false);

  const here = (l: StockLine) => Math.max(0, l.at[from] ?? 0);
  const chosen = new Set(rows.map((r) => r.line.key));
  const found = useMemo(() => (search.trim() ? filterGroups(groups, search, new Set()).flatMap((g) => g.lines) : []), [groups, search])
    .filter((l) => here(l) > 0 && !chosen.has(l.key)).slice(0, 15);
  const nameAt = (id: string) => branches.find((b) => b.id === id)?.name ?? "";
  // Someone tied to one branch moves stock out of it or into it, and confirms only what comes into it.
  const allowed = !isBranchLocked || from === assignedLocationId || to === assignedLocationId;
  const canConfirm = !isBranchLocked || to === assignedLocationId;
  const pieces = rows.reduce((s, r) => s + r.amount, 0);
  const ready = allowed && rows.length > 0 && rows.every((r) => r.amount > 0 && r.amount <= here(r.line));

  const chooseFrom = (id: string) => { setFrom(id); if (id === to) setTo(from); };
  const chooseTo = (id: string) => { setTo(id); if (id === from) setFrom(to); };

  const save = async () => {
    setSaving(true);
    const { error } = await sendStock(from, to, rows.map((r) => ({ product_id: r.line.product.id, variant_id: r.line.option?.id ?? null, quantity: r.amount })), arrived && canConfirm);
    setSaving(false);
    cache.invalidateQueries({ queryKey: STOCK_QUERY });
    if (error) return void toast({ title: "Stock not moved", description: error, variant: "destructive" });
    toast(arrived && canConfirm
      ? { title: `${pieces} moved to ${nameAt(to)}` }
      : { title: `${pieces} on the way to ${nameAt(to)}`, description: "Confirm them in the Stock tab when they arrive." });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-md grid-cols-1 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Move stock</DialogTitle>
          <DialogDescription>The pieces cannot be sold until they are confirmed in the other branch.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {([["From", from, chooseFrom], ["To", to, chooseTo]] as const).map(([title, value, set]) => (
            <div key={title} className="space-y-2">
              <Label>{title}</Label>
              <div className="flex flex-wrap gap-2" role="group" aria-label={title}>
                {branches.map((b) => <ChipButton key={b.id} on={b.id === value} onClick={() => set(b.id)}>{b.name}</ChipButton>)}
              </div>
            </div>
          ))}
          <div className="space-y-2">
            <Label htmlFor="move-search">Products</Label>
            {rows.length > 0 && (
              <ul className="divide-y rounded-lg border">
                {rows.map((r) => (
                  <li key={r.line.key} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium leading-snug">{nameOf(r.line)}</span>
                      <span className={r.amount > here(r.line) ? "block text-xs font-semibold text-destructive" : "block text-xs text-muted-foreground"}>{here(r.line)} in {nameAt(from)}</span>
                    </span>
                    <NumberBox label={`Move ${nameOf(r.line)}`} value={r.amount} onChange={(amount) => setRows(rows.map((x) => (x === r ? { ...x, amount } : x)))} />
                    <button type="button" className="-mr-1 p-1 text-muted-foreground hover:text-destructive" aria-label={`Remove ${nameOf(r.line)}`} onClick={() => setRows(rows.filter((x) => x !== r))}><X className="h-4 w-4" /></button>
                  </li>
                ))}
              </ul>
            )}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="move-search" placeholder={rows.length ? "Add another product" : "Search product, option or SKU"} value={search} onChange={(e) => setSearch(e.target.value)} className="h-11 pl-10" />
            </div>
            {search.trim() && (
              <ul className="max-h-60 divide-y overflow-y-auto rounded-lg border">
                {found.map((l) => (
                  <li key={l.key}>
                    <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted" onClick={() => { setRows([...rows, { line: l, amount: 1 }]); setSearch(""); }}>
                      <span>{nameOf(l)}</span><span className="font-semibold tabular-nums">{here(l)}</span>
                    </button>
                  </li>
                ))}
                {!found.length && <li className="px-3 py-2.5 text-sm text-muted-foreground">Nothing in {nameAt(from)} matches.</li>}
              </ul>
            )}
          </div>
          {!allowed && <p className="text-sm text-destructive">You can only move stock from or to your own branch.</p>}
          {canConfirm && <label className="flex items-center gap-2 text-sm"><Checkbox checked={arrived} onCheckedChange={(v) => setArrived(v === true)} /> They are in {nameAt(to)} already</label>}
          <Button className="h-11 w-full" disabled={saving || !ready} onClick={save}>{saving ? "Saving..." : arrived && canConfirm ? `Move ${pieces}` : `Send ${pieces}`}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
