import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { endOfDay, format, startOfDay, subDays } from "date-fns";
import { AlertTriangle, CheckCircle2, CircleAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { fetchAll } from "@/lib/fetchAll";
import { posTable } from "@/lib/pos";
import { formatRWF } from "@/lib/reportAggregations";
import {
  isCancelled, isSale, productsWithoutCost, runningOut, type Catalog, type SaleItem, type SaleOrder, type StockRow,
} from "@/lib/salesReport";
import { Panel } from "./shared";

type OpenOrder = SaleOrder & { credit_payments: { amount: number }[] };
type Closing = { location_id: string; closed_at: string; difference: number };
interface Item { key: string; urgent: boolean; title: string; detail: string; action: string; to: string }

const LATE_AFTER_DAYS = 30;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What is open right now, whatever period the report shows. */
export function AttentionCard({ catalog, stock, branch, branchName }: {
  catalog: Catalog; stock: StockRow[]; branch: string | null; branchName: (id: string) => string;
}) {
  const [open, setOpen] = useState<OpenOrder[]>([]);
  const [sold, setSold] = useState<(SaleItem & { orders: SaleOrder })[]>([]);
  const [closings, setClosings] = useState<Closing[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    let active = true;
    const now = new Date();
    const fields = "id, created_at, channel, status, payment_status, payment_approved, total, location_id";
    Promise.all([
      fetchAll<OpenOrder>((a, b) => supabase.from("orders").select(`${fields}, credit_payments(amount)`)
        .in("payment_status", ["unpaid", "partial"]).neq("status", "cancelled").order("id").range(a, b)),
      fetchAll<SaleItem & { orders: SaleOrder }>((a, b) => supabase.from("order_items")
        .select(`order_id, product_id, variant_id, quantity, total, orders!inner(${fields})`)
        .gte("orders.created_at", startOfDay(subDays(now, 29)).toISOString()).lte("orders.created_at", endOfDay(now).toISOString())
        .order("id").range(a, b)),
      // No table yet means no closings: nothing to report.
      posTable("pos_day_closings").select("location_id, closed_at, difference")
        .gte("closed_at", subDays(now, 7).toISOString()).neq("difference", 0).order("closed_at", { ascending: false }).limit(20),
    ]).then(([orders, items, closed]) => {
      if (!active) return;
      setOpen(orders); setSold(items); setClosings((closed as { data: Closing[] | null }).data ?? []); setStatus("ready");
    }).catch((e) => { console.error("Could not load what needs attention", e); if (active) setStatus("failed"); });
    return () => { active = false; };
  }, []);

  const items = useMemo(() => {
    const here = (id: string | null) => !branch || id === branch;
    const owed = (o: OpenOrder) => Math.max(0, o.total - o.credit_payments.reduce((s, p) => s + Number(p.amount), 0));
    const total = (orders: OpenOrder[]) => formatRWF(orders.reduce((s, o) => s + owed(o), 0));
    const orders = open.filter((o) => here(o.location_id) && !isCancelled(o));
    const waiting = orders.filter((o) => !isSale(o));
    const lateBefore = subDays(new Date(), LATE_AFTER_DAYS).getTime();
    const late = orders.filter((o) => isSale(o) && owed(o) > 0 && new Date(o.created_at).getTime() < lateBefore);
    const low = runningOut(stock, sold.filter((i) => isSale(i.orders) && here(i.orders.location_id)));
    const noCost = productsWithoutCost(catalog);
    const list: Item[] = [];
    if (waiting.length) list.push({
      key: "waiting", urgent: true, title: `${plural(waiting.length, "online order waits", "online orders wait")} for payment approval`,
      detail: total(waiting), action: "Approve", to: "/admin/finance",
    });
    if (low.length) list.push({
      key: "low", urgent: true, title: `${plural(low.length, "best seller runs", "best sellers run")} out within 7 days`,
      detail: low.slice(0, 3).map((p) => p.name).join(" · ") + (low.length > 3 ? ` · ${low.length - 3} more` : ""),
      action: "Stock", to: "/admin/stock",
    });
    if (late.length) list.push({
      key: "late", urgent: false, title: `${plural(late.length, "credit sale is", "credit sales are")} older than ${LATE_AFTER_DAYS} days`,
      detail: `${total(late)} still to collect`, action: "View", to: "/admin/credit",
    });
    if (noCost.length) list.push({
      key: "cost", urgent: false, title: `${plural(noCost.length, "product has", "products have")} no cost price`,
      detail: `Profit looks too high: ${noCost.slice(0, 2).map((p) => p.name).join(" · ")}${noCost.length > 2 ? ` · ${noCost.length - 2} more` : ""}`,
      action: "Add costs", to: "/admin/products",
    });
    closings.filter((c) => here(c.location_id)).slice(0, 2).forEach((c) => list.push({
      key: c.closed_at, urgent: false,
      title: `Cash was ${formatRWF(Math.abs(c.difference))} ${c.difference < 0 ? "short" : "over"} on ${format(new Date(c.closed_at), "d MMM")}`,
      detail: `Day closing, ${branchName(c.location_id)}`, action: "Open POS", to: "/admin/pos",
    }));
    return list;
  }, [open, sold, closings, catalog, stock, branch, branchName]);

  return (
    <Panel title="Needs your attention">
      {status === "failed" ? <p className="py-6 text-sm text-destructive">This list could not be loaded. Refresh the page to try again.</p>
        : status === "loading" ? <p className="py-6 text-sm text-muted-foreground">Checking…</p>
        : !items.length ? <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 text-emerald-700" /> Nothing right now.</p>
        : (
          <ul className="divide-y">
            {items.map((i) => (
              <li key={i.key} className="flex items-center gap-3 py-2.5">
                <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-md", i.urgent ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800")}>
                  {i.urgent ? <AlertTriangle className="h-4 w-4" aria-label="Urgent" /> : <CircleAlert className="h-4 w-4" aria-hidden />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium leading-snug">{i.title}</span>
                  <span className="block text-xs text-muted-foreground">{i.detail}</span>
                </span>
                <Link to={i.to} className="shrink-0 text-sm font-medium underline underline-offset-4">{i.action}</Link>
              </li>
            ))}
          </ul>
        )}
    </Panel>
  );
}
