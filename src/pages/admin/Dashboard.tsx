import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { differenceInCalendarDays, format, formatDistance, parseISO, startOfDay, subDays } from "date-fns";
import { RefreshCw } from "lucide-react";
import { GoalCard } from "@/components/admin/analytics/GoalCard";
import { CHART, compact, Panel } from "@/components/admin/analytics/shared";
import { BranchFilter } from "@/components/admin/BranchFilter";
import { kigaliToday } from "@/components/admin/calendar/agenda";
import { DashboardCalendarWidget } from "@/components/admin/calendar/DashboardCalendarWidget";
import { OrdersToSend } from "@/components/admin/dashboard/OrdersToSend";
import { KpiCard } from "@/components/admin/reports/KpiCard";
import { plural, WorkList, type WorkItem } from "@/components/admin/WorkList";
import { Button } from "@/components/ui/button";
import { useLocations } from "@/hooks/useLocations";
import {
  daySummary, lateCredit, loadOpenWork, lowStock, ordersToSend, paymentsToApprove, stillOwed,
} from "@/lib/dayBoard";
import { methodLabel } from "@/lib/pos";
import { formatRWF, pctDelta } from "@/lib/reportAggregations";
import { stockRows } from "@/lib/salesReport";
import { loadCatalog, loadSales } from "@/lib/salesReportData";
import { cn } from "@/lib/utils";

const ACTIONS = [
  ["New sale", "/admin/pos"], ["Add expense", "/admin/expenses?new=1"], ["Add product", "/admin/stock?tab=products&new=1"],
  ["What to order", "/admin/stock?tab=order"], ["Create a post", "/admin/creative-studio"],
] as const;

