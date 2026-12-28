import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { OverviewTab } from "@/components/admin/analytics/OverviewTab";
import { ProductsTab } from "@/components/admin/analytics/ProductsTab";
import { SalesTab } from "@/components/admin/analytics/SalesTab";
import { StockTab } from "@/components/admin/analytics/StockTab";
import { salesByBucket } from "@/components/admin/analytics/SalesChart";
import { soldRows } from "@/components/admin/analytics/soldRows";
import { ReportToolbar } from "@/components/admin/reports/ReportToolbar";
import { useReportRange } from "@/components/admin/reports/useDateRange";
import { methodLabel } from "@/lib/pos";
import { downloadCSV } from "@/lib/reportAggregations";
import { exportElementToPDF } from "@/lib/reportPdf";
import {
  costLookup, EMPTY_CATALOG, EMPTY_SALES, stockByProduct, stockRows, summarizeSales, type Catalog, type SalesData,
} from "@/lib/salesReport";
import { loadCatalog, loadSales } from "@/lib/salesReportData";

const TABS = { overview: "Overview", sales: "Sales", products: "Products", stock: "Stock" } as const;
type Tab = keyof typeof TABS;

export default function Analytics() {
  const { state, setState, range, prevRange, granularity } = useReportRange("analytics-range-v2", "thisMonth", true);
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab") ?? "";
  const tab: Tab = requested in TABS ? (requested as Tab) : "overview";
  const [branch, setBranch] = useState("all");
  const [branches, setBranches] = useState<{ id: string; name: string; is_active: boolean }[]>([]);
  const [catalog, setCatalog] = useState<Catalog>(EMPTY_CATALOG);
  const [catalogReady, setCatalogReady] = useState(false);
  const [sales, setSales] = useState<{ now: SalesData; before: SalesData | null }>({ now: EMPTY_SALES, before: null });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setLoading(true); setFailed(false);
    Promise.all([loadSales(range), state.compare ? loadSales(prevRange) : null])
      .then(([now, before]) => { if (active) { setSales({ now, before }); setLoading(false); } })
      .catch((e) => { console.error("Could not load sales", e); if (active) { setFailed(true); setLoading(false); } });
    return () => { active = false; };
  }, [range, prevRange, state.compare, attempt]);

  useEffect(() => {
    let active = true;
    Promise.all([loadCatalog(), supabase.from("stock_locations").select("id, name, is_active").order("name").throwOnError()])
      .then(([loaded, locations]) => { if (active) { setCatalog(loaded); setBranches(locations.data ?? []); setCatalogReady(true); } })
      .catch((e) => { console.error("Could not load products and stock", e); if (active) setFailed(true); });
    return () => { active = false; };
  }, [attempt]);

  const branchId = branch === "all" ? null : branch;
  const branchName = useCallback((id: string) => branches.find((b) => b.id === id)?.name ?? "Unknown branch", [branches]);
  const costOf = useMemo(() => costLookup(catalog.products, catalog.variants), [catalog]);
  const summary = useMemo(() => summarizeSales(sales.now, range, costOf, branchId), [sales, range, costOf, branchId]);
  const previous = useMemo(
    () => (sales.before ? summarizeSales(sales.before, prevRange, costOf, branchId) : null), [sales, prevRange, costOf, branchId],
  );
  const stock = useMemo(
    () => stockRows(catalog, new Set(branches.filter((b) => b.is_active && (!branchId || b.id === branchId)).map((b) => b.id))),
    [catalog, branches, branchId],
  );
  const sold = useMemo(() => soldRows(summary.items, stockByProduct(stock), catalog), [summary, stock, catalog]);
  const statuses = useMemo(() => {
    const count = new Map<string, number>();
    sales.now.orders.forEach((o) => {
      const created = new Date(o.created_at);
      if (created < range.from || created > range.to || (branchId && o.location_id !== branchId)) return;
      const label = o.payment_status === "refunded" ? "Refunded" : o.status.charAt(0).toUpperCase() + o.status.slice(1);
      count.set(label, (count.get(label) ?? 0) + 1);
    });
    return [...count].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  }, [sales, range, branchId]);

  const fileName = `analytics-${format(range.from, "yyyy-MM-dd")}_${format(range.to, "yyyy-MM-dd")}`;
  const exportCsv = () => {
    const s = summary;
    const totals: [string, number][] = [
      ["Sales", s.salesTotal], ["Money received", s.received], ["Owed on credit sales", s.creditOwed],
      ["Online orders not yet paid", s.waitingAmount], ["Product costs", s.productCosts], ["Profit after product costs", s.grossProfit],
      ["Expenses", s.expenses], ["Paid for stock (not in profit)", s.stockPayments], ["Left at the end", s.netProfit], ["VAT included in sales", s.vat],
      ["eGift Cards sold", s.eGiftSold], ["Cancelled or refunded", s.cancelledTotal],
    ];
    downloadCSV(`${fileName}.csv`, [
      ...totals.map(([label, amount_rwf]) => ({ section: "Totals", label, amount_rwf })),
      ...s.receivedByMethod.map((r) => ({ section: "Money received by method", label: methodLabel(r.method), amount_rwf: r.amount })),
      ...salesByBucket(s, range, granularity).map((d) => ({
        section: "Sales over time", label: d.label, amount_rwf: d.total, orders: d.orders, in_store_rwf: d.inStore, online_rwf: d.online,
      })),
      ...statuses.map((r) => ({ section: "Order status", label: r.label, orders: r.value })),
      ...(["products", "categories"] as const).flatMap((key) => [...sold[key]].sort((a, b) => b.sales - a.sales).map((r) => ({
        section: key === "products" ? "Products" : "Categories", label: r.name, amount_rwf: r.sales, quantity_sold: r.quantity,
        stock_quantity: r.stockQuantity, stock_value_rwf: r.stockValue,
      }))),
    ]);
  };
  const exportPdf = async () => {
    if (reportRef.current) await exportElementToPDF(reportRef.current, `${fileName}.pdf`, `DreamNest Analytics: ${TABS[tab]}`);
  };

  const ready = catalogReady && !loading;
  return (
    <div className="space-y-4">
      <h1 className="font-serif text-2xl font-semibold">Analytics</h1>
      <ReportToolbar
        state={state} onChange={setState} fromTo={range}
        onExportCsv={ready ? exportCsv : undefined} onExportPdf={ready ? exportPdf : undefined} onPrint={() => window.print()}
        rightSlot={
          <Select value={branch} onValueChange={setBranch}>
            <SelectTrigger className="w-[150px]" aria-label="Branch"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All branches</SelectItem>
              {branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
            </SelectContent>
          </Select>
        }
      />
      <Tabs value={tab} onValueChange={(v) => setParams(v === "overview" ? {} : { tab: v }, { replace: true })}>
        <TabsList className="grid h-auto w-full grid-cols-4 sm:inline-flex sm:w-auto">
          {(Object.keys(TABS) as Tab[]).map((key) => <TabsTrigger key={key} value={key}>{TABS[key]}</TabsTrigger>)}
        </TabsList>
      </Tabs>

      {failed ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/50 bg-destructive/5 p-4 text-sm">
          The numbers could not be loaded, so none are shown.
          <Button size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
        </div>
      ) : !ready ? <p className="py-16 text-center text-sm text-muted-foreground">Loading the numbers…</p> : (
        <div ref={reportRef} className="bg-background">
          {branchId && tab !== "stock" && (
            <p className="mb-3 text-xs text-muted-foreground">
              {branchName(branchId)} only. eGift Cards bought online, and online orders without a branch, are counted under All branches.
            </p>
          )}
          {tab === "overview" && (
            <OverviewTab summary={summary} previous={previous} range={range} granularity={granularity}
              catalog={catalog} stock={stock} branch={branchId} branchName={branchName} />
          )}
          {tab === "sales" && (
            <SalesTab summary={summary} previous={previous} range={range} previousRange={prevRange} granularity={granularity} statuses={statuses} />
          )}
          {tab === "products" && <ProductsTab products={sold.products} categories={sold.categories} />}
          {tab === "stock" && <StockTab stock={stock} sold={summary.items} branchName={branchName} />}
        </div>
      )}
    </div>
  );
}
