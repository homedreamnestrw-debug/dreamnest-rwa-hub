import { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePayDetails } from "@/hooks/usePayDetails";
import { approveEGift, refuseEGift, type EGift } from "@/lib/eGift";
import { methodLabel } from "@/lib/pos";
import { formatRWF } from "@/lib/reportAggregations";

/** Approve or refuse the payment of one card. The database refuses a second decision. */
export function DecideEGiftDialog({ card, onClose, onDecided }: { card: EGift; onClose: () => void; onDecided: (approved: boolean) => void }) {
  const { pay } = usePayDetails();
  const [refusing, setRefusing] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await (refusing ? refuseEGift : approveEGift)(card.id, note.trim());
      onDecided(!refusing);
    } catch (e) {
      setError((e as { message?: string }).message || "Please check the connection and try again.");
      setBusy(false);
    }
  };
  const turn = (to: boolean) => { setRefusing(to); setNote(""); setError(""); };
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{refusing ? "Refuse this card?" : "Did the money arrive?"}</DialogTitle>
          <DialogDescription>eGift Card for {card.recipient_name}, asked {formatDistanceToNow(new Date(card.created_at), { addSuffix: true })}</DialogDescription>
        </DialogHeader>
        <dl className="space-y-2 rounded-lg border p-3 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Should have paid</dt><dd className="text-lg font-semibold tabular-nums">{formatRWF(card.amount)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Buyer</dt><dd className="min-w-0 break-words text-right">{card.buyer_name}<br />{card.buyer_phone}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Paid with</dt><dd className="text-right">{methodLabel(card.payment_method)}{pay && ` to ${pay.name}`}</dd></div>
        </dl>
        <div className="space-y-2">
          <Label htmlFor="egift-note">{refusing ? "Why?" : "Payment reference (optional)"}</Label>
          <Input id="egift-note" maxLength={refusing ? 300 : 100} placeholder={refusing ? "No payment received, wrong amount…" : "From the Mobile Money message"}
            value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          {refusing
            ? "The card can never be used. The buyer is not told automatically, so call them if they did pay something."
            : "Approve only when you see the money on your phone. The card can be spent right away."}
        </p>
        {error && <p role="alert" className="text-sm text-destructive">Not saved. {error}</p>}
        <div className="flex flex-col gap-2">
          <Button variant={refusing ? "destructive" : "default"} disabled={busy || (refusing && note.trim().length < 3)} onClick={save}>
            {busy ? "Saving…" : refusing ? "Refuse the card" : "Money received, approve"}
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => turn(!refusing)}>{refusing ? "Back" : "Refuse, with a reason"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