const EVERY_MINUTE = 60_000;
const link = "text-sm font-medium underline underline-offset-4";
const card = "block rounded-lg [&>div]:h-full [&>div]:transition-colors hover:[&>div]:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** What happened today and what is waiting. How the business does over time is on the Analytics page. */
export default function Dashboard() {
  const queryClient = useQueryClient();
  const [branch, setBranch] = useState("all");
  const branchId = branch === "all" ? null : branch;
  const { data: locations } = useLocations();

  const sales = useQuery({
    queryKey: ["dashboard", "sales"],
    queryFn: async () => { const now = new Date(); return { now, data: await loadSales({ from: startOfDay(subDays(now, 7)), to: now }) }; },
    refetchInterval: 2 * EVERY_MINUTE, placeholderData: keepPreviousData,
  });
  const work = useQuery({
    queryKey: ["dashboard", "work"],
    queryFn: async () => { const now = new Date(); return { now, ...(await loadOpenWork(now)) }; },
    refetchInterval: EVERY_MINUTE, placeholderData: keepPreviousData,
  });
  const catalog = useQuery({ queryKey: ["dashboard", "catalog"], queryFn: loadCatalog, refetchInterval: 10 * EVERY_MINUTE, staleTime: 2 * EVERY_MINUTE });

  const day = useMemo(() => (sales.data ? daySummary(sales.data.data, sales.data.now, branchId) : null), [sales.data, branchId]);
  const orders = useMemo(() => work.data?.orders.filter((o) => !branchId || o.location_id === branchId) ?? [], [work.data, branchId]);
  const toApprove = useMemo(() => paymentsToApprove(orders), [orders]);
  const toSend = useMemo(() => ordersToSend(orders), [orders]);
  const low = useMemo(
    () => (catalog.data && locations
      ? lowStock(stockRows(catalog.data, new Set(locations.filter((l) => !branchId || l.id === branchId).map((l) => l.id)))) : []),
    [catalog.data, locations, branchId],
  );

  const items = useMemo(() => {
    if (!work.data) return [];
    const { now, eGiftCards, eGiftsToSend, whatsApp, messages, reviews, lateDeliveries, bills, eGiftsEnding } = work.data;
    const since = (iso: string | null) => (iso ? `Oldest came in ${formatDistance(new Date(iso), now, { addSuffix: true })}` : "");
    const total = (rows: typeof orders) => rows.reduce((sum, o) => sum + stillOwed(o), 0);
    const list: WorkItem[] = [];
    if (toApprove.length) list.push({
      key: "approve", urgent: true, title: `${plural(toApprove.length, "online payment")} to approve`,
      detail: since(toApprove[0].created_at), action: "Approve", to: "/admin/finance",
    });
    if (eGiftCards.count) list.push({
      key: "egift", urgent: true, title: `${plural(eGiftCards.count, "eGift Card payment")} to approve`,
      detail: since(eGiftCards.oldest), action: "Approve", to: "/admin/gift-vouchers",
    });
    if (eGiftsToSend.count) list.push({
      key: "egift-send", urgent: true, title: `${plural(eGiftsToSend.count, "eGift Card")} to send to the customer`,
      detail: `Sold at the counter. ${since(eGiftsToSend.oldest)}`, action: "Send", to: "/admin/gift-vouchers?view=send",
    });
    if (whatsApp.count) list.push({
      key: "whatsapp", urgent: true, title: plural(whatsApp.count, "new WhatsApp order"),
      detail: since(whatsApp.oldest), action: "Open", to: "/admin/whatsapp-orders",
    });
    if (bills.length) {
      const late = bills.filter((b) => b.next_due < kigaliToday());
      list.push({
        key: "bills", urgent: late.length > 0,
        title: late.length ? `${plural(late.length, "bill is", "bills are")} late` : `${plural(bills.length, "bill")} to pay soon`,
        detail: (late.length ? late : bills).slice(0, 3).map((b) => `${b.name}, ${format(parseISO(b.next_due), "d MMM")}`).join(" · "), action: "Pay", to: "/admin/expenses",
      });
    }
    if (low.length) {
      const out = low.filter((p) => p.quantity <= 0).length;
      const almost = low.length - out;
      list.push({
        key: "stock", urgent: out > 0,
        title: [out && `${out} sold out`, almost && `${almost} almost sold out`].filter(Boolean).join(", "),
        detail: low.slice(0, 2).map((p) => p.name).join(" · ") + (low.length > 2 ? ` · ${low.length - 2} more` : ""),
        action: "See stock", to: "/admin/stock?view=low-stock",
      });
    }
    if (messages.count) list.push({
      key: "messages", urgent: false, title: plural(messages.count, "unread message"), detail: since(messages.oldest), action: "Read", to: "/admin/messages",
    });
    if (reviews.count) list.push({
      key: "reviews", urgent: false, title: `${plural(reviews.count, "customer review")} to approve`,
      detail: "Not in the shop until you approve", action: "Check", to: "/admin/reviews",
    });
    if (eGiftsEnding.length) list.push({
      key: "egift-ending", urgent: false, title: `${plural(eGiftsEnding.length, "eGift Card ends", "eGift Cards end")} soon`,
      detail: `${formatRWF(eGiftsEnding.reduce((sum, g) => sum + g.balance, 0))} not spent yet, first one on ${format(new Date(eGiftsEnding[0].expires_at), "d MMM")}`,
      action: "Remind", to: "/admin/gift-vouchers?view=soon",
    });
    const late = lateCredit(orders, now);
    if (late.length) list.push({
      key: "credit", urgent: false, title: `${plural(late.length, "credit sale is", "credit sales are")} past the pay-by date`,
      detail: `${formatRWF(total(late))} still to collect`, action: "View", to: "/admin/credit",
    });
    if (lateDeliveries.length) list.push({
      key: "supplier", urgent: false, title: `${plural(lateDeliveries.length, "supplier delivery is", "supplier deliveries are")} late`,
      detail: lateDeliveries.slice(0, 3).map((p) => p.po_number).join(" · "), action: "Check", to: "/admin/stock?tab=deliveries&list=orders",
    });
    return list;
  }, [work.data, orders, toApprove, low]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    void queryClient.invalidateQueries({ queryKey: ["admin-menu-counts"] });
  };
  const failed = sales.isError || work.isError || catalog.isError;
  const now = work.data?.now ?? new Date();
  const waited = (iso: string) => {
    const days = differenceInCalendarDays(now, new Date(iso));
    return days < 1 ? "All from today" : `Oldest waits ${plural(days, "day")}`;
  };
  const status = work.data ? "ready" : work.isError ? "failed" : "loading";
  const number = (ready: unknown, value: () => string) => (ready ? value() : "…");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="mr-auto font-serif text-2xl font-semibold">{format(new Date(), "EEEE d MMMM")}</h1>
        <Button variant="ghost" size="sm" onClick={refresh} className="text-xs font-normal text-muted-foreground">
          <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", (sales.isFetching || work.isFetching) && "animate-spin")} />
          {work.data ? `Updated ${format(work.data.now, "HH:mm")}` : "Loading"}
        </Button>
        <BranchFilter value={branch} onChange={setBranch} className="w-44" />
      </div>

      <div className="flex flex-wrap gap-2">
        {ACTIONS.map(([label, to], i) => (
          <Button key={to} asChild size="sm" variant={i ? "outline" : "default"} className="flex-1 sm:flex-none"><Link to={to}>{label}</Link></Button>
        ))}
      </div>

      {failed && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm">
          Some numbers could not be loaded, so this page may be out of date.
          <Button size="sm" variant="outline" onClick={refresh}>Try again</Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Link to="/admin/analytics?tab=sales" className={card}>
          <KpiCard label="Sales today" value={number(day, () => formatRWF(day!.today.salesTotal))}
            delta={day && day.lastWeek.salesTotal > 0 ? pctDelta(day.today.salesTotal, day.lastWeek.salesTotal) : null}
            sub={day ? `${plural(day.today.orderCount, "sale")}${day.lastWeek.salesTotal > 0 ? `, vs last ${format(now, "EEE")} by now` : ""}` : ""} />
        </Link>
        <Link to="/admin/analytics" className={card}>
          <KpiCard label="Money received today" value={number(day, () => formatRWF(day!.today.received))}
            sub={day ? day.today.receivedByMethod.slice(0, 2).map((r) => `${methodLabel(r.method)} ${compact(r.amount)}`).join(" · ") || "Nothing yet" : ""} />
        </Link>
        <Link to="/admin/finance" className={card}>
          <KpiCard label="Payments to approve" value={number(work.data, () => plural(toApprove.length, "order"))}
            sub={work.data ? formatRWF(toApprove.reduce((sum, o) => sum + Number(o.total), 0)) : ""} />
        </Link>
        <a href="#orders-to-send" className={card}>
          <KpiCard label="Orders to send" value={number(work.data, () => plural(toSend.length, "order"))}
            sub={toSend.length ? waited(toSend[0].created_at) : ""} />
        </a>
      </div>

      <GoalCard />

      <div className="grid items-start gap-3 lg:grid-cols-[1fr_1.45fr]">
        <Panel title="To do now"><WorkList items={items} status={status} /></Panel>
        <div id="orders-to-send" className="min-w-0 scroll-mt-4">
          {work.data ? <OrdersToSend orders={toSend} now={now} onChanged={refresh} />
            : <Panel title="Orders to send"><WorkList items={[]} status={status} /></Panel>}
        </div>
      </div>

      <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Panel title="Shops today">
          {day && (
            <ul className="divide-y text-sm">
              {(locations ?? []).filter((l) => !branchId || l.id === branchId).map((l) => {
                const shop = day.shops.get(l.id);
                const closing = work.data?.closings.filter((c) => c.location_id === l.id).at(-1);
                return (
                  <ShopRow key={l.id} name={l.name} total={shop?.total ?? 0}>
                    {plural(shop?.count ?? 0, "sale")}{closing && ` · day closed, ${closingText(closing.difference)}`}
                  </ShopRow>
                );
              })}
              {day.shops.has(null) && <ShopRow name="No branch" total={day.shops.get(null)!.total}>{plural(day.shops.get(null)!.count, "sale")}</ShopRow>}
              <ShopRow name="Online" total={day.online.total}>{plural(day.online.count, "paid order")}</ShopRow>
            </ul>
          )}
        </Panel>
        <Panel title="Last 7 days" note="Sales, RWF" action={<Link to="/admin/analytics" className={link}>Analytics</Link>}>
          {day && <DayBars days={day.days} />}
        </Panel>
        <DashboardCalendarWidget />
      </div>
    </div>
  );
}

