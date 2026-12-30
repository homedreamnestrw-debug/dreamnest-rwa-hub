import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Download, Search } from "lucide-react";
import { CancelEGiftDialog } from "@/components/admin/egift/CancelEGiftDialog";
import { DecideEGiftDialog } from "@/components/admin/egift/DecideEGiftDialog";
import { EGiftDialog } from "@/components/admin/egift/EGiftDialog";
import { EGiftList } from "@/components/admin/egift/EGiftList";
import { MoreTimeDialog } from "@/components/admin/egift/MoreTimeDialog";
import { SendEGiftDialog } from "@/components/admin/egift/SendEGiftDialog";
import { OrderDetailDialog } from "@/components/admin/OrderDetailDialog";
import { KpiCard } from "@/components/admin/reports/KpiCard";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { eGiftSummary, emailEGift, ENDS_SOON_DAYS, listedCards, loadEGifts, stateOf, type EGift, type EGiftFilter } from "@/lib/eGift";
import { methodLabel } from "@/lib/pos";
import { downloadCSV, formatRWF } from "@/lib/reportAggregations";
import { loadStaffNames } from "@/lib/staffNames";

const PAGE = 50;
const cards = (n: number) => `${n} ${n === 1 ? "card" : "cards"}`;
const FILTERS: [EGiftFilter, string][] = [["all", "All"], ["waiting", "To approve"], ["usable", "Can be used"], ["used", "Used up"], ["send", "To send"], ["soon", "Ending soon"], ["ended", "Ended"], ["refused", "Refused"]];
const STATE_NAMES = Object.fromEntries(FILTERS);

