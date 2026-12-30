import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { format } from "date-fns";
import { Plus, Search, Trash2 } from "lucide-react";
import { BranchFilter, useBranchName } from "@/components/admin/BranchFilter";
import { BillDialog } from "@/components/admin/expenses/BillDialog";
import { BillsCard } from "@/components/admin/expenses/BillsCard";
import { CostsCard } from "@/components/admin/expenses/CostsCard";
import { CostsChart } from "@/components/admin/expenses/CostsChart";
import { ExpenseDialog } from "@/components/admin/expenses/ExpenseDialog";
import { ExpenseList } from "@/components/admin/expenses/ExpenseList";
import { downloadExpensePdf } from "@/components/admin/expenses/expensePdf";
import { KpiCard } from "@/components/admin/reports/KpiCard";
import { ReportToolbar } from "@/components/admin/reports/ReportToolbar";
import { useReportRange } from "@/components/admin/reports/useDateRange";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { useLocations } from "@/hooks/useLocations";
import {
  byCategory, deleteExpenses, EXPORT_COLUMNS, exportRow, isOneMonth, isStockPayment, loadBudgets, loadExpenses, loadNames, loadPayees,
  matches, total, type Budgets, type Expense, type ListFilter,
} from "@/lib/expenses";
import { useDrawerReady } from "@/lib/drawerExpenses";
import { loadBills, type Bill } from "@/lib/expenseBills";
import { downloadCSV, formatInt, formatRWF, pctDelta } from "@/lib/reportAggregations";
import { costLookup, summarizeSales, type CostLookup, type SalesData } from "@/lib/salesReport";
import { loadCatalog, loadSales } from "@/lib/salesReportData";

const PAGE = 50;
const NO_ROWS: Expense[] = [];
const running = (rows: Expense[]) => rows.filter((e) => !isStockPayment(e));

