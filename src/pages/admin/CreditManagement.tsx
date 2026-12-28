import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Download, Search } from "lucide-react";
import { BranchFilter } from "@/components/admin/BranchFilter";
import { CreditLimitDialog } from "@/components/admin/credit/CreditLimitDialog";
import { CreditPaymentDialog } from "@/components/admin/credit/CreditPaymentDialog";
import { CustomerCreditDialog } from "@/components/admin/credit/CustomerCreditDialog";
import { DebtorList } from "@/components/admin/credit/DebtorList";
import { ReminderDialog } from "@/components/admin/credit/ReminderDialog";
import { RemovePaymentDialog } from "@/components/admin/credit/RemovePaymentDialog";
import { shareStatement } from "@/components/admin/credit/statementPdf";
import { OrderDetailDialog } from "@/components/admin/OrderDetailDialog";
import { KpiCard } from "@/components/admin/reports/KpiCard";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import {
  debtors, DUE_SOON_DAYS, listed, loadCredit, loadFollowUps, loadRemoved, summary, type Account, type CreditFilter, type CreditSale, type Debtor, type FollowUp,
  type PaidLine, type RemovedPayment,
} from "@/lib/credit";
import { EVERYONE, limitFor, loadLimits, type Limits } from "@/lib/creditLimit";
import { downloadCSV, formatInt, formatRWF } from "@/lib/reportAggregations";
import { loadStaffNames } from "@/lib/staffNames";

const PAGE = 50;
const customers = (n: number) => `${n} ${n === 1 ? "customer" : "customers"}`;

