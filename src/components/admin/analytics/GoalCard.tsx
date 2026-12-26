import { useCallback, useEffect, useState, type FormEvent } from "react";
import { differenceInCalendarDays, endOfMonth, format, startOfMonth } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { formatRWF } from "@/lib/reportAggregations";
import { summarizeSales } from "@/lib/salesReport";
import { loadSales } from "@/lib/salesReportData";
import { CHART, Panel } from "./shared";

// Newer than the generated Supabase types.
const goals = () => (supabase.from as any)("sales_goals");

/** This month's sales goal for the whole business. Hidden until the sales_goals database update has been run. */
export function GoalCard() {
  const [now] = useState(() => new Date());
  const month = format(startOfMonth(now), "yyyy-MM-dd");
  const [state, setState] = useState<{ goal: number | null; sales: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await goals().select("amount").eq("month", month).maybeSingle();
    if (error) return;
    const period = { from: startOfMonth(now), to: endOfMonth(now) };
    try {
      const sales = summarizeSales(await loadSales(period), period, () => null).salesTotal;
      setState({ goal: data ? Number(data.amount) : null, sales });
    } catch (e) {
      console.error("Could not load the sales goal", e);
    }
  }, [month, now]);
  useEffect(() => { load(); }, [load]);

  if (!state) return null;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const value = Math.round(Number(amount.replace(/[,\s]/g, "")));
    if (!(value > 0)) { toast({ title: "Enter the goal as a number", variant: "destructive" }); return; }
    setSaving(true);
    const { error } = await goals().upsert({ month, amount: value, updated_at: new Date().toISOString() });
    setSaving(false);
    if (error) { toast({ title: "Goal not saved", description: error.message, variant: "destructive" }); return; }
    setState({ ...state, goal: value });
    setEditing(false);
  };

  const { goal, sales } = state;
  const daysLeft = differenceInCalendarDays(endOfMonth(now), now) + 1;
  const missing = Math.max(0, (goal ?? 0) - sales);
  const percent = goal ? Math.floor((sales / goal) * 100) : 0;
  const monthName = format(now, "MMMM");

  return (
    <Panel
      title={goal ? `${monthName} goal: ${formatRWF(goal)}` : `${monthName} goal`}
      action={!editing && (
        <Button variant="link" size="sm" className="h-auto p-0" onClick={() => { setAmount(goal ? String(goal) : ""); setEditing(true); }}>
          {goal ? "Change" : "Set a goal"}
        </Button>
      )}
    >
      {editing ? (
        <form onSubmit={save} className="flex flex-wrap gap-2 pt-1">
          <Input autoFocus inputMode="numeric" aria-label={`Sales goal for ${monthName} in RWF`} placeholder="8,000,000" value={amount}
            onChange={(e) => setAmount(e.target.value)} className="h-9 min-w-0 flex-1" />
          <Button type="submit" size="sm" disabled={saving}>Save</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
        </form>
      ) : goal ? (
        <>
          <div role="progressbar" aria-label={`${monthName} goal`} aria-valuenow={Math.min(100, percent)} aria-valuemin={0} aria-valuemax={100}
            className="mb-2 mt-1 h-3 overflow-hidden rounded-full bg-muted">
            <div className="h-full" style={{ width: `${Math.min(100, percent)}%`, backgroundColor: CHART.inStore }} />
          </div>
          <p className="text-xs text-muted-foreground">
            {missing === 0
              ? `Reached: ${formatRWF(sales)} sold, ${percent}% of the goal.`
              : `${percent}% reached. ${formatRWF(Math.ceil(missing / daysLeft))} a day needed ${daysLeft === 1 ? "today, the last day" : `for the ${daysLeft} days left, today included`}.`}
          </p>
        </>
      ) : <p className="text-sm text-muted-foreground">{formatRWF(sales)} sold so far this month, all branches.</p>}
    </Panel>
  );
}
