import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { DrawerExpenseDialog } from "@/components/admin/expenses/DrawerExpenseDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { loadExpense } from "@/lib/drawerExpenses";
import type { Expense } from "@/lib/expenses";
import { COUNTER_METHODS, formatRF, methodLabel, posTable, toAmount } from "@/lib/pos";

interface DaySummary {
  period_start: string;
  opening_cash: number;
  sales_count: number;
  sales_total: number;
  still_owed: number;
  cash_in: number;
  sales: Record<string, number>;
  credit_payments: Record<string, number>;
  refunds: Record<string, number>;
  /** Money given back for returned goods. Missing until the database update for returns has been run. */
  returns?: Record<string, number>;
  /** eGift Cards sold at this counter. Missing until their database update has been run. */
  egift?: Record<string, number>;
  egift_count?: number;
  /** Cash expenses since the last closing. Missing until the drawer expenses database update has been run. */
  expenses?: { id: string; amount: number; what: string; at: string; by: string | null }[];
  expenses_total?: number;
  expenses_count?: number;
}

interface Closing {
  id: string;
  closed_at: string;
  expected_cash: number;
  counted_cash: number;
  difference: number;
  note: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locationId: string;
  locationName: string;
  heldCount: number;
}

const kigaliDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Kigali" });

const differenceLabel = (n: number) => (n === 0 ? "Correct" : n > 0 ? `${formatRF(n)} too much` : `${formatRF(-n)} missing`);

