import { useState } from "react";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { removePayment, type PaidLine } from "@/lib/credit";
import { methodLabel } from "@/lib/pos";
import { formatRWF } from "@/lib/reportAggregations";

export function RemovePaymentDialog({ payment, onClose, onRemoved }: { payment: PaidLine; onClose: () => void; onRemoved: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      await removePayment(payment.id, reason.trim());
      onRemoved();
    } catch (e) {
      setError((e as { message?: string }).message || "Please check the connection and try again.");
      setBusy(false);
    }
  };
  return (
    <AlertDialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove this payment?</AlertDialogTitle>
          <AlertDialogDescription>
            {formatRWF(payment.amount)}, {methodLabel(payment.method)}. The customer owes this money again. The payment and your reason stay in the history. A day that is already closed does not change.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2">
          <Label htmlFor="remove-reason">Why?</Label>
          <Input id="remove-reason" maxLength={300} placeholder="Wrong amount, wrong customer…" value={reason} onChange={(e) => setReason(e.target.value)} />
          {error && <p role="alert" className="text-sm text-destructive">Not removed. {error}</p>}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Keep it</AlertDialogCancel>
          <Button variant="destructive" disabled={busy || reason.trim().length < 3} onClick={remove}>{busy ? "Removing…" : "Remove payment"}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
