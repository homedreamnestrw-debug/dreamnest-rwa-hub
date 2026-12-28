import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cancelSoldEGift, type EGift } from "@/lib/eGift";
import { methodLabel } from "@/lib/pos";
import { formatRWF } from "@/lib/reportAggregations";

/** Takes back a card that was sold at the counter by mistake, while nothing was spent. */
export function CancelEGiftDialog({ card, onClose, onCancelled }: { card: EGift; onClose: () => void; onCancelled: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await cancelSoldEGift(card.id, reason.trim());
      onCancelled();
    } catch (e) {
      setError((e as { message?: string }).message || "Please check the connection and try again.");
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel this card?</DialogTitle>
          <DialogDescription>eGift Card for {card.recipient_name}, bought by {card.buyer_name}</DialogDescription>
        </DialogHeader>
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          Give {formatRWF(card.amount)} back to the customer ({methodLabel(card.payment_method)}). The code stops working.
          {card.payment_method === "cash" && " The cash comes off the till of the branch that sold the card."}
        </p>
        <div className="space-y-2">
          <Label htmlFor="egift-cancel">Why?</Label>
          <Input id="egift-cancel" maxLength={300} placeholder="Wrong amount, customer changed their mind…" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        {error && <p role="alert" className="text-sm text-destructive">Not saved. {error}</p>}
        <div className="flex flex-col gap-2">
          <Button variant="destructive" disabled={busy || reason.trim().length < 3} onClick={save}>{busy ? "Saving…" : "Money given back, cancel the card"}</Button>
          <Button variant="outline" disabled={busy} onClick={onClose}>Keep the card</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
