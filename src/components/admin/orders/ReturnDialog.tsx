import { useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CREDIT_METHODS } from "@/lib/credit";
import { customerName } from "@/lib/orderCustomer";
import { canEmail } from "@/lib/orderMessages";
import { methodLabel } from "@/lib/pos";
import { formatRWF } from "@/lib/reportAggregations";
import { returnText, returnValue, saveReturn, splitReturn, type Back, type ReturnItem, type ReturnOrder } from "@/lib/returns";
import { Ask } from "./Ask";
import { useTellCustomer } from "./TellCustomer";

const REASONS = ["Wrong size", "Wrong colour", "Damaged or faulty", "Changed their mind"];

/** Takes one piece or everything back, with the money that goes with it. */
export function ReturnDialog({ order, items, card, branch, onClose, onChanged }: {
  order: ReturnOrder; items: ReturnItem[]; card: number; branch: string; onClose: () => void; onChanged: () => void;
}) {
  const tell = useTellCustomer();
  const goods = items.filter((i) => i.quantity > 0);
  const [back, setBack] = useState<Back>(goods.length === 1 && goods[0].quantity === 1 ? { [goods[0].id]: 1 } : {});
  const [damaged, setDamaged] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState<string | null>(null);
  const [method, setMethod] = useState("");
  const [reference, setReference] = useState("");
  // The same number for every try, so a return that was saved while the answer got lost is not saved twice.
  const id = useRef(crypto.randomUUID());

  const chosen = goods.filter((i) => back[i.id]);
  const { value, max } = returnValue(order, card, items, back);
  const amount = typed === null ? value : Number(typed);
  const split = splitReturn(order, amount);
  const wrong = !Number.isInteger(amount) || amount < 0 || amount > max;
  const set = (item: string, n: number) => { setBack((b) => ({ ...b, [item]: n })); setTyped(null); };
  const line = (label: string, n: number) => <div className="flex justify-between gap-3"><span>{label}</span><span className="font-semibold tabular-nums">{formatRWF(n)}</span></div>;

  return (
    <Ask title={`Return, order #${order.order_number}`} detail={`${customerName(order)}. The goods come back to ${branch}.`} button="Save the return" onClose={onClose}
      mails={canEmail(order)} disabled={!chosen.length || wrong || reason.trim().length < 3 || (split.money > 0 && !method)}
      onSave={async (email) => {
        const saved = await saveReturn({
          id: id.current, order: order.id, amount, money: split.money, method, reason: reason.trim(), reference: reference.trim(),
          lines: chosen.map((i) => ({ item_id: i.id, quantity: back[i.id], damaged: !!damaged[i.id] })),
        });
        toast.success(`The return of order #${order.order_number} is saved`, saved.not_in_stock
          ? { description: `${saved.not_in_stock} ${saved.not_in_stock === 1 ? "piece" : "pieces"} could not be put in the stock by itself. Add it on the Stock page.` } : undefined);
        void tell(order.id, "returned", { email, reason: returnText(items, back, split, method) });
        onClose();
        onChanged();
      }}>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">What comes back?</legend>
        {goods.map((i) => {
          const n = back[i.id] ?? 0;
          return (
            <div key={i.id} className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 text-sm"><p className="break-words font-medium">{i.name}</p><p className="text-xs text-muted-foreground">{i.quantity} on this order{i.to_give ? `. ${i.to_give} not handed over yet, those come off first` : ""}</p></div>
                <div className="flex shrink-0 items-center gap-1" role="group" aria-label={`Pieces of ${i.name}`}>
                  <Button type="button" size="icon" variant="outline" className="h-10 w-10" aria-label="One less" disabled={!n} onClick={() => set(i.id, n - 1)}><Minus className="h-4 w-4" /></Button>
                  <output className="w-9 text-center font-semibold tabular-nums">{n}</output>
                  <Button type="button" size="icon" variant="outline" className="h-10 w-10" aria-label="One more" disabled={n >= i.quantity} onClick={() => set(i.id, n + 1)}><Plus className="h-4 w-4" /></Button>
                </div>
              </div>
              {n > 0 && (
                <div className="flex flex-wrap gap-2">
                  <ChipButton on={!damaged[i.id]} onClick={() => setDamaged((d) => ({ ...d, [i.id]: false }))}>Back on the shelf</ChipButton>
                  <ChipButton on={!!damaged[i.id]} onClick={() => setDamaged((d) => ({ ...d, [i.id]: true }))}>Damaged</ChipButton>
                </div>
              )}
            </div>
          );
        })}
      </fieldset>
      <div className="space-y-2">
        <Label htmlFor="return-reason">Reason</Label>
        <Input id="return-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        <div className="flex flex-wrap gap-2">{REASONS.map((r) => <ChipButton key={r} on={reason === r} onClick={() => setReason(r)}>{r}</ChipButton>)}</div>
      </div>
      {chosen.length > 0 && (
        <>
          <div className="space-y-2">
            <Label htmlFor="return-amount">The customer gets back, RWF</Label>
            <Input id="return-amount" inputMode="numeric" value={typed ?? String(value)} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ""))} />
            <p className={wrong ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
              {wrong ? `At most ${formatRWF(max)}.` : max > value ? `These goods: ${formatRWF(value)}. With the delivery fee: ${formatRWF(max)}.` : `They paid ${formatRWF(value)} for these goods. Give less if you agreed so.`}
            </p>
          </div>
          {!wrong && split.money > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Give the money back with</p>
              <div className="flex flex-wrap gap-2">{CREDIT_METHODS.map((m) => <ChipButton key={m} on={method === m} onClick={() => setMethod(m)}>{methodLabel(m)}</ChipButton>)}</div>
              {method === "cash" && <p className="text-xs text-muted-foreground">Take it from the till of {branch}. It is counted there at Close the day.</p>}
              {method && method !== "cash" && <Input aria-label="Reference (optional)" placeholder="Reference (optional)" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />}
            </div>
          )}
          {!wrong && (
            <div className="space-y-1 rounded-lg bg-muted/60 p-3 text-sm" aria-live="polite">
              {split.debt > 0 && line("Less to pay", split.debt)}
              {split.money > 0 && line("Money to give back", split.money)}
              {split.card > 0 && line("Back on the eGift Card", split.card)}
              {amount === 0 && <p>The customer gets no money back.</p>}
              {line("The order is then worth", Number(order.total) + card - amount)}
            </div>
          )}
        </>
      )}
    </Ask>
  );
}