export default function CreditManagement() {
  const queryClient = useQueryClient();
  const [data, setData] = useState<{ sales: CreditSale[]; accounts: Account[]; removed: RemovedPayment[] | null; followUps: FollowUp[] | null; limits: Limits | null; at: Date } | null>(null);
  const [failed, setFailed] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const [branch, setBranch] = useState("all");
  const [filter, setFilter] = useState<CreditFilter>("owing");
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [openKey, setOpenKey] = useState<string | null>(null);
  // Kept as it was when the form opened, so the amounts in it do not change while someone is typing.
  const [paying, setPaying] = useState<Debtor | null>(null);
  const [reminding, setReminding] = useState<Debtor | null>(null);
  const [removing, setRemoving] = useState<PaidLine | null>(null);
  const [limiting, setLimiting] = useState<{ key: string; name: string | null } | null>(null);
  const [saleId, setSaleId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [credit, removed, followUps, limits] = await Promise.all([loadCredit(), loadRemoved(), loadFollowUps(), loadLimits()]);
      setData({ ...credit, removed, followUps, limits, at: new Date() });
    } catch (e) {
      console.error("Could not load the credit sales", e);
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
    loadStaffNames().then(setNames).catch(() => undefined);
  }, [load]);
  const changed = () => {
    void load();
    ["dashboard", "admin-menu-counts", "pos-day-summary", "admin-calendar"].forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] }));
  };

  const all = useMemo(
    () => (data ? debtors(data.sales.filter((s) => branch === "all" || s.location_id === branch), data.accounts, data.at) : []), [data, branch]);
  const totals = useMemo(() => summary(all, data?.at ?? new Date()), [all, data]);
  const list = useMemo(() => listed(all, filter, search), [all, filter, search]);
  useEffect(() => setShown(PAGE), [filter, search, branch]);

  const ready = !!data?.removed;
  const canRemind = !!data?.followUps;
  const opened = all.find((d) => d.key === openKey);
  const exportCsv = () => downloadCSV(`credit-${format(new Date(), "yyyy-MM-dd")}.csv`, list.map((d) => ({
    Customer: d.name, Phone: d.phone ?? "", Owes: d.owed, "Open sales": d.open.map((s) => `#${s.order_number}`).join(" "),
    "Pay by": d.due ?? "", "Days late": Math.max(0, d.late),
    "Last payment": d.lastPayment ? format(new Date(d.lastPayment.at), "yyyy-MM-dd") : "", "Last amount": d.lastPayment?.amount ?? "",
  })));

  const statement = (d: Debtor) => shareStatement(d).catch((e) => {
    console.error("Statement", e);
    toast({ title: "The statement could not be made", description: "Please try again.", variant: "destructive" });
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex-1 font-serif text-2xl font-semibold">Credit Management</h1>
        <BranchFilter value={branch} onChange={setBranch} className="w-[160px]" />
        {data?.limits && (
          <Button variant="outline" onClick={() => setLimiting({ key: EVERYONE, name: null })}>
            Usual limit: {data.limits.has(EVERYONE) ? formatInt(data.limits.get(EVERYONE)!) : "none"}
          </Button>
        )}
        {data && list.length > 0 && <Button variant="outline" onClick={exportCsv}><Download className="mr-2 h-4 w-4" /> Export</Button>}
      </div>

      {failed && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/50 bg-destructive/5 p-4 text-sm">
          {data ? "The newest payments could not be loaded, so these amounts may be old." : "The credit sales could not be loaded, so none are shown."}
          <Button size="sm" variant="outline" onClick={load}>Try again</Button>
        </div>
      )}
      {data && !ready && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          Payments can be recorded here once the credit database update has been run in Supabase.
        </p>
      )}
      {data && ready && !canRemind && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          Reminders and pay-by dates work once their database update has been run in Supabase. Until then every sale counts as due after 30 days.
        </p>
      )}
      {data && canRemind && !data.limits && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          Credit limits work once their database update has been run in Supabase.
        </p>
      )}
      {!data ? !failed && <p className="py-16 text-center text-sm text-muted-foreground">Loading the credit sales…</p> : (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <KpiCard label="Customers owe you" value={formatRWF(totals.owed)}
              sub={`${customers(totals.customers)}, ${totals.openSales} ${totals.openSales === 1 ? "sale" : "sales"}`} />
            <KpiCard label="Past the date" value={formatRWF(totals.late)}
              sub={totals.lateCustomers ? `${customers(totals.lateCustomers)}, tap to see` : "Nobody is late"}
              onClick={totals.lateCustomers ? () => setFilter("late") : undefined} />
            <KpiCard label={`Due in ${DUE_SOON_DAYS} days`} value={formatRWF(totals.soon)}
              sub={totals.soonCustomers ? `${customers(totals.soonCustomers)}, tap to see` : "Nothing due"}
              onClick={totals.soonCustomers ? () => setFilter("soon") : undefined} />
            <KpiCard label={`Received in ${format(data.at, "MMMM")}`} value={formatRWF(totals.received)}
              sub={`${totals.receivedCount} ${totals.receivedCount === 1 ? "payment" : "payments"}`} />
          </div>
          {totals.owed > 0 && (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-lg border bg-card p-4 lg:grid-cols-4">
              {totals.ages.map(({ label, amount }, i) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="text-sm font-semibold tabular-nums">{formatInt(amount)}</dd>
                  <div className="mt-1 h-1.5 overflow-hidden rounded bg-muted">
                    <div className={["h-full bg-primary/60", "h-full bg-amber-500", "h-full bg-orange-600", "h-full bg-destructive"][i]} style={{ width: `${(amount / totals.owed) * 100}%` }} />
                  </div>
                </div>
              ))}
            </dl>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Search customers" placeholder="Search name, phone or sale number" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
            </div>
            <div className="flex flex-wrap gap-2">
              <ChipButton on={filter === "owing"} onClick={() => setFilter("owing")}>Owing {totals.customers}</ChipButton>
              <ChipButton on={filter === "late"} onClick={() => setFilter("late")}>Late {totals.lateCustomers}</ChipButton>
              <ChipButton on={filter === "soon"} onClick={() => setFilter("soon")}>Due this week {totals.soonCustomers}</ChipButton>
              <ChipButton on={filter === "paid"} onClick={() => setFilter("paid")}>Paid up {all.length - totals.customers}</ChipButton>
            </div>
          </div>

          {list.length === 0 ? (
            <p className="rounded-lg border bg-card py-12 text-center text-sm text-muted-foreground">
              {search ? "No customer fits this search." : { owing: "Nobody owes you money.", late: "Nobody is late.", soon: "Nothing is due this week.", paid: "Nobody has paid off a credit sale yet." }[filter]}
            </p>
          ) : <DebtorList rows={list.slice(0, shown)} ready={ready} onOpen={(d) => setOpenKey(d.key)} onPay={setPaying} onRemind={canRemind ? setReminding : undefined} />}
          {list.length > shown && <Button variant="outline" className="w-full" onClick={() => setShown(shown + PAGE)}>Show more, {list.length - shown} left</Button>}
        </>
      )}

      {opened && (
        <CustomerCreditDialog debtor={opened} names={names} ready={ready}
          removed={(data?.removed ?? []).filter((r) => opened.sales.some((s) => s.id === r.order_id))}
          followUps={(data?.followUps ?? []).filter((f) => opened.sales.some((s) => s.id === f.order_id))}
          limit={data?.limits ? limitFor(data.limits, opened.key) : undefined} onLimit={() => setLimiting({ key: opened.key, name: opened.name })}
          onRemind={canRemind ? () => setReminding(opened) : undefined} onStatement={() => void statement(opened)}
          onClose={() => setOpenKey(null)} onPay={() => setPaying(opened)} onOpenSale={setSaleId} onRemove={setRemoving} />
      )}
      {paying && <CreditPaymentDialog debtor={paying} onClose={() => setPaying(null)} onSaved={changed} />}
      {reminding && <ReminderDialog debtor={reminding} onClose={() => setReminding(null)} onSaved={changed} />}
      {limiting && data?.limits && (
        <CreditLimitDialog customer={limiting} limits={data.limits} onClose={() => setLimiting(null)} onSaved={() => { setLimiting(null); void load(); }} />
      )}
      {removing && (
        <RemovePaymentDialog payment={removing} onClose={() => setRemoving(null)}
          onRemoved={() => { setRemoving(null); toast({ title: "Payment removed", description: "The customer owes this money again." }); changed(); }} />
      )}
      <OrderDetailDialog orderId={saleId} open={!!saleId} onOpenChange={(open) => !open && setSaleId(null)} onOrderChanged={changed} />
    </div>
  );
}