const closingText = (difference: number) =>
  !difference ? "cash correct" : `cash ${formatRWF(Math.abs(difference))} ${difference < 0 ? "short" : "over"}`;

function ShopRow({ name, total, children }: { name: string; total: number; children: ReactNode }) {
  return (
    <li className="flex items-start justify-between gap-3 py-2.5">
      <span><span className="block font-medium">{name}</span><span className="block text-xs text-muted-foreground">{children}</span></span>
      <span className="whitespace-nowrap tabular-nums">{formatRWF(total)}</span>
    </li>
  );
}

function DayBars({ days }: { days: { day: Date; total: number }[] }) {
  const max = Math.max(1, ...days.map((d) => d.total));
  return (
    <ol className="flex items-end gap-2 pt-2 text-center text-xs">
      {days.map(({ day, total }, i) => {
        const today = i === days.length - 1;
        return (
          <li key={day.toISOString()} className="min-w-0 flex-1">
            <span className="tabular-nums" title={formatRWF(total)}>{compact(total)}</span>
            <span aria-hidden className="mb-1.5 mt-1 block min-h-px rounded-t"
              style={{ height: `${(total / max) * 96}px`, backgroundColor: today ? CHART.inStore : CHART.previous }} />
            <span className={today ? "font-semibold" : "text-muted-foreground"}>{today ? "Today" : format(day, "EEE")}</span>
          </li>
        );
      })}
    </ol>
  );
}
