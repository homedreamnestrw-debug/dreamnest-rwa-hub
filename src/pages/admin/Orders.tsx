import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Download, Search } from "lucide-react";
import { BranchFilter, useBranchName } from "@/components/admin/BranchFilter";
import { OrderDetailDialog } from "@/components/admin/OrderDetailDialog";
import { OrderList } from "@/components/admin/orders/OrderList";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { stillOwed } from "@/lib/dayBoard";
import { fitsSearch, itemsText, loadOpenOrders, loadOrders, ordersReady, paymentText, placeText, stageOf, type ShopOrder, type Stage } from "@/lib/orders";
import { customerName, customerPhone } from "@/lib/orderCustomer";
import { methodLabel } from "@/lib/pos";
import { downloadCSV } from "@/lib/reportAggregations";
import { rangeFromPreset, TIMELINE_LABELS, TIMELINE_ORDER, type TimelinePreset } from "@/lib/timelineFilter";

const PAGE = 50;
type Tab = "todo" | "way" | "done" | "cancelled" | "shop" | "all";
const TABS: [Tab, string][] = [["todo", "To do"], ["way", "On the way"], ["done", "Finished"], ["cancelled", "Cancelled"], ["shop", "Shop sales"], ["all", "All"]];
const EMPTY: Record<Tab, string> = {
  todo: "Everything is done. New online orders appear here.", way: "No order is on its way.", done: "No order was finished in this period.",
  cancelled: "No order was cancelled in this period.", shop: "No shop sales in this period.", all: "No orders in this period.",
};
const STAGES: Record<Stage, string> = { check: "To confirm", send: "To send", way: "On the way", done: "Finished", cancelled: "Cancelled", shop: "Shop sale" };

