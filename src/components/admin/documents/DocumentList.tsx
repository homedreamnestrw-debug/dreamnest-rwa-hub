import type { ReactNode } from "react";
import { differenceInCalendarDays, format } from "date-fns";
import { Button } from "@/components/ui/button";
import { customerName, customerPhone } from "@/lib/orderCustomer";
import { DOC_LABEL, docDate, docItemsText, docName, docPhone, docStage, docTag, goodsLeft, owedOn, paidOn, type BareOrder, type Doc } from "@/lib/documents";
import { formatInt } from "@/lib/reportAggregations";
import { cn } from "@/lib/utils";

const LOOK = { green: "bg-emerald-100 text-emerald-900", amber: "bg-amber-100 text-amber-900", blue: "bg-sky-100 text-sky-900", grey: "bg-muted text-foreground", red: "bg-red-100 text-red-900" };
const Tag = ({ look, text }: { look: keyof typeof LOOK; text: string }) => <span className={cn("inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium", LOOK[look])}>{text}</span>;

function day(d: Date, now: Date) {
  const days = differenceInCalendarDays(now, d);
  return days === 0 ? "today" : days === 1 ? "yesterday" : format(d, "d MMM yyyy");
}

/** What the shop knows of a document it is waiting for. */
const follow = (d: Doc, now: Date, stage: string) => (!["money", "answer"].includes(stage) || !d.document_links ? []
  : [d.document_links.first_opened_at && "Opened", d.document_links.reminded_at && `Reminded ${day(new Date(d.document_links.reminded_at), now)}`]);

export type Row = { doc: Doc; bare?: undefined } | { doc?: undefined; bare: BareOrder };

export function DocumentList({ rows, now, canSave, canSell, branchName, busy, onOpen, onSale, onHandOver, onMoney, onRemind, onMake }: {
  rows: Row[]; now: Date; canSave: boolean; canSell: boolean; onSale: (d: Doc) => void; onHandOver: (d: Doc) => void; branchName: (id: string | null) => string; busy: string | null;
  onOpen: (id: string) => void; onMoney: (d: Doc) => void; onRemind: (d: Doc) => void; onMake: (o: BareOrder) => void;
}) {
  const row = (key: string, r: { number: ReactNode; kind: string; name: string; phone: string | null; items: string; place: string; total: number; tag: ReactNode; more?: string; actions: ReactNode; open?: () => void }) => (
    <li key={key} className="grid gap-x-4 gap-y-2 p-3 text-sm lg:grid-cols-[9.5rem_1fr_1.4fr_9.5rem_13rem] lg:items-center">
      <div className="flex items-baseline justify-between gap-3 lg:block">{r.number}<p className="text-xs text-muted-foreground">{r.kind}</p></div>
      <button type="button" tabIndex={-1} disabled={!r.open} onClick={r.open} className="min-w-0 text-left">
        <span className="block truncate font-medium">{r.name}</span>
        <span className="block truncate text-xs text-muted-foreground">{r.phone ?? "No phone"}</span>
      </button>
      <div className="min-w-0"><p className="line-clamp-2 break-words">{r.items}</p><p className="truncate text-xs text-muted-foreground">{r.place}</p></div>
      <div className="flex flex-wrap items-center justify-between gap-2 lg:block lg:space-y-1">
        <p className="font-semibold tabular-nums">{formatInt(r.total)}</p>{r.tag}{r.more && <p className="text-xs tabular-nums text-muted-foreground">{r.more}</p>}
      </div>
      <div className="flex gap-2 lg:justify-end">{r.actions}</div>
    </li>
  );
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {rows.map(({ doc: d, bare: o }) => {
        if (!d) {
          const online = o.channel === "online";
          return row(o.id, {
            number: <span className="font-semibold">{online ? "Order" : "Sale"} #{o.order_number}</span>, kind: day(new Date(o.created_at), now),
            name: customerName(o), phone: customerPhone(o), items: docItemsText(o.order_items.map((i) => ({ quantity: i.quantity, description: i.products?.name ?? "deleted product" }))),
            place: branchName(o.location_id), total: Number(o.total), tag: <Tag look="grey" text={online ? "No invoice yet" : "No receipt yet"} />,
            actions: canSave && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => onMake(o)} className="w-full lg:w-auto">{busy === o.id ? "Making it…" : online ? "Make the invoice" : "Make the receipt"}</Button>,
          });
        }
        const stage = docStage(d), owed = owedOn(d);
        const sale = d.orders ? `${d.orders.channel === "online" ? "Order" : "Sale"} #${d.orders.order_number}, ` : "";
        return row(d.id, {
          number: <button type="button" onClick={() => onOpen(d.id)} className="font-semibold underline-offset-4 hover:underline">{d.document_number}</button>,
          kind: `${DOC_LABEL[d.document_type]}, ${day(docDate(d), now)}`, name: docName(d), phone: docPhone(d), items: docItemsText(d.invoice_items) || "No products",
          place: `${sale}${branchName(d.location_id)}`, total: Number(d.total), tag: <Tag {...docTag(d, now)} />, more: [stage === "goods" && `${goodsLeft(d).reduce((sum, g) => sum + g.to_give, 0)} to hand over`, owed > 0 && paidOn(d) > 0 && `${formatInt(owed)} still to pay`, ...follow(d, now, stage)].filter(Boolean).join(". "), open: () => onOpen(d.id),
          actions: (
            <>
              {canSave && ["money", "answer"].includes(stage) ? <Button size="sm" variant="outline" className="flex-1 lg:flex-none" onClick={() => onRemind(d)}>Remind</Button>
                : <Button size="sm" variant={stage === "send" ? "default" : "outline"} className="flex-1 lg:flex-none" onClick={() => onOpen(d.id)}>{stage === "send" ? "Check and send" : "Open"}</Button>}
              {canSell && stage === "accepted" && <Button size="sm" className="flex-1 lg:flex-none" onClick={() => onSale(d)}>Make the invoice</Button>}
              {stage === "goods" && <Button size="sm" className="flex-1 lg:flex-none" onClick={() => onHandOver(d)}>Hand over</Button>}
              {canSave && stage === "money" && <Button size="sm" className="flex-1 lg:flex-none" onClick={() => onMoney(d)}>Money received</Button>}
            </>
          ),
        });
      })}
    </ul>
  );
}
