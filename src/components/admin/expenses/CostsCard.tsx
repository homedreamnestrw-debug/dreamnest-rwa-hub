import { useState, type FormEvent } from "react";
import { Empty, Panel } from "@/components/admin/analytics/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { budgetRows, EXPENSE_CATEGORIES, oldDeviceBudgets, saveBudgets, type Budgets } from "@/lib/expenses";
import { formatInt } from "@/lib/reportAggregations";
import { cn } from "@/lib/utils";

/** Running costs per category, next to the monthly budgets when the period is one month of the whole business. */
export function CostsCard({ spent, budgets, onBudgets, comparable, branch }: {
  spent: { category: string; amount: number }[];
  /** Null until the database update has been run. */
  budgets: Budgets | null;
  onBudgets: (b: Budgets) => void;
  comparable: boolean;
  branch: boolean;
}) {
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [saving, setSaving] = useState(false);
  const rows = budgetRows(spent, comparable && budgets ? budgets : {});
  const max = Math.max(1, ...rows.map((r) => r.spent));
  const hasBudgets = !!budgets && Object.keys(budgets).length > 0;

  const edit = () => {
    const start = hasBudgets ? budgets! : oldDeviceBudgets();
    setDraft(Object.fromEntries(Object.entries(start).map(([c, n]) => [c, formatInt(n)])));
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const next = Object.fromEntries(Object.entries(draft!).map(([c, text]) => [c, Number(text.replace(/\D/g, ""))] as const).filter(([, n]) => n > 0));
    setSaving(true);
    try {
      await saveBudgets(next, budgets!);
      onBudgets(next);
      setDraft(null);
    } catch (e) {
      toast({ title: "Budgets not saved", description: (e as { message?: string }).message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const note = draft ? "RWF per month, for all branches together. Leave a line empty for no budget."
    : !hasBudgets || comparable ? "RWF" : branch ? "Budgets are for all branches together" : "Budgets are per month. Choose this month or last month to compare";
  return (
    <Panel title={draft ? "Monthly budgets" : "Costs by category"} note={note}
      action={budgets && !draft && <Button variant="link" size="sm" className="h-auto p-0" onClick={edit}>{hasBudgets ? "Change budgets" : "Set budgets"}</Button>}>
      {draft ? (
        <form onSubmit={save} className="space-y-2">
          {[...new Set([...EXPENSE_CATEGORIES, ...Object.keys(draft)])].map((c) => (
            <label key={c} className="flex items-center justify-between gap-3 text-sm">
              {c}
              <Input inputMode="numeric" placeholder="No budget" value={draft[c] ?? ""} className="h-9 w-36 text-right tabular-nums"
                onChange={(e) => { const digits = e.target.value.replace(/\D/g, "").slice(0, 12); setDraft({ ...draft, [c]: digits ? formatInt(Number(digits)) : "" }); }} />
            </label>
          ))}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" size="sm" onClick={() => setDraft(null)}>Cancel</Button>
            <Button type="submit" size="sm" disabled={saving}>Save budgets</Button>
          </div>
        </form>
      ) : rows.length === 0 ? <Empty>No costs in this period</Empty> : (
        <ul className="space-y-3 pt-1">
          {rows.map((r) => {
            const over = r.budget !== null && r.spent > r.budget;
            const share = r.budget !== null ? r.spent / r.budget : r.spent / max;
            return (
              <li key={r.category} className="text-sm">
                <div className="flex justify-between gap-3">
                  <span className="font-medium">{r.category}</span>
                  <span className="tabular-nums">{formatInt(r.spent)}{r.budget !== null && <span className="text-muted-foreground"> of {formatInt(r.budget)}</span>}</span>
                </div>
                {/* A line without a budget has no end to fill up to, so it gets no track. */}
                <div className={cn("mt-1 h-2 overflow-hidden rounded-full", r.budget !== null && "bg-muted")}>
                  <div className={cn("h-full rounded-full", over ? "bg-destructive" : "bg-primary/70")} style={{ width: `${Math.min(1, share) * 100}%` }} />
                </div>
                {over && <p className="mt-0.5 text-xs font-medium text-destructive">{formatInt(r.spent - r.budget!)} over the budget</p>}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