export default function Orders() {
  const queryClient = useQueryClient();
  const branchName = useBranchName();
  const [tab, setTab] = useState<Tab>("todo");
  const [search, setSearch] = useState("");
  const [timeline, setTimeline] = useState<TimelinePreset>("last_30");
  const [custom, setCustom] = useState({ from: "", to: "" });
  const [branch, setBranch] = useState("all");
  const [shown, setShown] = useState(PAGE);
  const [params, setParams] = useSearchParams();
  // Other pages link to one order with ?order=<id>.
  const [openId, setOpenId] = useState<string | null>(params.get("order"));

  const searching = search.trim().replace(/^#/, "").length > 0;
  const live = !searching && (tab === "todo" || tab === "way");
  // A search looks through every order, whatever the tab and the period.
  const period = searching ? "all" : timeline;
  const open = useQuery({ queryKey: ["admin-orders", "open"], queryFn: loadOpenOrders, refetchInterval: 60_000 });
  const past = useQuery({
    queryKey: ["admin-orders", "past", period, period === "custom" && custom], enabled: !live, placeholderData: keepPreviousData,
    queryFn: () => loadOrders(rangeFromPreset(period, custom)),
  });
  const ready = useQuery({ queryKey: ["admin-orders", "ready"], queryFn: ordersReady, staleTime: Infinity });

  const here = (o: ShopOrder) => branch === "all" || o.location_id === branch;
  const waiting = (open.data ?? []).filter(here);
  const at = (...stages: Stage[]) => waiting.filter((o) => stages.includes(stageOf(o)));
  const counts: Partial<Record<Tab, number>> = open.data ? { todo: at("check", "send").length, way: at("way").length } : {};
  const list = useMemo(() => (past.data ?? []).filter((o) => (branch === "all" || o.location_id === branch)
    && (searching ? fitsSearch(o, search) : tab === "all" || stageOf(o) === tab)), [past.data, branch, searching, search, tab]);
  const source = live ? open : past;
  const now = new Date(source.dataUpdatedAt || Date.now());

  const pick = (next: Tab) => { setTab(next); setSearch(""); setShown(PAGE); };
  const changed = () => {
    ["admin-orders", "order-events", "dashboard", "admin-menu-counts"].forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] }));
  };
  const visible = live ? (tab === "todo" ? at("check", "send") : at("way")) : list;
  const exportCsv = () => downloadCSV(`orders-${format(now, "yyyy-MM-dd")}.csv`, visible.map((o) => ({
    Order: o.order_number, Date: format(new Date(o.created_at), "yyyy-MM-dd HH:mm"), State: STAGES[stageOf(o)], Customer: customerName(o), Phone: customerPhone(o) ?? "",
    Items: itemsText(o), Delivery: placeText(o), Branch: branchName(o.location_id), "Delivery fee": o.delivery_fee, Total: o.total,
    Payment: paymentText(o).text, "Paid with": methodLabel(o.payment_method), "Still open": stageOf(o) === "cancelled" ? 0 : stillOwed(o),
  })));
  const section = (title: string, note: string, rows: ShopOrder[]) => rows.length > 0 && (
    <section className="space-y-2">
      <h2 className="font-sans text-sm font-semibold">{title} <span className="ml-1 font-normal text-muted-foreground">{rows.length} · {note}</span></h2>
      <OrderList rows={rows} now={now} branchName={branchName} onOpen={setOpenId} onChanged={changed} />
    </section>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex-1 font-serif text-2xl font-semibold">Orders</h1>
        {visible.length > 0 && <Button variant="outline" onClick={exportCsv}><Download className="mr-2 h-4 w-4" /> Export</Button>}
      </div>
      {ready.data === false && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          Taking the money at the door and the history of each order work once the orders database update has been run in Supabase.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {TABS.map(([id, label]) => <ChipButton key={id} on={!searching && tab === id} onClick={() => pick(id)}>{label}{counts[id] !== undefined && ` ${counts[id]}`}</ChipButton>)}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search all orders" placeholder="Search number, name, phone or product" value={search}
            onChange={(e) => { setSearch(e.target.value); setShown(PAGE); }} className="pl-10" />
        </div>
        <BranchFilter value={branch} onChange={setBranch} />
        {!live && !searching && (
          <Select value={timeline} onValueChange={(v) => { setTimeline(v as TimelinePreset); setShown(PAGE); }}>
            <SelectTrigger aria-label="Period" className="w-full sm:w-44"><SelectValue /></SelectTrigger>
            <SelectContent>{TIMELINE_ORDER.map((p) => <SelectItem key={p} value={p}>{TIMELINE_LABELS[p]}</SelectItem>)}</SelectContent>
          </Select>
        )}
        {!live && !searching && timeline === "custom" && (["from", "to"] as const).map((k) => (
          <Input key={k} type="date" aria-label={k === "from" ? "From" : "Until"} value={custom[k]} onChange={(e) => setCustom({ ...custom, [k]: e.target.value })} className="w-[47%] sm:w-40" />
        ))}
      </div>

      {source.isError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/50 bg-destructive/5 p-4 text-sm">
          {source.data ? "The newest orders could not be loaded, so this list may be old." : "The orders could not be loaded, so none are shown."}
          <Button size="sm" variant="outline" onClick={() => void source.refetch()}>Try again</Button>
        </div>
      )}
      {!source.data ? !source.isError && <p className="py-16 text-center text-sm text-muted-foreground">Loading the orders…</p>
        : visible.length === 0 ? (
          <p className="rounded-lg border bg-card py-12 text-center text-sm text-muted-foreground">
            {past.isPlaceholderData && !live ? "Loading the orders…" : searching ? "No order fits this search." : EMPTY[tab]}
          </p>
        ) : live && tab === "todo" ? (
          <>
            {section("Confirm the order", "the goods leave the stock when an admin confirms", at("check"))}
            {section("Send or prepare", "oldest first", at("send"))}
          </>
        ) : (
          <>
            <OrderList rows={visible.slice(0, shown)} now={now} branchName={branchName} onOpen={setOpenId} onChanged={changed} />
            {visible.length > shown && <Button variant="outline" className="w-full" onClick={() => setShown(shown + PAGE)}>Show more, {visible.length - shown} left</Button>}
          </>
        )}
      <OrderDetailDialog orderId={openId} open={!!openId} onOpenChange={(o) => { if (!o) { setOpenId(null); if (params.has("order")) setParams({}, { replace: true }); } }} onOrderChanged={changed} />
    </div>
  );
}