export default function Expenses() {
  const { state, setState, range, prevRange, granularity } = useReportRange("expenses-range-v2", "thisMonth", true);
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<{ now: Expense[]; before: Expense[] | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [sales, setSales] = useState<{ data: SalesData; costOf: CostLookup } | null>(null);
  // Undefined while loading, null until the database update has been run.
  const [budgets, setBudgets] = useState<Budgets | null | undefined>(undefined);
  // Null until the regular bills database update has been run.
  const [bills, setBills] = useState<Bill[] | null>(null);
  const [billForm, setBillForm] = useState<Bill | "new" | null>(null);
  const [paying, setPaying] = useState<Bill | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [payees, setPayees] = useState<string[]>([]);
  const [branch, setBranch] = useState("all");
  const [filter, setFilter] = useState<ListFilter>("all");
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Expense | "new" | null>(null);
  const [toDelete, setToDelete] = useState<Expense[]>([]);
  const request = useRef(0);
  const { data: branches = [] } = useLocations();
  const branchName = useBranchName();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const refreshCounts = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-menu-counts"] });
    void queryClient.invalidateQueries({ queryKey: ["admin-calendar"] });
  };
  const full = !!budgets;
  const drawerReady = useDrawerReady();

  // The Dashboard and the shortcuts open the form with ?new=1.
  useEffect(() => {
    if (params.get("new") !== "1") return;
    setOpen("new");
    setParams((p) => { p.delete("new"); return p; }, { replace: true });
  }, [params, setParams]);

  const load = useCallback(async () => {
    const mine = ++request.current;
    setFailed(false);
    try {
      const [now, before, saved, regular] = await Promise.all([loadExpenses(range), state.compare ? loadExpenses(prevRange) : null, loadBudgets(), loadBills()]);
      if (mine !== request.current) return;
      setData({ now, before });
      setBudgets(saved);
      setBills(regular);
      setNames(await loadNames([...new Set(now.flatMap((e) => (e.created_by ? [e.created_by] : [])))]));
    } catch (e) {
      console.error("Could not load the expenses", e);
      if (mine === request.current) setFailed(true);
    }
  }, [range, prevRange, state.compare]);
  useEffect(() => { setData(null); load(); }, [load]);

  // Sales are only needed for the profit; the expenses still show without them.
  useEffect(() => {
    let active = true;
    setSales(null);
    Promise.all([loadSales(range), loadCatalog()])
      .then(([loaded, catalog]) => { if (active) setSales({ data: loaded, costOf: costLookup(catalog.products, catalog.variants) }); })
      .catch((e) => console.error("Could not load the sales", e));
    return () => { active = false; };
  }, [range]);

  const formOpen = !!(open || paying || billForm);
  useEffect(() => { if (formOpen) loadPayees().then(setPayees).catch(() => undefined); }, [formOpen]);

  const branchId = branch === "all" ? null : branch;
  // Whatever is filtered below, the totals are for the period and branch chosen at the top.
  const rows = useMemo(() => (data?.now ?? NO_ROWS).filter((e) => !branchId || e.location_id === branchId), [data, branchId]);
  const before = useMemo(() => data?.before?.filter((e) => !branchId || e.location_id === branchId) ?? null, [data, branchId]);
  const costs = useMemo(() => running(rows), [rows]);
  const spent = useMemo(() => byCategory(rows), [rows]);
  const summary = useMemo(() => (sales ? summarizeSales(sales.data, range, sales.costOf, branchId) : null), [sales, range, branchId]);
  const list = useMemo(() => rows.filter((e) => matches(e, filter, category, search)), [rows, filter, category, search]);
  const noReceipt = rows.filter((e) => !e.receipt_url);
  const categories = [...new Set(rows.map((e) => e.category))].sort();

  // A row that is no longer in view must not stay selected, or it would be deleted unseen.
  useEffect(() => { setSelected(new Set()); setShown(PAGE); }, [range, branch, filter, category, search]);
  const chosen = list.filter((e) => selected.has(e.id));

  const saved = (date: string) => {
    setOpen(null);
    setPaying(null);
    load();
    refreshCounts();
    if (date < format(range.from, "yyyy-MM-dd") || date > format(range.to, "yyyy-MM-dd")) {
      toast({ title: "Saved, but not in this list", description: "Its day is outside the period you are looking at." });
    }
  };
  const remove = async () => {
    const gone = toDelete;
    setToDelete([]);
    try {
      await deleteExpenses(gone.map((e) => e.id));
      setOpen(null);
      toast({ title: gone.length === 1 ? "Expense deleted" : `${gone.length} expenses deleted` });
    } catch (e) {
      toast({ title: "Not deleted", description: (e as { message?: string }).message, variant: "destructive" });
    }
    setSelected(new Set());
    load();
    refreshCounts();
  };

  const fileName = `expenses-${format(range.from, "yyyy-MM-dd")}_${format(range.to, "yyyy-MM-dd")}`;
  const exportRows = () => (chosen.length ? chosen : list).map((e) => exportRow(e, branchName, names));
  const exportCsv = () =>
    downloadCSV(`${fileName}.csv`, exportRows().map((r) => Object.fromEntries(EXPORT_COLUMNS.map((c, i) => [c, r[i]]))));
  const exportPdf = () => {
    const exported = chosen.length ? chosen : list;
    const stock = total(exported.filter(isStockPayment));
    const period = `${format(range.from, "d MMM yyyy")} to ${format(range.to, "d MMM yyyy")}${branchId ? `, ${branchName(branchId)}` : ""}`;
    return downloadExpensePdf(`${fileName}.pdf`, period, [["Running costs", total(exported) - stock], ["Paid for stock", stock]], exportRows());
  };

  const profit = summary && summary.grossProfit - total(costs);
  const ready = !!data && !failed;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-serif text-2xl font-semibold">Expenses</h1>
        <Button disabled={budgets === undefined} onClick={() => setOpen("new")}><Plus className="mr-2 h-4 w-4" /> Add expense</Button>
      </div>
      <ReportToolbar state={state} onChange={setState} fromTo={range}
        onExportCsv={ready ? exportCsv : undefined} onExportPdf={ready ? exportPdf : undefined}
        rightSlot={<BranchFilter value={branch} onChange={setBranch} className="w-[160px]" />} />

      {failed ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/50 bg-destructive/5 p-4 text-sm">
          The expenses could not be loaded, so none are shown.
          <Button size="sm" variant="outline" onClick={load}>Try again</Button>
        </div>
      ) : !data ? <p className="py-16 text-center text-sm text-muted-foreground">Loading the expenses…</p> : (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <KpiCard label="Running costs" value={formatRWF(total(costs))} invertDelta
              delta={before ? pctDelta(total(costs), total(running(before))) : null}
              sub={before ? `Before: ${formatInt(total(running(before)))}` : `${costs.length} ${costs.length === 1 ? "expense" : "expenses"}`} />
            <KpiCard label="Paid for stock" value={formatRWF(total(rows) - total(costs))} sub="In profit when the goods sell" />
            <KpiCard label="Profit" value={profit === null ? "…" : formatRWF(profit)}
              sub={summary ? `${formatInt(summary.salesTotal)} sales − ${formatInt(summary.productCosts)} products − costs` : "Loading the sales"} />
            <KpiCard label="Missing receipts" value={formatInt(noReceipt.length)} sub={noReceipt.length ? `${formatRWF(total(noReceipt))}, tap to see` : "Every expense has one"}
              onClick={noReceipt.length ? () => setFilter("no-receipt") : undefined} />
          </div>
          {(branchId || !!summary?.missingCosts) && (
            <p className="text-xs text-muted-foreground">
              {branchId && "Only costs recorded for this branch, without the costs shared by all branches. "}
              {!!summary?.missingCosts && "Some sold products have no cost price, so the real profit is lower."}
            </p>
          )}

          <div className="grid items-start gap-3 lg:grid-cols-[1.4fr_1fr]">
            <div className="min-w-0 space-y-3">
              {bills && <BillsCard bills={bills} onAdd={() => setBillForm("new")} onOpen={setBillForm} onPay={setPaying} />}
              <CostsChart rows={costs} range={range} granularity={granularity} />
            </div>
            <CostsCard spent={spent} budgets={budgets ?? null} onBudgets={setBudgets} comparable={isOneMonth(range) && !branchId} branch={!!branchId} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Search expenses" placeholder="Search what, who or amount" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
            </div>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger aria-label="Category" className="w-[165px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
            <div className="flex flex-wrap gap-2">
              <ChipButton on={filter === "all"} onClick={() => setFilter("all")}>All {rows.length}</ChipButton>
              <ChipButton on={filter === "no-receipt"} onClick={() => setFilter("no-receipt")}>No receipt {noReceipt.length}</ChipButton>
              {full && <ChipButton on={filter === "cash"} onClick={() => setFilter("cash")}>Cash</ChipButton>}
              <ChipButton on={filter === "stock"} onClick={() => setFilter("stock")}>Stock payments</ChipButton>
            </div>
          </div>

          {list.length === 0 ? (
            <p className="rounded-lg border bg-card py-12 text-center text-sm text-muted-foreground">
              {rows.length ? "No expense fits this search." : "No expenses in this period."}
            </p>
          ) : (
            <>
              <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 text-sm">
                <p>{chosen.length ? `${chosen.length} selected` : `${list.length} ${list.length === 1 ? "expense" : "expenses"}`}, <b className="tabular-nums">{formatRWF(total(chosen.length ? chosen : list))}</b></p>
                {chosen.length > 0 && <Button variant="outline" size="sm" className="text-destructive" onClick={() => setToDelete(chosen)}><Trash2 className="mr-2 h-4 w-4" /> Delete {chosen.length}</Button>}
              </div>
              <ExpenseList rows={list.slice(0, shown)} full={full} branchName={branchName} names={names} selected={selected} onSelected={setSelected} onOpen={(e) => (e.shipment_id ? navigate(`/admin/stock?tab=deliveries&shipment=${e.shipment_id}`) : setOpen(e))} />
              {list.length > shown && <Button variant="outline" className="w-full" onClick={() => setShown(shown + PAGE)}>Show more, {list.length - shown} left</Button>}
            </>
          )}
        </>
      )}

      {open && budgets !== undefined && (
        <ExpenseDialog key={open === "new" ? "new" : open.id} expense={open === "new" ? null : open} full={full} drawerReady={drawerReady} branches={branches} payees={payees}
          addedBy={open !== "new" && open.created_by ? names[open.created_by] ?? null : null}
          onClose={() => setOpen(null)} onSaved={saved} onDelete={(e) => setToDelete([e])} />
      )}
      {paying && (
        <ExpenseDialog key={`${paying.id}-${paying.next_due}`} expense={null} bill={paying} full={full} drawerReady={drawerReady} branches={branches} payees={payees} addedBy={null}
          onClose={() => setPaying(null)} onSaved={saved} onDelete={() => undefined} />
      )}
      {billForm && (
        <BillDialog key={billForm === "new" ? "new" : billForm.id} bill={billForm === "new" ? null : billForm} branches={branches} payees={payees}
          onClose={() => setBillForm(null)} onSaved={() => { setBillForm(null); load(); refreshCounts(); }} />
      )}
      <AlertDialog open={toDelete.length > 0} onOpenChange={(o) => { if (!o) setToDelete([]); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {toDelete.length === 1 ? "this expense" : `${toDelete.length} expenses`}?</AlertDialogTitle>
            <AlertDialogDescription>
              {formatRWF(total(toDelete))}{toDelete.length === 1 && `, ${toDelete[0].description || toDelete[0].category}`}. This cannot be undone. {toDelete.some((e) => e.bill_id) && "A regular bill becomes due again. "}Receipts already in Google Drive stay there.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={remove}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
