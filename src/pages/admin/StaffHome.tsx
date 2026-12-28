import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, formatDistance } from "date-fns";
import { Panel } from "@/components/admin/analytics/shared";
import { AskDaysOff, DaysOffList, useDaysOff } from "@/components/admin/DaysOff";
import { dayLabel, isDaysOff, isRestock, itemsBetween, kigaliToday, lateItems, plusDays, type CalendarItem } from "@/components/admin/calendar/agenda";
import { ItemDialog } from "@/components/admin/calendar/ItemDialog";
import { ItemList } from "@/components/admin/calendar/ItemRow";
import { useCalendarActions, useCalendarRows, useCalendarStaff } from "@/components/admin/calendar/useCalendarData";
import { MyDrawerExpenses } from "@/components/admin/expenses/MyDrawerExpenses";
import { OrdersToSend } from "@/components/admin/dashboard/OrdersToSend";
import { KpiCard } from "@/components/admin/reports/KpiCard";
import { plural, WorkList, type WorkItem } from "@/components/admin/WorkList";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useLocations } from "@/hooks/useLocations";
import { supabase } from "@/integrations/supabase/client";
import { loadOpenWork, lowStock, ordersToSend } from "@/lib/dayBoard";
import { useDrawerReady } from "@/lib/drawerExpenses";
import { kigaliDayStart } from "@/lib/pos";
import { stockRows } from "@/lib/salesReport";
import { loadCatalog } from "@/lib/salesReportData";

const EVERY_MINUTE = 60_000;
const LOW_SHOWN = 6;
const link = "text-sm font-medium underline underline-offset-4";

const greeting = (now: Date) => {
  const hour = (now.getUTCHours() + 2) % 24; // Kigali
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
};

/** The same sales as staff_results in the database counts for the Staff page. */
async function countMySales(user: string): Promise<number> {
  const { count, error } = await supabase.from("orders").select("id", { count: "exact", head: true })
    .eq("served_by", user).neq("channel", "online").neq("status", "cancelled").neq("payment_status", "refunded").gte("created_at", kigaliDayStart().toISOString());
  if (error) throw error;
  return count ?? 0;
}

