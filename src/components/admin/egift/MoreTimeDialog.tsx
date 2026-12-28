import { useState } from "react";
import { addMonths, format, max, parseISO } from "date-fns";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { extendEGift, type EGift } from "@/lib/eGift";
import { formatRWF } from "@/lib/reportAggregations";

const iso = (d: Date) => format(d, "yyyy-MM-dd");

/** A later last day for a card, also when it has already ended. */
export function MoreTimeDialog({ card, now, onClose, onSaved }: { card: EGift; now: Date; onClose: () => void; onSaved: (until: string) => void }) {
  const from = max([new Date(card.expires_at), now]);
  const choices = [1, 3, 6].map((months) => ({ label: months === 1 ? "1 month" : `${months} months`, day: iso(addMonths(from, months)) }));
  const [day, setDay] = useState(choices[1].day);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await extendEGift(card.id, day, note.trim());
      onSaved(day);
    } catch (e) {
      setError((e as { message?: string }).message || "Please check the connection and try again.");
      setBusy(false);
    }
  };
  const ended = new Date(card.expires_at) <= now;
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Give more time</DialogTitle>
          <DialogDescription>
            eGift Card for {card.recipient_name}, {formatRWF(card.balance)} left. {ended ? "Ended" : "Ends"} on {format(new Date(card.expires_at), "d MMMM yyyy")}.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <p className="text-sm font-medium">New last day</p>
          <div className="flex flex-wrap items-center gap-2">
            {choices.map((c) => <ChipButton key={c.label} on={day === c.day} onClick={() => setDay(c.day)}>{c.label}</ChipButton>)}
            <Input type="date" aria-label="Another day" className="h-9 w-[150px]" min={iso(from)} max={iso(addMonths(now, 35))} value={day}
              onChange={(e) => { if (e.target.value) setDay(e.target.value); }} />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="more-time-note">Why? (optional)</Label>
          <Input id="more-time-note" maxLength={300} placeholder="The customer was travelling…" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <p className="text-xs text-muted-foreground">The card shows the new day at once. A picture or PDF that was downloaded before still shows the old one, so send the card again.</p>
        {error && <p role="alert" className="text-sm text-destructive">Not saved. {error}</p>}
        <Button disabled={busy} onClick={save}>{busy ? "Saving…" : `Can be used until ${format(parseISO(day), "d MMMM yyyy")}`}</Button>
      </DialogContent>
    </Dialog>
  );
}
