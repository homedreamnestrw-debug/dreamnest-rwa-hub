import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Download, Loader2, MessageCircle } from "lucide-react";
import { EGiftStateTag } from "@/components/admin/egift/EGiftState";
import { SendEGiftDialog } from "@/components/admin/egift/SendEGiftDialog";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { VoucherCard } from "@/components/voucher/VoucherCard";
import { toast } from "@/hooks/use-toast";
import { canSellEGift, eGiftProblem, findEGift, logEGiftPrint, sellEGift, type EGift } from "@/lib/eGift";
import { COUNTER_METHODS, methodLabel, toAmount, type CounterMethod } from "@/lib/pos";
import { formatInt, formatRWF } from "@/lib/reportAggregations";
import { downloadVoucherPdf } from "@/lib/voucherExport";

const AMOUNTS = [100_000, 150_000, 300_000];
const MIN = 1_000;
const MAX = 10_000_000;

/** Sells an eGift Card at the counter, or shows what is left on one. `onUse` puts a card on the open sale. */
export function EGiftCounterDialog({ locationId, locationName, buyer, onClose, onSold, onUse }: {
  locationId: string; locationName: string; buyer: { name: string; phone: string }; onClose: () => void; onSold: () => void; onUse?: (card: EGift) => void;
}) {
  const { data: canSell, isError: sellCheckFailed, refetch } = useQuery({ queryKey: ["pos-egift-ready"], queryFn: canSellEGift, staleTime: 60_000, retry: 1 });
  const [preset, setPreset] = useState<number | null>(AMOUNTS[0]);
  const [other, setOther] = useState("");
  const [form, setForm] = useState({ buyer_name: buyer.name, buyer_phone: buyer.phone, recipient_name: "", recipient_phone: "", personal_message: "", payment_reference: "" });
  const [method, setMethod] = useState<CounterMethod | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // No answer from the database: the card may exist already, so only the very same one can be sent again.
  const [unsure, setUnsure] = useState(false);
  const [sold, setSold] = useState<EGift | null>(null);
  const [sending, setSending] = useState(false);
  // The same number for every try, so a card that was made while the answer got lost is not made twice.
  const id = useRef(crypto.randomUUID());
  const art = useRef<HTMLDivElement>(null);

  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState<{ card: EGift | null; error?: string } | null>(null);

  const amount = preset ?? toAmount(other);
  const amountOk = amount >= MIN && amount <= MAX;
  const ready = amountOk && !!method && !!form.buyer_name.trim() && !!form.buyer_phone.trim() && !!form.recipient_name.trim();
  const field = (key: keyof typeof form, label: string, props: object = {}) => (
    <div className="min-w-0 space-y-1">
      <Label htmlFor={`egift-${key}`} className="text-xs">{label}</Label>
      <Input id={`egift-${key}`} value={form[key]} disabled={saving || unsure} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} {...props} />
    </div>
  );

  const sell = async () => {
    if (!ready || saving) return;
    setSaving(true);
    setError("");
    try {
      const card = await sellEGift(id.current, locationId, { ...form, payment_reference: method === "cash" ? "" : form.payment_reference, amount, payment_method: method! });
      setUnsure(false);
      setSold(card);
      onSold();
    } catch (e) {
      const { code: known, message } = e as { code?: string; message?: string };
      setUnsure(!known);
      setError(known && message ? `Not sold. ${message}` : "The answer did not arrive. Check the connection and press Try again, which never makes a second card. If you close this, look on the eGift Cards page before you sell it again.");
    } finally {
      setSaving(false);
    }
  };

  const check = async () => {
    if (!code.trim() || checking) return;
    setChecking(true);
    try {
      setChecked({ card: await findEGift(code) });
    } catch {
      setChecked({ card: null, error: "The card could not be checked. Look at the connection and try again." });
    } finally {
      setChecking(false);
    }
  };

  const close = () => { if (unsure && !sold) onSold(); onClose(); };
  if (sold && sending) return <SendEGiftDialog card={sold} events={[]} now={new Date()} canEmail={false} onClose={() => setSending(false)} onSaved={() => undefined} />;

  const now = new Date();
  const found = checked?.card;
  const problem = found && eGiftProblem(found, now);
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) close(); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-1rem)] max-w-md overflow-y-auto p-4 [&>*]:min-w-0 sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-left">{sold ? "The card is ready" : canSell === false ? "Check an eGift Card" : "Sell an eGift Card"}</DialogTitle>
          <DialogDescription className="text-left">
            {sold ? `${formatRWF(sold.amount)} for ${sold.recipient_name}, use before ${format(new Date(sold.expires_at), "d MMMM yyyy")}` : locationName}
          </DialogDescription>
        </DialogHeader>
        {sold ? (
          <>
            <div className="min-w-0 overflow-hidden rounded-xl">
              <VoucherCard artworkRef={art} amount={sold.amount} code={sold.code} recipient={sold.recipient_name} from={sold.buyer_name}
                validUntil={sold.expires_at} message={sold.personal_message} />
            </div>
            {sold.code
              ? <Button className="h-11 w-full" onClick={() => setSending(true)}><MessageCircle className="mr-2 h-4 w-4" /> Send on WhatsApp</Button>
              : <p className="rounded-md border bg-muted/40 p-3 text-sm">An admin was told to send the code to the customer. Only they and the customer can see it. You can print the card without the code.</p>}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => {
                if (art.current) downloadVoucherPdf(art.current, sold.code).then(() => { if (sold.code && sold.view_key) void logEGiftPrint(sold.id).catch(() => undefined); }, () => toast({ title: "The file could not be made", description: "Please try again.", variant: "destructive" }));
              }}><Download className="mr-2 h-4 w-4" /> {sold.code ? "PDF to print" : "Print, no code"}</Button>
              <Button variant="outline" onClick={onClose}>Done</Button>
            </div>
          </>
        ) : (
          <>
            {sellCheckFailed && (
              <div role="alert" className="flex items-center justify-between gap-3 text-sm">Selling could not be opened. <Button size="sm" variant="outline" onClick={() => void refetch()}>Try again</Button></div>
            )}
            {canSell === false && <p className="text-sm text-muted-foreground">Selling cards here works once the eGift Card database update for the POS has been run in Supabase.</p>}
            {canSell && (
              <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void sell(); }}>
                <fieldset className="space-y-2" disabled={saving || unsure}>
                  <legend className="text-sm font-medium">Amount</legend>
                  <div className="flex flex-wrap gap-2">
                    {AMOUNTS.map((a) => <ChipButton key={a} on={preset === a} onClick={() => setPreset(a)}>{formatInt(a)}</ChipButton>)}
                    <ChipButton on={preset === null} onClick={() => setPreset(null)}>Other</ChipButton>
                  </div>
                  {preset === null && (
                    <>
                      <Input aria-label="Other amount" type="number" inputMode="numeric" min={MIN} max={MAX} placeholder="Amount in RWF" value={other} onChange={(e) => setOther(e.target.value)} autoFocus />
                      {other !== "" && !amountOk && <p className="text-xs text-destructive">Between {formatInt(MIN)} and {formatInt(MAX)}</p>}
                    </>
                  )}
                </fieldset>
                <div className="grid grid-cols-2 gap-3">
                  {field("buyer_name", "Bought by", { maxLength: 100 })}
                  {field("buyer_phone", "Phone", { type: "tel", maxLength: 40 })}
                  {field("recipient_name", "For", { maxLength: 100 })}
                  {field("recipient_phone", "Phone (optional)", { type: "tel", maxLength: 40 })}
                </div>
                {field("personal_message", "Message on the card (optional)", { maxLength: 200 })}
                <fieldset className="space-y-2" disabled={saving || unsure}>
                  <legend className="text-sm font-medium">Paid with</legend>
                  <div className="flex flex-wrap gap-2">
                    {COUNTER_METHODS.map((m) => <ChipButton key={m} on={method === m} onClick={() => setMethod(m)}>{methodLabel(m)}</ChipButton>)}
                  </div>
                </fieldset>
                {method && method !== "cash" && field("payment_reference", "Payment reference (optional)", { maxLength: 100 })}
                {method && (
                  <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                    {method === "cash" ? "Cash goes into this branch's till and is counted when the day is closed." : "Sell only when you see the money has arrived. The card can be spent right away."}
                  </p>
                )}
                {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
                <Button type="submit" className="h-11 w-full" disabled={!ready || saving}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : unsure ? "Try again" : amountOk ? `Take ${formatInt(amount)} and make the card` : "Take the money and make the card"}
                </Button>
              </form>
            )}
            <form className={canSell ? "space-y-2 border-t pt-4" : "space-y-2"} onSubmit={(e) => { e.preventDefault(); void check(); }}>
              <Label htmlFor="egift-check">Check a code</Label>
              <div className="flex gap-2">
                <Input id="egift-check" className="font-mono" autoComplete="off" value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setChecked(null); }} />
                <Button type="submit" variant="outline" disabled={!code.trim() || checking}>{checking ? <Loader2 className="h-4 w-4 animate-spin" /> : "Check"}</Button>
              </div>
              {checked && !found && <p role="alert" className="text-sm text-destructive">{checked.error ?? "No card has this code. Check each letter with the customer."}</p>}
              {found && (
                <div role="status" className="space-y-2 rounded-lg border p-3 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold tabular-nums">{problem ? problem : `${formatRWF(found.balance)} left`}</p>
                      <p className="break-words text-xs text-muted-foreground">
                        of {formatRWF(found.amount)}{found.payment_approved && `, until ${format(new Date(found.expires_at), "d MMMM yyyy")}`}, for {found.recipient_name}
                      </p>
                    </div>
                    <EGiftStateTag card={found} now={now} />
                  </div>
                  {!problem && onUse && <Button type="button" size="sm" className="w-full" onClick={() => onUse(found)}>Use it for this sale</Button>}
                </div>
              )}
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
