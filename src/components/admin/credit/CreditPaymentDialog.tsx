import { useRef, useState } from "react";
import { MessageCircle } from "lucide-react";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CREDIT_METHODS, receiptMessage, spread, takePayment, type CreditMethod, type Debtor } from "@/lib/credit";
import { methodLabel, toAmount } from "@/lib/pos";
import { whatsAppNumber } from "@/lib/purchasing";
import { formatInt, formatRWF } from "@/lib/reportAggregations";
import { whatsappChatUrl } from "@/lib/whatsapp";

/** Records one payment of a customer. It pays the oldest sale first. */
export function CreditPaymentDialog({ debtor, onClose, onSaved }: { debtor: Debtor; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<CreditMethod | null>(null);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // No answer from the database: the payment may be saved already, so only the very same one can be sent again.
  const [unsure, setUnsure] = useState(false);
  const [saved, setSaved] = useState<{ amount: number; method: CreditMethod; left: number } | null>(null);
  // The same number for every try, so a payment that was saved while the answer got lost is not saved twice.
  const batch = useRef(crypto.randomUUID());

  const paid = toAmount(amount);
  const tooMuch = paid > debtor.owed;
  // Cash is counted in the drawer of the branch that sold the goods, so one cash payment stays within one branch.
  const twoDrawers = method === "cash" && new Set(debtor.open.map((s) => s.location_id)).size > 1;
  const lines = spread(debtor.open, Math.min(paid, debtor.owed));

  const save = async () => {
    if (!method || paid <= 0 || tooMuch || twoDrawers) return;
    setSaving(true);
    setError("");
    try {
      await takePayment({ orders: debtor.open.map((s) => s.id), amount: paid, method, batch: batch.current, reference: reference.trim(), note: note.trim() });
      setSaved({ amount: paid, method, left: debtor.owed - paid });
      onSaved();
    } catch (e) {
      const { code, message } = e as { code?: string; message?: string };
      setUnsure(!code);
      setError(code && message ? `Not saved. ${message}` : "The answer did not arrive. Check the connection and press Try again, which never saves it twice. If you close this, look at the customer's last payment before you enter it again.");
    } finally {
      setSaving(false);
    }
  };

  const close = () => {
    // Shows the payment on the page if it was saved after all, so nobody enters it a second time.
    if (unsure && !saved) onSaved();
    onClose();
  };
  const number = whatsAppNumber(debtor.phone);
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) close(); }}>
      <DialogContent className="max-h-[92vh] max-w-md overflow-y-auto">
        {saved ? (
          <>
            <DialogHeader>
              <DialogTitle>Payment saved</DialogTitle>
              <DialogDescription>
                {formatRWF(saved.amount)} from {debtor.name}. {saved.left > 0 ? `Still open: ${formatRWF(saved.left)}.` : "Everything is paid."}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              {number && (
                <Button asChild>
                  <a href={whatsappChatUrl(number, receiptMessage(debtor.name, saved.amount, saved.method, saved.left))} target="_blank" rel="noreferrer" onClick={onClose}>
                    <MessageCircle className="mr-2 h-4 w-4" /> Send receipt on WhatsApp
                  </a>
                </Button>
              )}
              <Button variant="outline" onClick={onClose}>Done</Button>
            </div>
          </>
        ) : (
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <DialogHeader>
              <DialogTitle>Take payment</DialogTitle>
              <DialogDescription>{debtor.name} owes {formatRWF(debtor.owed)}</DialogDescription>
            </DialogHeader>
            <fieldset disabled={unsure || saving} className="grid min-w-0 gap-4">
              <div className="space-y-2">
                <Label htmlFor="credit-amount">How much? (RWF)</Label>
                <Input id="credit-amount" inputMode="numeric" autoFocus value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
                  className="h-14 text-center text-2xl font-semibold tabular-nums" aria-invalid={tooMuch} />
                <ChipButton on={paid === debtor.owed} onClick={() => setAmount(String(debtor.owed))}>All {formatInt(debtor.owed)}</ChipButton>
                {tooMuch && <p role="alert" className="text-sm text-destructive">This is {formatInt(paid - debtor.owed)} more than the customer owes.</p>}
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium">Paid with</p>
                <div className="flex flex-wrap gap-2">
                  {CREDIT_METHODS.map((m) => <ChipButton key={m} on={method === m} onClick={() => setMethod(m)}>{methodLabel(m)}</ChipButton>)}
                </div>
                {twoDrawers && <p role="alert" className="text-sm text-destructive">These sales are from more than one branch. Close this and choose the branch that receives the cash at the top of the page.</p>}
                {method === "cash" && !twoDrawers && <p className="text-xs text-muted-foreground">Put it in the till of the branch that sold the goods. It is counted there at Close the day.</p>}
              </div>
              {method && method !== "cash" && (
                <div className="space-y-2">
                  <Label htmlFor="credit-reference">Reference (optional)</Label>
                  <Input id="credit-reference" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="credit-note">Note (optional)</Label>
                <Input id="credit-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
            </fieldset>
            {debtor.open.length > 1 && paid > 0 && !tooMuch && (
              <div className="rounded-lg border px-3 text-sm">
                <p className="pt-2 text-xs text-muted-foreground">The oldest sale is paid first</p>
                {lines.filter((l) => l.paid > 0).map((l) => (
                  <div key={l.sale.id} className="flex justify-between gap-3 border-b py-2 last:border-0">
                    <span>Sale #{l.sale.order_number}</span>
                    <span className="tabular-nums">{formatInt(l.paid)}, <b className="font-medium">{l.left ? `${formatInt(l.left)} left` : "paid in full"}</b></span>
                  </div>
                ))}
              </div>
            )}
            {error && <p role="alert" className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm">{error}</p>}
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={close} disabled={saving}>Close</Button>
              <Button type="submit" disabled={saving || !method || paid <= 0 || tooMuch || twoDrawers}>{saving ? "Saving…" : unsure ? "Try again" : "Save payment"}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
