import type { ReactNode } from "react";
import { format } from "date-fns";
import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { payments, removedOnce, saleItems, type Debtor, type PaidLine, type RemovedPayment } from "@/lib/credit";
import { stillOwed } from "@/lib/dayBoard";
import { methodLabel } from "@/lib/pos";
import { formatInt, formatRWF } from "@/lib/reportAggregations";
import { phoneHref } from "@/lib/shopDetails";
import { cn } from "@/lib/utils";

interface Props {
  debtor: Debtor;
  removed: RemovedPayment[];
  names: Record<string, string>;
  /** False until the database update has been run. */
  ready: boolean;
  onClose: () => void;
  onPay: () => void;
  onOpenSale: (id: string) => void;
  onRemove: (payment: PaidLine) => void;
}

const when = (iso: string) => format(new Date(iso), "d MMM yyyy");

/** Everything between the shop and one customer: sales on credit, payments, and payments that were taken back. */
export function CustomerCreditDialog({ debtor, removed, names, ready, onClose, onPay, onOpenSale, onRemove }: Props) {
  const number = new Map(debtor.sales.map((s) => [s.id, s.order_number]));
  const by = (id: string | null, verb: string) => (id && names[id] ? `, ${verb} ${names[id]}` : "");
  const lines: { key: string; at: string; node: ReactNode }[] = [
    ...debtor.sales.map((s) => {
      const owed = stillOwed(s);
      return {
        key: s.id, at: s.created_at, node: (
          <Line title={<button type="button" className="text-left font-medium underline-offset-4 hover:underline" onClick={() => onOpenSale(s.id)}>Sale #{s.order_number}</button>}
            detail={`${when(s.created_at)}${by(s.served_by, "sold by")}${s.order_items.length ? `. ${saleItems(s)}` : ""}`}
            amount={formatInt(Number(s.total))} under={owed ? `${formatInt(owed)} open` : "Paid"} late={owed > 0} />
        ),
      };
    }),
    ...payments(debtor.sales).map((p) => ({
      key: p.id, at: p.at, node: (
        <Line title={<span className="font-medium">Paid with {methodLabel(p.method)}</span>}
          detail={[`${when(p.at)}${by(p.receivedBy, "received by")}`, `for ${p.orders.map((id) => `#${number.get(id)}`).join(", ")}`, p.reference && `ref ${p.reference}`, p.note].filter(Boolean).join(". ")}
          amount={`−${formatInt(p.amount)}`} good
          under={ready && <button type="button" className="text-muted-foreground underline underline-offset-4 hover:text-destructive" onClick={() => onRemove(p)}>Remove</button>} />
      ),
    })),
    ...removedOnce(removed).map((r) => ({
      key: `removed-${r.id}`, at: r.removed_at, node: (
        <Line title={<span className="text-muted-foreground">Payment removed</span>}
          detail={`${when(r.removed_at)}${by(r.removed_by, "by")}. ${methodLabel(r.payment_method)} of ${when(r.received_at)}: ${r.reason}`}
          amount={<s className="font-normal text-muted-foreground">{formatInt(r.amount)}</s>} />
      ),
    })),
  ];
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex max-h-[92vh] max-w-xl flex-col">
        <DialogHeader>
          <DialogTitle>{debtor.name}</DialogTitle>
          <DialogDescription>
            {debtor.owed ? `Owes ${formatRWF(debtor.owed)}, the oldest sale is ${debtor.age} ${debtor.age === 1 ? "day" : "days"} old` : "Everything is paid"}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          {debtor.owed > 0 && ready && <Button onClick={onPay}>Take payment</Button>}
          {debtor.phone && <Button variant="outline" asChild><a href={phoneHref(debtor.phone)}><Phone className="mr-2 h-4 w-4" /> {debtor.phone}</a></Button>}
        </div>
        <ul className="min-h-0 overflow-y-auto rounded-lg border px-3">
          {lines.sort((a, b) => b.at.localeCompare(a.at)).map((l) => <li key={l.key} className="border-b py-3 last:border-0">{l.node}</li>)}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

function Line({ title, detail, amount, under, good, late }: { title: ReactNode; detail: string; amount: ReactNode; under?: ReactNode; good?: boolean; late?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3 text-sm">
      <div className="min-w-0">
        {title}
        <p className="break-words text-xs text-muted-foreground">{detail}</p>
      </div>
      <div className="shrink-0 text-right">
        <p className={cn("font-semibold tabular-nums", good && "text-emerald-700")}>{amount}</p>
        {under && <div className={cn("text-xs", late ? "text-amber-800" : "text-muted-foreground")}>{under}</div>}
      </div>
    </div>
  );
}