export default function AdminGiftVouchers() {
  const queryClient = useQueryClient();
  const { isAdmin } = useAuth();
  const { data, isError, refetch, dataUpdatedAt } = useQuery({ queryKey: ["admin-egift-cards"], queryFn: loadEGifts });
  const { data: names = {} } = useQuery({ queryKey: ["staff-names"], queryFn: loadStaffNames });
  const [params] = useSearchParams();
  const [filter, setFilter] = useState<EGiftFilter>(params.get("view") === "soon" || params.get("view") === "send" ? params.get("view") as EGiftFilter : "all");
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [openId, setOpenId] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<EGift | null>(null);
  const [sending, setSending] = useState<EGift | null>(null);
  const [extending, setExtending] = useState<EGift | null>(null);
  const [cancelling, setCancelling] = useState<EGift | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);

  const now = useMemo(() => new Date(dataUpdatedAt || Date.now()), [dataUpdatedAt]);
  const all = useMemo(() => data?.cards ?? [], [data]);
  const totals = useMemo(() => eGiftSummary(all, now), [all, now]);
  const list = useMemo(() => listedCards(all, filter, search, now), [all, filter, search, now]);
  const opened = all.find((g) => g.id === openId);
  const canDecide = isAdmin && !!data?.ready;
  const events = data?.events ?? [];
  // Sending shows the code, so only admins do it.
  const canSend = isAdmin && !!data?.events;
  // The email service that can write to one person also saves its results, so a saved result means it is live.
  const canEmail = isAdmin && events.some((e) => e.kind === "email");

  const pick = (f: EGiftFilter) => { setFilter(f); setShown(PAGE); };
  const changed = () => {
    ["admin-egift-cards", "egift-uses", "dashboard", "admin-menu-counts"].forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] }));
  };
  const decided = async (card: EGift, approved: boolean) => {
    setDeciding(null);
    changed();
    if (!approved) return void toast({ title: "Card refused", description: "Your reason is saved with the card." });
    toast({ title: "Card approved", description: `${card.recipient_name} can use it now.` });
    const mail = await emailEGift(card);
    if (mail === "failed") {
      toast({ title: "The card works, but an email was not sent", description: "Send the card on WhatsApp instead: press Send beside it.", variant: "destructive" });
    } else if (mail === "sent") toast({ title: "Card approved and emailed", description: [card.buyer_email, card.recipient_email].filter(Boolean).join(" and ") });
    else if (mail === "none") toast({ title: "Card approved", description: "No email address was given. Press Send beside the card to send it on WhatsApp." });
  };
  const exportCsv = () => downloadCSV(`egift-cards-${format(now, "yyyy-MM-dd")}.csv`, list.map((g) => ({
    ...(isAdmin && { Code: g.payment_approved ? g.code : "" }), State: STATE_NAMES[stateOf(g, now)], Amount: g.amount, Left: g.balance,
    Buyer: g.buyer_name, "Buyer phone": g.buyer_phone ?? "", For: g.recipient_name, "Paid with": methodLabel(g.payment_method), Reference: g.payment_reference ?? "",
    Bought: format(new Date(g.created_at), "yyyy-MM-dd"), Approved: g.payment_approved_at ? format(new Date(g.payment_approved_at), "yyyy-MM-dd") : "",
    "Use before": g.payment_approved ? format(new Date(g.expires_at), "yyyy-MM-dd") : "",
  })));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex-1 font-serif text-2xl font-semibold">eGift Cards</h1>
        {list.length > 0 && <Button variant="outline" onClick={exportCsv}><Download className="mr-2 h-4 w-4" /> Export</Button>}
      </div>

      {isError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/50 bg-destructive/5 p-4 text-sm">
          {data ? "The newest cards could not be loaded, so this list may be old." : "The eGift Cards could not be loaded, so none are shown."}
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Try again</Button>
        </div>
      )}
      {data && !data.ready && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          Customers can buy eGift Cards, and you can approve them, once the eGift Card database update has been run in Supabase.
        </p>
      )}
      {data?.ready && !data.events && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          Sending, reminders and more time work once their database update has been run in Supabase.
        </p>
      )}
      {!data ? !isError && <p className="py-16 text-center text-sm text-muted-foreground">Loading the eGift Cards…</p> : (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <KpiCard label="To approve" value={String(totals.counts.waiting)} sub={totals.counts.waiting ? `${formatRWF(totals.waiting)}, tap to see` : "Nothing is waiting"}
              onClick={totals.counts.waiting ? () => pick("waiting") : undefined} />
            <KpiCard label="Still to be spent" value={formatRWF(totals.left)} sub={`${cards(totals.counts.usable)} customers can use`} />
            <KpiCard label={`Ending in ${ENDS_SOON_DAYS} days`} value={formatRWF(totals.soon.left)} sub={totals.soon.count ? `${cards(totals.soon.count)}, tap to see` : "None"}
              onClick={totals.soon.count ? () => pick("soon") : undefined} />
            <KpiCard label={`Sold in ${format(now, "MMMM")}`} value={formatRWF(totals.sold.amount)} sub={cards(totals.sold.count)} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Search eGift Cards" placeholder={isAdmin ? "Search code, name or phone" : "Search name or phone"} value={search}
                onChange={(e) => { setSearch(e.target.value); setShown(PAGE); }} className="pl-10" />
            </div>
            <div className="flex flex-wrap gap-2">
              {FILTERS.filter(([id]) => id !== "send" || totals.counts.send > 0 || filter === "send").map(([id, label]) => <ChipButton key={id} on={filter === id} onClick={() => pick(id)}>{label} {totals.counts[id]}</ChipButton>)}
            </div>
          </div>

          {list.length === 0 ? (
            <p className="rounded-lg border bg-card py-12 text-center text-sm text-muted-foreground">
              {search ? "No card fits this search." : filter === "all" ? "No eGift Card has been bought yet." : "There are no cards here."}
            </p>
          ) : <EGiftList rows={list.slice(0, shown)} now={now} onOpen={(g) => setOpenId(g.id)} onDecide={canDecide ? setDeciding : undefined}
            onSend={canSend ? setSending : undefined} onMoreTime={canSend ? setExtending : undefined} />}
          {list.length > shown && <Button variant="outline" className="w-full" onClick={() => setShown(shown + PAGE)}>Show more, {list.length - shown} left</Button>}
        </>
      )}

      {opened && (
        <EGiftDialog card={opened} events={events} names={names} now={now} onClose={() => setOpenId(null)} onOpenOrder={setOrderId}
          onDecide={canDecide ? () => { setOpenId(null); setDeciding(opened); } : undefined}
          onSend={canSend ? () => setSending(opened) : undefined} onMoreTime={canSend ? () => setExtending(opened) : undefined}
          onPrinted={canSend ? changed : undefined}
          onCancel={isAdmin ? () => { setOpenId(null); setCancelling(opened); } : undefined} />
      )}
      {deciding && <DecideEGiftDialog card={deciding} onClose={() => { setDeciding(null); changed(); }} onDecided={(ok) => void decided(deciding, ok)} />}
      {sending && <SendEGiftDialog card={sending} events={events} now={now} canEmail={canEmail} onClose={() => setSending(null)} onSaved={changed} />}
      {cancelling && (
        <CancelEGiftDialog card={cancelling} onClose={() => { setCancelling(null); changed(); }}
          onCancelled={() => { setCancelling(null); changed(); toast({ title: "Card cancelled", description: "Its code no longer works." }); }} />
      )}
      {extending && (
        <MoreTimeDialog card={extending} now={now} onClose={() => setExtending(null)}
          onSaved={(until) => { setExtending(null); changed(); toast({ title: "More time given", description: `The card can be used until ${format(parseISO(until), "d MMMM yyyy")}.` }); }} />
      )}
      <OrderDetailDialog orderId={orderId} open={!!orderId} onOpenChange={(open) => !open && setOrderId(null)} onOrderChanged={changed} />
    </div>
  );
}
