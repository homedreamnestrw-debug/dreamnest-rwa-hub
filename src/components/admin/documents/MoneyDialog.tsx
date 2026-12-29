import { useRef, useState } from "react";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CREDIT_METHODS, takePayment, type CreditMethod } from "@/lib/credit";
import { depositOpen, docName, owedOn, takeDocumentPayment, type Doc } from "@/lib/documents";
import { methodLabel, toAmount } from "@/lib/pos";
import { formatInt, formatRWF } from "@/lib/reportAggregations";
import { toast } from "@/hooks/use-toast";

/** Money received on an invoice or proforma. On a sale from the POS it is saved as a credit payment of that sale. */
export function MoneyDialog({ doc, onClose, onSaved }: { doc: Doc; onClose: () => void; onSaved: () => void }) {
  const owed = owedOn(doc);
  const deposit = depositOpen(doc);
  const [amount, setAmount] = useState(String(deposit || owed));
  const [method, setMethod] = useState<CreditMethod | null>(null);
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // No answer from the database: it may be saved already, so only the very same payment can be sent again.
  const [unsure, setUnsure] = useState(false);
  const id = useRef(crypto.randomUUID());
  const paid = toAmount(amount);
  const tooMuch = paid > owed;
  const wrong = !method || paid <= 0 || tooMuch;

  const save = async () => {
    if (wrong || saving) return;
    setSaving(true);
    setError("");
    try {
      if (doc.order_id) await takePayment({ orders: [doc.order_id], amount: paid, method, batch: id.current, reference: reference.trim(), note: "" });
      else await takeDocumentPayment(id.current, doc.id, paid, method, reference.trim());
      toast({ title: "Payment saved", description: paid < owed ? `${formatRWF(owed - paid)} is still open on ${doc.document_number}.` : `${doc.document_number} is paid.` });
      onSaved();
    } catch (e) {
      const { code, message } = e as { code?: string; message?: string };
      setUnsure(!code);
      setError(code && message ? `Not saved. ${message}` : "The answer did not arrive. Check the connection and press Try again, which never saves it twice.");
      setSaving(false);
    }
  };
  const close = () => (unsure ? onSaved() : onClose());
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) close(); }}>
      <DialogContent className="max-h-[92vh] max-w-md overflow-y-auto">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void save(); }}>
          <DialogHeader>
            <DialogTitle>Money received</DialogTitle>
            <DialogDescription>{doc.document_number}, {docName(doc)}. Still to pay: {formatRWF(owed)}</DialogDescription>
          </DialogHeader>
          <fieldset disabled={saving || unsure} className="grid min-w-0 gap-4">
            <div className="space-y-2">
              <Label htmlFor="doc-amount">How much? (RWF)</Label>
              <Input id="doc-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} aria-invalid={tooMuch}
                className="h-14 text-center text-2xl font-semibold tabular-nums" />
              {tooMuch && <p role="alert" className="text-sm text-destructive">This is {formatInt(paid - owed)} more than what is still open.</p>}
              {paid > 0 && paid < owed && <p className="text-sm text-muted-foreground">{formatInt(owed - paid)} RWF stays open.{paid === deposit && " This is the deposit."}</p>}
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium">Paid with</p>
              <div className="flex flex-wrap gap-2">{CREDIT_METHODS.map((m) => <ChipButton key={m} on={method === m} onClick={() => setMethod(m)}>{methodLabel(m)}</ChipButton>)}</div>
              {method === "cash" && <p className="text-xs text-muted-foreground">Put it in the till of the branch of this document. It is counted there at Close the day.</p>}
            </div>
            {method && method !== "cash" && (
              <div className="space-y-2">
                <Label htmlFor="doc-reference">Reference (optional)</Label>
                <Input id="doc-reference" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />
              </div>
            )}
          </fieldset>
          {error && <p role="alert" className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm">{error}</p>}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={close} disabled={saving}>Close</Button>
            <Button type="submit" disabled={saving || wrong}>{saving ? "Saving…" : unsure ? "Try again" : "Save payment"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
