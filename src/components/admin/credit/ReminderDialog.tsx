import { useEffect, useRef, useState } from "react";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { usePayDetails } from "@/hooks/usePayDetails";
import { toast } from "@/hooks/use-toast";
import { dueDay, followUp, reminderMessage, salesToMove, type Debtor } from "@/lib/credit";
import { whatsAppNumber } from "@/lib/purchasing";
import { formatRWF } from "@/lib/reportAggregations";
import { whatsappChatUrl } from "@/lib/whatsapp";
import { DueChips } from "./DueChips";

/** A ready reminder for WhatsApp, and the new day the customer promised. */
export function ReminderDialog({ debtor, onClose, onSaved }: { debtor: Debtor; onClose: () => void; onSaved: () => void }) {
  const { pay } = usePayDetails();
  const [text, setText] = useState(() => reminderMessage(debtor, pay));
  const typed = useRef(false);
  useEffect(() => { if (!typed.current) setText(reminderMessage(debtor, pay)); }, [debtor, pay]);
  const [day, setDay] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const orders = debtor.open.map((s) => s.id);
  const number = whatsAppNumber(debtor.phone);
  // WhatsApp opens from the link itself; the shop only keeps that a reminder went out.
  const sent = () => followUp(orders, "reminder").then(onSaved)
    .catch((e) => toast({ title: "The reminder is not in the history", description: (e as { message?: string }).message, variant: "destructive" }));
  const saveDay = async () => {
    setBusy(true);
    setError("");
    try {
      await followUp(salesToMove(debtor, day!), "date", day);
      toast({ title: `New date: ${dueDay(day!)}`, description: "It is on the calendar, with a reminder that morning." });
      onSaved();
      onClose();
    } catch (e) {
      setError((e as { message?: string }).message || "Please check the connection and try again.");
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[92vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Remind {debtor.name}</DialogTitle>
          <DialogDescription>
            Owes {formatRWF(debtor.owed)}, to pay by {dueDay(debtor.due!)}{debtor.late > 0 && ` (${debtor.late} ${debtor.late === 1 ? "day" : "days"} late)`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="reminder-text">Message, change it if you like</Label>
          <Textarea id="reminder-text" rows={9} value={text} onChange={(e) => { typed.current = true; setText(e.target.value); }} />
          {number ? (
            <Button asChild className="w-full">
              <a href={whatsappChatUrl(number, text)} target="_blank" rel="noreferrer" onClick={sent}><MessageCircle className="mr-2 h-4 w-4" /> Open in WhatsApp</a>
            </Button>
          ) : <p className="text-sm text-amber-800">No phone number is saved for this customer, so WhatsApp cannot open.</p>}
        </div>
        <div className="space-y-2 border-t pt-4">
          <p className="text-sm font-medium">Did they promise a new date?</p>
          <DueChips value={day} onChange={setDay} options={[{ label: "In 3 days", days: 3 }, { label: "In a week", days: 7 }, { label: "In 2 weeks", days: 14 }]} />
          {day && debtor.open.length > 1 && (
            <p className="text-xs text-muted-foreground">For {debtor.open.filter((s) => salesToMove(debtor, day).includes(s.id)).map((s) => `sale #${s.order_number}`).join(" and ")}</p>
          )}
          {error && <p role="alert" className="text-sm text-destructive">Not saved. {error}</p>}
          <Button variant="outline" className="w-full" disabled={!day || busy} onClick={saveDay}>{busy ? "Saving…" : day ? `Save ${dueDay(day)} as the new date` : "Save the new date"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
