import { useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import { MessageCircle } from "lucide-react";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useShopDetails } from "@/hooks/useShopDetails";
import { toast } from "@/hooks/use-toast";
import { eGiftMessage, emailEGift, endsSoon, lastEmail, logEGiftMessage, type EGift, type EGiftEvent, type EGiftPerson } from "@/lib/eGift";
import { whatsAppNumber } from "@/lib/purchasing";
import { formatRWF } from "@/lib/reportAggregations";
import { whatsappChatUrl, whatsappShareUrl } from "@/lib/whatsapp";

/** Sends the card on WhatsApp or again by email, or reminds that it ends soon. */
export function SendEGiftDialog({ card, events, now, canEmail, onClose, onSaved }: {
  card: EGift; events: EGiftEvent[]; now: Date; canEmail: boolean; onClose: () => void; onSaved: () => void;
}) {
  const { address } = useShopDetails();
  const soon = endsSoon(card, now);
  const [kind, setKind] = useState<"card" | "reminder">(soon ? "reminder" : "card");
  // A card without the friend's number is usually a surprise that the buyer hands over.
  const [to, setTo] = useState<EGiftPerson>(!whatsAppNumber(card.recipient_phone) && whatsAppNumber(card.buyer_phone) ? "buyer" : "recipient");
  const [text, setText] = useState("");
  const typed = useRef(false);
  useEffect(() => { if (!typed.current) setText(eGiftMessage(card, to, kind, address)); }, [card, to, kind, address]);
  const [emailing, setEmailing] = useState<EGiftPerson | null>(null);

  const people = [
    { id: "recipient" as const, name: card.recipient_name, phone: card.recipient_phone, email: card.recipient_email },
    { id: "buyer" as const, name: card.buyer_name, phone: card.buyer_phone, email: card.buyer_email },
  ];
  const number = whatsAppNumber(people.find((p) => p.id === to)!.phone);
  const pick = (next: () => void) => { typed.current = false; next(); };
  // WhatsApp opens from the link itself; the shop only keeps that the message was opened.
  const opened = () => logEGiftMessage(card.id, kind === "card" ? "whatsapp" : "reminder", to).then(onSaved)
    .catch((e) => toast({ title: "The message is not in the history", description: (e as { message?: string }).message, variant: "destructive" }));
  const email = async (who: EGiftPerson, name: string) => {
    setEmailing(who);
    const result = await emailEGift(card, who).catch(() => "failed" as const);
    setEmailing(null);
    toast(result === "failed"
      ? { title: "The email was not sent", description: `Check the address, or send the card to ${name} on WhatsApp.`, variant: "destructive" }
      : { title: "Email sent", description: `To ${name}` });
    onSaved();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[92vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{kind === "card" ? "Send the card" : "Remind that the card ends"}</DialogTitle>
          <DialogDescription>{formatRWF(card.balance)} left, use before {format(new Date(card.expires_at), "d MMMM yyyy")}</DialogDescription>
        </DialogHeader>
        {soon && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Message">
            <ChipButton on={kind === "reminder"} onClick={() => pick(() => setKind("reminder"))}>Reminder</ChipButton>
            <ChipButton on={kind === "card"} onClick={() => pick(() => setKind("card"))}>The card again</ChipButton>
          </div>
        )}
        <div className="space-y-2">
          <p className="text-sm font-medium">Send to</p>
          <div className="flex flex-wrap gap-2">
            {people.map((p) => <ChipButton key={p.id} on={to === p.id} onClick={() => pick(() => setTo(p.id))}>{p.name}{p.id === "buyer" && ", the buyer"}</ChipButton>)}
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="egift-text">Message, change it if you like</Label>
          <Textarea id="egift-text" rows={11} value={text} onChange={(e) => { typed.current = true; setText(e.target.value); }} />
          <Button asChild className="w-full">
            <a href={number ? whatsappChatUrl(number, text) : whatsappShareUrl(text)} target="_blank" rel="noreferrer" onClick={opened}>
              <MessageCircle className="mr-2 h-4 w-4" /> Open in WhatsApp
            </a>
          </Button>
          {!number && <p className="text-xs text-muted-foreground">No phone number is saved for this person, so you choose the chat in WhatsApp.</p>}
        </div>
        {people.some((p) => p.email) && <section>
          <h3 className="mb-1 text-sm font-semibold">Email</h3>
          <ul className="rounded-lg border px-3">
            {people.map((p) => {
              const last = lastEmail(events, card.id, p.id);
              return (
                <li key={p.id} className="flex items-center justify-between gap-3 border-b py-2.5 text-sm last:border-0">
                  <div className="min-w-0">
                    <p className="break-words font-medium">{p.name}</p>
                    <p className="break-words text-xs text-muted-foreground">
                      {p.email ?? "No email address"}
                      {last && <span className={last.ok ? "text-emerald-700" : "text-destructive"}>, {last.ok ? "sent" : "not sent"} {format(new Date(last.created_at), "d MMM, HH:mm")}</span>}
                    </p>
                  </div>
                  {p.email && canEmail && (
                    <Button size="sm" variant="outline" disabled={!!emailing} onClick={() => email(p.id, p.name)}>{emailing === p.id ? "Sending…" : last ? "Send again" : "Send"}</Button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>}
      </DialogContent>
    </Dialog>
  );
}
