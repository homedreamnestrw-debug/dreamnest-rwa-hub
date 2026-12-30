import { useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Ban, CalendarPlus, Download, Image as ImageIcon, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { VoucherCard } from "@/components/voucher/VoucherCard";
import { toast } from "@/hooks/use-toast";
import { canCancelSold, loadEGiftUses, logEGiftPrint, mustSend, stateOf, type EGift, type EGiftEvent } from "@/lib/eGift";
import { methodLabel } from "@/lib/pos";
import { formatInt, formatRWF } from "@/lib/reportAggregations";
import { downloadVoucherPdf, downloadVoucherPng } from "@/lib/voucherExport";
import { cn } from "@/lib/utils";
import { EGiftStateTag } from "./EGiftState";

const when = (at: string) => format(new Date(at), "d MMM yyyy, HH:mm");

export function EGiftDialog({ card, events, names, now, onClose, onOpenOrder, onDecide, onSend, onMoreTime, onCancel, onPrinted }: {
  card: EGift; events: EGiftEvent[]; names: Record<string, string>; now: Date; onClose: () => void; onOpenOrder: (id: string) => void; onDecide?: () => void; onSend?: () => void; onMoreTime?: () => void; onCancel?: () => void; onPrinted?: () => void;
}) {
  const art = useRef<HTMLDivElement>(null);
  const uses = useQuery({ queryKey: ["egift-uses", card.id, card.balance], queryFn: () => loadEGiftUses(card.id) });
  const state = stateOf(card, now);
  const paid = card.payment_approved;
  const cancelled = paid && state === "refused";
  const atCounter = !!card.sold_location_id;
  const by = (id?: string | null) => (id ? ` by ${names[id] ?? "a former colleague"}` : "");
  const save = (make: typeof downloadVoucherPdf) => {
    if (!art.current) return;
    make(art.current, card.code).then(() => {
      if (onPrinted && state === "usable") void logEGiftPrint(card.id).then(onPrinted).catch(() => undefined);
    }, () => toast({ title: "The file could not be made", description: "Please try again.", variant: "destructive" }));
  };

  type Step = { key: string; at: string; title: ReactNode; detail: string; amount?: number };
  const order = (u: { orders: { id: string; order_number: number } | null }) => (u.orders
    ? <button type="button" className="underline underline-offset-4 hover:text-primary" onClick={() => onOpenOrder(u.orders!.id)}>order #{u.orders.order_number}</button> : "an order");
  const steps: Step[] = [
    { key: "bought", at: card.created_at, title: `Bought by ${card.buyer_name}`, detail: methodLabel(card.payment_method) },
    ...(paid ? [{ key: "paid", at: card.payment_approved_at ?? card.created_at, title: `${atCounter ? "Sold at the counter" : "Approved"}${by(card.payment_approved_by)}`,
      detail: card.payment_reference ? `Reference ${card.payment_reference}` : "", amount: card.amount }] : []),
    ...(card.refused_at ? [{ key: "refused", at: card.refused_at, title: `${cancelled ? "Cancelled, money given back" : "Refused"}${by(card.refused_by)}`, detail: card.refused_reason ?? "", ...(cancelled && { amount: -card.amount }) }] : []),
    ...(uses.data ?? []).flatMap((u): Step[] => [
      { key: u.id, at: u.created_at, title: <>Used on {order(u)}</>, detail: u.orders?.channel === "online" ? "Online" : "At the shop", amount: -u.amount_used },
      ...(u.returned_at ? [{ key: `${u.id}-back`, at: u.returned_at, title: <>Money back from {order(u)}</>, detail: "The order was cancelled", amount: u.amount_used }] : []),
    ]),
    ...events.filter((e) => e.voucher_id === card.id).map((e): Step => {
      const to = e.sent_to === "buyer" ? card.buyer_name : card.recipient_name;
      const title = {
        email: `${e.ok ? "Emailed" : "Email not sent"} to ${to}`, whatsapp: `Opened in WhatsApp for ${to}`, reminder: `Reminder opened in WhatsApp for ${to}`,
        print: "Saved as a file to print or hand over",
        more_time: `More time, until ${e.new_end ? format(new Date(e.new_end), "d MMM yyyy") : ""}`,
      }[e.kind];
      return { key: e.id, at: e.created_at, title, detail: [names[e.created_by ?? ""], e.note].filter(Boolean).join(": ") };
    }),
  ].sort((a, b) => a.at.localeCompare(b.at));

  const contact = (label: string, name: string, phone: string | null, email: string | null) => (
    <div className="min-w-0 text-sm">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="break-words font-medium">{name}</p>
      {phone && <p><a className="hover:underline" href={`tel:${phone.replace(/[^\d+]/g, "")}`}>{phone}</a></p>}
      {email && <p className="break-words text-muted-foreground">{email}</p>}
    </div>
  );
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">eGift Card for {card.recipient_name} <EGiftStateTag card={card} now={now} /></DialogTitle>
          <DialogDescription>
            {paid && !cancelled ? `${formatRWF(card.balance)} left of ${formatRWF(card.amount)}, use before ${format(new Date(card.expires_at), "d MMMM yyyy")}` : formatRWF(card.amount)}
          </DialogDescription>
        </DialogHeader>
        {paid && !cancelled && (
          <>
            <div className="min-w-0 overflow-hidden rounded-xl">
              <VoucherCard artworkRef={art} amount={card.amount} code={card.code} recipient={card.recipient_name} from={card.buyer_name}
                validUntil={card.expires_at} message={card.personal_message} />
            </div>
            {!card.code && <p className="text-sm text-muted-foreground">Only an admin and the customer can see the code. The printed card does not show it.</p>}
            {onSend && mustSend(card, now) && (
              <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">The customer does not have the code yet. Send the card, or save it to print and hand over.</p>
            )}
            <div className="flex flex-wrap gap-2">
              {onSend && state === "usable" && <Button size="sm" onClick={onSend}><MessageCircle className="mr-2 h-4 w-4" /> Send</Button>}
              {onMoreTime && (state === "usable" || state === "ended") && <Button size="sm" variant="outline" onClick={onMoreTime}><CalendarPlus className="mr-2 h-4 w-4" /> Give more time</Button>}
              <Button size="sm" variant="outline" onClick={() => save(downloadVoucherPdf)}><Download className="mr-2 h-4 w-4" /> PDF</Button>
              <Button size="sm" variant="outline" onClick={() => save(downloadVoucherPng)}><ImageIcon className="mr-2 h-4 w-4" /> Picture</Button>
              {onCancel && canCancelSold(card, now) && <Button size="sm" variant="outline" onClick={onCancel}><Ban className="mr-2 h-4 w-4" /> Cancel the card</Button>}
            </div>
          </>
        )}
        {onDecide && state === "waiting" && <Button onClick={onDecide}>Check payment</Button>}
        <div className="grid grid-cols-2 gap-4 rounded-lg border p-3">
          {contact("Buyer", card.buyer_name, card.buyer_phone, card.buyer_email)}
          {contact("For", card.recipient_name, card.recipient_phone, card.recipient_email)}
          {card.personal_message && !paid && <p className="col-span-2 break-words text-sm italic">“{card.personal_message}”</p>}
        </div>
        <section>
          <h3 className="mb-1 text-sm font-semibold">What happened with this card</h3>
          <ul className="rounded-lg border px-3">
            {steps.map((s) => (
              <li key={s.key} className="flex items-start justify-between gap-3 border-b py-2.5 text-sm last:border-0">
                <div className="min-w-0">
                  <p className="font-medium">{s.title}</p>
                  <p className="break-words text-xs text-muted-foreground">{[when(s.at), s.detail].filter(Boolean).join(", ")}</p>
                </div>
                {s.amount !== undefined && (
                  <span className={cn("shrink-0 font-semibold tabular-nums", s.amount > 0 && "text-emerald-700")}>{s.amount > 0 ? "+" : "−"}{formatInt(Math.abs(s.amount))}</span>
                )}
              </li>
            ))}
          </ul>
          {uses.isError && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              The orders paid with this card could not be loaded. <button type="button" className="underline" onClick={() => void uses.refetch()}>Try again</button>
            </p>
          )}
        </section>
      </DialogContent>
    </Dialog>
  );
}