export function CloseDayDialog({ open, onOpenChange, locationId, locationName, heldCount }: Props) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ opening: "", out: "", counted: "", left: "", note: "" });
  const [saving, setSaving] = useState(false);
  const [expense, setExpense] = useState<Expense | "new" | null>(null);
  const enabled = open && !!locationId;

  const { data: day, isError, isFetching, refetch } = useQuery({
    queryKey: ["pos-day-summary", locationId],
    enabled,
    staleTime: 0,
    queryFn: async (): Promise<DaySummary> => {
      const { data, error } = await (supabase.rpc as any)("pos_day_summary", { p_location: locationId });
      if (error) throw error;
      return data;
    },
  });
  const { data: history = [] } = useQuery({
    queryKey: ["pos-day-closings", locationId],
    enabled,
    queryFn: async (): Promise<Closing[]> => {
      const { data, error } = await posTable("pos_day_closings")
        .select("id, closed_at, expected_cash, counted_cash, difference, note")
        .eq("location_id", locationId).order("closed_at", { ascending: false }).limit(7);
      if (error) throw error;
      return data ?? [];
    },
  });

  // Cash left at the last closing is what the drawer starts with.
  useEffect(() => {
    if (open) setForm({ opening: day ? String(day.opening_cash) : "", out: "", counted: "", left: "", note: "" });
  }, [open, locationId, day?.opening_cash]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const counted = toAmount(form.counted);
  const left = form.left === "" ? counted : toAmount(form.left);
  const spent = Number(day?.expenses_total ?? 0);
  const others = (day?.expenses_count ?? 0) - (day?.expenses?.length ?? 0);
  const expected = toAmount(form.opening) + Number(day?.cash_in ?? 0) - spent - toAmount(form.out);
  const difference = counted - expected;
  const needsNote = (toAmount(form.out) > 0 || (form.counted !== "" && difference !== 0)) && !form.note.trim();

  const close = async () => {
    setSaving(true);
    const { data, error } = await (supabase.rpc as any)("close_pos_day", {
      p_location: locationId, p_opening_cash: toAmount(form.opening), p_cash_out: toAmount(form.out),
      p_counted_cash: counted, p_cash_left: left, p_note: form.note.trim() || null,
    });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    const saved = Array.isArray(data) ? data[0] : data;
    toast.success(`Day closed. Cash: ${differenceLabel(Number(saved?.difference ?? difference)).toLowerCase()}`, { position: "top-center" });
    void queryClient.invalidateQueries({ queryKey: ["pos-day-summary"] });
    void queryClient.invalidateQueries({ queryKey: ["pos-day-closings"] });
    onOpenChange(false);
  };

  const change = async (id: string) => {
    try { setExpense(await loadExpense(id)); } catch (e) { toast.error((e as { message?: string }).message ?? "Could not open this expense"); }
  };

  const money = (label: string, value: number, strong = false) => (
    <div className={`flex justify-between ${strong ? "font-semibold" : ""}`}><span className={strong ? "" : "text-muted-foreground"}>{label}</span><span className="tabular-nums">{formatRF(value)}</span></div>
  );
  const field = (key: "opening" | "out" | "counted" | "left", label: string, placeholder = "0") => (
    <div className="space-y-1">
      <Label htmlFor={`close-${key}`} className="text-xs">{label}</Label>
      <Input id={`close-${key}`} type="number" inputMode="numeric" min={0} placeholder={placeholder} value={form[key]} onChange={set(key)} className="tabular-nums" />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-1rem)] max-w-lg overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-left">Close the day</DialogTitle>
          <DialogDescription className="text-left">
            {locationName}{day ? `, since ${kigaliDateTime(day.period_start)}` : ""}
          </DialogDescription>
        </DialogHeader>
        {isError ? (
          <div className="py-6 text-center text-sm"><p>Could not load the figures.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => refetch()}>Try again</Button></div>
        ) : !day ? <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin" /> : (
          <div className="space-y-4">
            <div className="space-y-1 rounded-md bg-muted/50 p-3 text-sm">
              {money(`${day.sales_count} sale${day.sales_count === 1 ? "" : "s"}`, Number(day.sales_total), true)}
              {COUNTER_METHODS.filter((m) => day.sales[m]).map((m) => <div key={m}>{money(`Paid by ${methodLabel(m)}`, Number(day.sales[m]))}</div>)}
              {COUNTER_METHODS.filter((m) => day.credit_payments[m]).map((m) => <div key={m}>{money(`Credit and invoices paid, ${methodLabel(m)}`, Number(day.credit_payments[m]))}</div>)}
              {!!day.egift_count && COUNTER_METHODS.filter((m) => day.egift?.[m]).map((m) => <div key={m}>{money(`eGift Cards sold, ${methodLabel(m)}`, Number(day.egift![m]))}</div>)}
              {Object.entries(day.refunds).map(([m, amount]) => <div key={m}>{money(`Earlier sales and cards cancelled, ${methodLabel(m)}`, -Number(amount))}</div>)}
              {Object.entries(day.returns ?? {}).map(([m, amount]) => <div key={m}>{money(`Given back for returns, ${methodLabel(m)}`, -Number(amount))}</div>)}
              {Number(day.still_owed) > 0 && money("Still owed on credit", Number(day.still_owed))}
            </div>
            {heldCount > 0 && <p className="text-xs text-muted-foreground">{heldCount} sale{heldCount === 1 ? " is" : "s are"} still on hold and not counted.</p>}
            <div className="grid grid-cols-2 gap-3">
              {field("opening", "Cash in the drawer at the start")}
              {field("out", day.returns ? "Other cash taken out (bank)" : day.expenses ? "Other cash taken out (refunds, bank)" : "Cash taken out (expenses, refunds)")}
            </div>
            {day.expenses && (
              <div className="space-y-1 rounded-md border p-3 text-sm">
                {money("Cash expenses", spent ? -spent : 0, true)}
                {day.expenses.map((e) => (
                  <button key={e.id} type="button" className="flex w-full justify-between gap-3 py-1 text-left" onClick={() => change(e.id)}>
                    <span className="min-w-0"><span className="block underline underline-offset-4">{e.what}</span><span className="block text-xs text-muted-foreground">{e.by ? `Added by ${e.by}, ` : ""}{kigaliDateTime(e.at)}</span></span>
                    <span className="shrink-0 tabular-nums">{formatRF(-Number(e.amount))}</span>
                  </button>
                ))}
                {others > 0 && money(`${others} added by others`, -(spent - day.expenses.reduce((sum, e) => sum + Number(e.amount), 0)))}
                <Button variant="outline" size="sm" className="mt-1 w-full" onClick={() => setExpense("new")}>Add a cash expense</Button>
              </div>
            )}
            <div className="rounded-md border p-3 text-sm">{money("Cash that should be in the drawer", expected, true)}</div>
            <div className="grid grid-cols-2 gap-3">
              {field("counted", "Cash you counted", "Count and type it")}
              {field("left", "Cash left for tomorrow", form.counted === "" ? "All of it" : String(counted))}
            </div>
            {form.counted !== "" && (
              <p className={`rounded-md px-3 py-2 text-sm font-semibold ${difference === 0 ? "bg-green-100 text-green-900" : "bg-destructive/10 text-destructive"}`}>{differenceLabel(difference)}</p>
            )}
            <div className="space-y-1">
              <Label htmlFor="close-note" className="text-xs">Note{needsNote ? " (say what the cash was for, or why it differs)" : ""}</Label>
              <Input id="close-note" maxLength={500} value={form.note} onChange={set("note")} />
            </div>
            {left > counted && form.counted !== "" && <p className="text-xs text-destructive">You cannot leave more cash than you counted.</p>}
            <Button className="h-11 w-full" onClick={close} disabled={saving || isFetching || form.counted === "" || needsNote || left > counted}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Close the day"}
            </Button>
            {history.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">Last closings</p>
                <div className="divide-y text-xs">
                  {history.map((c) => (
                    <div key={c.id} className="flex flex-wrap justify-between gap-x-3 py-1.5">
                      <span>{kigaliDateTime(c.closed_at)}</span>
                      <span className="tabular-nums text-muted-foreground">Counted {formatRF(Number(c.counted_cash))}</span>
                      <span className={Number(c.difference) === 0 ? "text-green-700" : "text-destructive"}>{differenceLabel(Number(c.difference))}</span>
                      {c.note && <span className="w-full text-muted-foreground">{c.note}</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        {expense && (
          <DrawerExpenseDialog key={expense === "new" ? "new" : expense.id} expense={expense === "new" ? null : expense}
            locationId={locationId} locationName={locationName} onClose={() => setExpense(null)} />
        )}
      </DialogContent>
    </Dialog>
  );
}
