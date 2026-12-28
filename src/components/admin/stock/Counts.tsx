import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { loadStaffNames } from "@/lib/staffNames";
import { buildStockGroups, loadStock, STOCK_QUERY } from "@/lib/stock";
import { countResult, linesToCount, startCount, useStockCounts, type StockCount } from "@/lib/stockCounts";
import { ChipButton } from "./ChipButton";
import { CountSheet, Differences } from "./CountSheet";
import { LoadState } from "./LoadState";

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const differ = (n: number) => (n === 0 ? "everything matched" : `${n} difference${n === 1 ? "" : "s"}`);

/** Shelf counts: the open ones to go on with, a new one, and what earlier ones found. */
export function Counts() {
  const { isBranchLocked, assignedLocationId } = useAuth();
  const counts = useStockCounts();
  const stock = useQuery({ queryKey: STOCK_QUERY, queryFn: loadStock, refetchOnMount: "always" });
  const { data: names = {} } = useQuery({ queryKey: ["staff-names"], queryFn: loadStaffNames, staleTime: 5 * 60_000 });
  const [opened, setOpened] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [looking, setLooking] = useState<StockCount | null>(null);
  const groups = useMemo(() => (stock.data ? buildStockGroups(stock.data, null) : []), [stock.data]);

  const problem = counts.problem ?? (stock.error ? "The stock could not be loaded." : null);
  if (!counts.data || !stock.data) {
    return <LoadState loading={!problem} problem={problem} retry={() => { counts.refetch(); stock.refetch(); }} />;
  }
  const branchName = (id: string) => stock.data.branches.find((b) => b.id === id)?.name ?? "Closed branch";
  const mine = (c: StockCount) => !isBranchLocked || c.location_id === assignedLocationId;
  const person = (id: string | null) => (id ? names[id] ?? "Staff" : null);
  const count = counts.data.open.find((c) => c.id === opened);
  if (count) {
    return <CountSheet key={count.id} count={count} lines={linesToCount(groups, count)} branch={branchName(count.location_id)} refresh={counts.refresh} refreshStock={counts.refreshStock} onClose={() => setOpened(null)} />;
  }

  const open = counts.data.open.filter(mine);
  const done = counts.data.done.filter(mine);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">Count a shelf, and the stock is corrected where it differs. You can keep selling while you count.</p>
        <Button className="w-full sm:w-auto" onClick={() => setStarting(true)}><Plus className="mr-2 h-4 w-4" /> New count</Button>
      </div>
      {open.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Not finished</h2>
          <ul className="divide-y rounded-lg border bg-card">
            {open.map((c) => (
              <li key={c.id} className="flex items-center gap-4 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{c.title}, {branchName(c.location_id)}</p>
                  <p className="text-xs text-muted-foreground">{[`${c.stock_count_lines.length} of ${linesToCount(groups, c).length} counted`, person(c.started_by), when.format(new Date(c.started_at))].filter(Boolean).join(" · ")}</p>
                </div>
                <Button size="sm" onClick={() => setOpened(c.id)}>Go on</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Earlier counts</h2>
        {done.length === 0 ? <p className="rounded-lg border bg-card py-12 text-center text-muted-foreground">No finished counts yet.</p> : (
          <ul className="divide-y rounded-lg border bg-card">
            {done.map((c) => {
              const r = countResult(c.stock_count_lines);
              return (
                <li key={c.id}>
                  <button type="button" className="flex w-full items-center gap-4 px-4 py-3 text-left" onClick={() => setLooking(c)}>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{c.title}, {branchName(c.location_id)}</span>
                      <span className="block text-xs text-muted-foreground">{[`${r.counted} counted, ${differ(r.differences)}`, person(c.finished_by), when.format(new Date(c.finished_at!))].filter(Boolean).join(" · ")}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {looking && (
        <Dialog open onOpenChange={(o) => !o && setLooking(null)}>
          <DialogContent className="max-h-[90dvh] max-w-md grid-cols-1 overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{looking.title}, {branchName(looking.location_id)}</DialogTitle>
              <DialogDescription>{[person(looking.finished_by), when.format(new Date(looking.finished_at!))].filter(Boolean).join(", ")}</DialogDescription>
            </DialogHeader>
            <Differences lines={looking.stock_count_lines} />
          </DialogContent>
        </Dialog>
      )}
      {starting && (
        <NewCount branches={stock.data.branches.filter((b) => !isBranchLocked || b.id === assignedLocationId)} onClose={() => setStarting(false)}
          onStarted={async (id) => { await counts.refresh(); setStarting(false); setOpened(id); }} />
      )}
    </div>
  );
}

function NewCount({ branches, onStarted, onClose }: { branches: { id: string; name: string }[]; onStarted: (id: string) => Promise<void>; onClose: () => void }) {
  const [branch, setBranch] = useState(branches.length === 1 ? branches[0].id : "");
  const [category, setCategory] = useState("all");
  const [saving, setSaving] = useState(false);
  const { data: categories = [] } = useQuery({
    queryKey: ["stock-count-categories"],
    queryFn: async () => {
      const { data, error } = await supabase.from("categories").select("id, name").order("name");
      if (error) throw error;
      return data;
    },
  });
  const start = async () => {
    setSaving(true);
    const { data, error } = await startCount(branch, category === "all" ? null : category);
    if (error || !data) toast({ title: "Count not started", description: error ?? undefined, variant: "destructive" });
    else await onStarted(data);
    setSaving(false);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md grid-cols-1">
        <DialogHeader>
          <DialogTitle>New count</DialogTitle>
          <DialogDescription>One category at a time is easier to finish.</DialogDescription>
        </DialogHeader>
        {branches.length > 1 && (
          <div className="space-y-2">
            <Label>Where?</Label>
            <div className="flex flex-wrap gap-2">{branches.map((b) => <ChipButton key={b.id} on={b.id === branch} onClick={() => setBranch(b.id)}>{b.name}</ChipButton>)}</div>
          </div>
        )}
        <div className="space-y-2">
          <Label>What?</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="h-11" aria-label="What to count"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Everything</SelectItem>
              {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Button className="h-11 w-full" disabled={!branch || saving} onClick={start}>{saving ? "Starting..." : branch ? "Start counting" : "Choose the branch"}</Button>
      </DialogContent>
    </Dialog>
  );
}