/** Start page of the team: what to do today. Money totals are only on the admin Dashboard. */
export default function StaffHome() {
  const { user, isAdmin, canSell, canManageStock, assignedLocationId } = useAuth();
  const queryClient = useQueryClient();
  const today = kigaliToday();
  const { data: locations } = useLocations();
  const { data: rows, isError: calendarFailed } = useCalendarRows();
  const staff = useCalendarStaff();
  const actions = useCalendarActions();
  const daysOff = useDaysOff(user?.id);
  const drawerReady = useDrawerReady(canSell);
  const [dialog, setDialog] = useState<{ item: CalendarItem | null } | null>(null);

  const sales = useQuery({ queryKey: ["staff-home", "sales", user?.id], queryFn: () => countMySales(user!.id), enabled: canSell && !!user, refetchInterval: EVERY_MINUTE });
  const work = useQuery({
    queryKey: ["staff-home", "work"],
    queryFn: async () => { const now = new Date(); return { now, ...(await loadOpenWork(now)) }; },
    refetchInterval: EVERY_MINUTE, placeholderData: keepPreviousData,
  });
  const catalog = useQuery({ queryKey: ["dashboard", "catalog"], queryFn: loadCatalog, refetchInterval: 10 * EVERY_MINUTE, staleTime: 2 * EVERY_MINUTE });

  const toSend = useMemo(
    () => ordersToSend(work.data?.orders.filter((o) => !assignedLocationId || o.location_id === assignedLocationId) ?? []), [work.data, assignedLocationId],
  );
  const low = useMemo(
    () => (catalog.data && locations
      ? lowStock(stockRows(catalog.data, new Set(locations.filter((l) => !assignedLocationId || l.id === assignedLocationId).map((l) => l.id)))) : null),
    [catalog.data, locations, assignedLocationId],
  );

  const items: WorkItem[] = [];
  if (work.data) {
    const { now, whatsApp, messages, reviews, lateDeliveries } = work.data;
    const since = (iso: string | null) => (iso ? `Oldest came in ${formatDistance(new Date(iso), now, { addSuffix: true })}` : "");
    if (canSell && whatsApp.count) items.push({ key: "whatsapp", urgent: true, title: plural(whatsApp.count, "new WhatsApp order"), detail: since(whatsApp.oldest), action: "Open", to: "/admin/whatsapp-orders" });
    if (canSell && messages.count) items.push({ key: "messages", urgent: false, title: plural(messages.count, "unread message"), detail: since(messages.oldest), action: "Read", to: "/admin/messages" });
    if (canSell && reviews.count) items.push({ key: "reviews", urgent: false, title: `${plural(reviews.count, "customer review")} to approve`, detail: since(reviews.oldest), action: "Check", to: "/admin/reviews" });
    if (canManageStock && lateDeliveries.length) items.push({
      key: "supplier", urgent: false, title: `${plural(lateDeliveries.length, "supplier delivery is", "supplier deliveries are")} late`,
      detail: lateDeliveries.slice(0, 3).map((p) => p.po_number).join(" · "), action: "Check", to: "/admin/purchase-orders",
    });
  }
  // Only what this person can finish: their own entries and those for the whole team. Low stock has its own list.
  const planned = rows
    ? [...lateItems(rows, today), ...itemsBetween(rows, today, today)].filter((i) => actions.canTick(i) && !isRestock(i)) : [];
  const away = rows ? itemsBetween(rows, today, plusDays(today, 14)).filter(isDaysOff) : [];
  const awayText = (i: CalendarItem) => (i.day > today
    ? `From ${dayLabel(i.day, today)}${i.endDay > i.day ? ` to ${dayLabel(i.endDay, today)}` : ""}`
    : i.endDay > today ? `Until ${dayLabel(i.endDay, today)}` : "Today");

  const name = staff.find((s) => s.user_id === user?.id)?.full_name.trim().split(/\s+/)[0];
  const known = name && name !== "Team" && !name.includes("@") ? `, ${name}` : "";
  const branch = locations?.find((l) => l.id === assignedLocationId)?.name;
  const refresh = () => ["staff-home", "admin-menu-counts"].forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] }));
  const status = work.data ? "ready" : work.isError ? "failed" : "loading";

  return (
    <div className="mx-auto max-w-5xl space-y-3">
      <div>
        <h1 className="font-serif text-2xl font-semibold">{greeting(new Date())}{known}</h1>
        <p className="text-sm text-muted-foreground">{format(new Date(), "EEEE d MMMM")}{branch && ` · ${branch}`}</p>
      </div>

      <Button asChild size="lg" className="h-14 w-full text-base">
        <Link to={canSell ? "/admin/pos" : "/admin/stock"}>{canSell ? "Start selling" : "Open stock"}</Link>
      </Button>

      {canSell && (
        <div className="grid grid-cols-2 gap-3">
          <KpiCard label="My sales today" value={sales.data === undefined ? "…" : String(sales.data)} />
          <a href="#orders-to-send" className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&>div]:h-full">
            <KpiCard label="Orders to send" value={work.data ? String(toSend.length) : "…"} />
          </a>
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 lg:grid-cols-2">
        <Panel title="To do today" action={<Link to="/admin/calendar" className={link}>Calendar</Link>}>
          {(items.length > 0 || !planned.length) && <WorkList items={items} status={status} />}
          {planned.length > 0 && (
            <div className={items.length ? "border-t" : undefined}>
              <ItemList items={planned} today={today} staff={staff} actions={actions} onOpen={(item) => setDialog({ item })} lead={(i) => dayLabel(i.day, today)} />
            </div>
          )}
          {calendarFailed && <p className="text-sm text-destructive">The calendar could not be loaded.</p>}
        </Panel>

        <Panel title={branch ? `Running low in ${branch}` : "Running low"} action={<Link to="/admin/stock?view=low-stock" className={link}>See stock</Link>}>
          {!low ? <p className="py-3 text-sm text-muted-foreground">{catalog.isError ? "Stock could not be loaded." : "Checking…"}</p>
            : !low.length ? <p className="py-3 text-sm text-muted-foreground">Nothing is running low.</p> : (
              <ul className="divide-y text-sm">
                {low.slice(0, LOW_SHOWN).map((p) => (
                  <li key={p.name} className="flex justify-between gap-3 py-2.5">
                    <span className="min-w-0">{p.name}</span>
                    <span className={p.quantity <= 0 ? "shrink-0 font-semibold text-destructive" : "shrink-0 font-semibold"}>{Math.max(0, p.quantity)} left</span>
                  </li>
                ))}
                {low.length > LOW_SHOWN && <li className="py-2.5 text-muted-foreground">{low.length - LOW_SHOWN} more</li>}
              </ul>
            )}
        </Panel>

        {canSell && work.data && <div id="orders-to-send" className="min-w-0 scroll-mt-4"><OrdersToSend orders={toSend} now={work.data.now} onChanged={refresh} /></div>}

        {canSell && user && drawerReady && <MyDrawerExpenses userId={user.id} />}

        {!daysOff.isError && (
          <Panel title="Days off" action={<AskDaysOff approved={isAdmin} />}>
            <h3 className="font-sans text-xs font-medium text-muted-foreground">Mine</h3>
            <DaysOffList rows={daysOff.data ?? []} asAdmin={isAdmin} empty="Nothing planned." />
            <h3 className="mt-2 font-sans text-xs font-medium text-muted-foreground">Team, next two weeks</h3>
            {!away.length ? <p className="py-2 text-sm text-muted-foreground">Nobody is off.</p> : (
              <ul className="divide-y text-sm">
                {away.map((i) => <li key={i.key} className="flex justify-between gap-3 py-2"><span className="min-w-0">{i.title}</span><span className="shrink-0 font-medium">{awayText(i)}</span></li>)}
              </ul>
            )}
          </Panel>
        )}
      </div>

      <ItemDialog open={!!dialog} onOpenChange={(open) => !open && setDialog(null)} item={dialog?.item ?? null} day={today} today={today} staff={staff} actions={actions} />
    </div>
  );
}
