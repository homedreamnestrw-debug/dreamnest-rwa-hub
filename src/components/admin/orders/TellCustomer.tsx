import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FileText, Mail, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useShopDetails } from "@/hooks/useShopDetails";
import { customerName, customerPhone } from "@/lib/orderCustomer";
import { canEmail, canTell, emailOrder, logMessage, orderMessage, stageTitle, type EmailResult, type MessageStage } from "@/lib/orderMessages";
import { isPickup, loadOrder, type ShopOrder } from "@/lib/orders";
import { whatsAppNumber } from "@/lib/purchasing";
import { whatsappChatUrl, whatsappShareUrl } from "@/lib/whatsapp";
import { shareDeliveryNote } from "./deliveryNotePdf";

interface Options { email?: boolean; reason?: string }
type Tell = (orderId: string, stage: MessageStage, options?: Options) => Promise<void>;
interface Message { key: number; order: ShopOrder; stage: MessageStage; text: string; email: Promise<EmailResult> | null }

const TellContext = createContext<Tell>(async () => {});
/** Opens the message for a step of an order. With `email` it is also emailed at once. */
export const useTellCustomer = () => useContext(TellContext);

const failed = (e: unknown) => (e as { message?: string }).message || "Please check the connection and try again.";

/** Lives above the pages, so the message stays open when the order moves to another list. */
export function TellCustomerProvider({ children }: { children: ReactNode }) {
  const { address } = useShopDetails();
  const [message, setMessage] = useState<Message | null>(null);
  const count = useRef(0);
  const shop = useRef(address);
  shop.current = address;
  const client = useQueryClient();
  const saved = useCallback(() => { void client.invalidateQueries({ queryKey: ["order-events"] }); }, [client]);

  const tell = useCallback<Tell>(async (orderId, stage, { email, reason } = {}) => {
    let order: ShopOrder;
    try {
      order = await loadOrder(orderId);
    } catch (e) {
      toast.error("The message to the customer could not be made", { description: failed(e) });
      return;
    }
    if (!canTell(order)) {
      toast.info(`No phone number or email is saved for order #${order.order_number}`);
      return;
    }
    const text = orderMessage(order, stage, { address: shop.current }, reason);
    const sending = email && canEmail(order) ? emailOrder(order, stage, text) : null;
    void sending?.then(saved);
    setMessage({ key: ++count.current, order, stage, text, email: sending });
  }, [saved]);

  return (
    <TellContext.Provider value={tell}>
      {children}
      {message && <MessageDialog key={message.key} {...message} onSaved={saved} onClose={() => setMessage(null)} />}
    </TellContext.Provider>
  );
}

function MessageDialog({ order, stage, text: first, email, onSaved, onClose }: Omit<Message, "key"> & { onSaved: () => void; onClose: () => void }) {
  const [text, setText] = useState(first);
  const [emailing, setEmailing] = useState(!!email);
  const [result, setResult] = useState<EmailResult | null>(null);
  useEffect(() => {
    let open = true;
    void email?.then((r) => { if (open) { setResult(r); setEmailing(false); } });
    return () => { open = false; };
  }, [email]);
  const number = whatsAppNumber(customerPhone(order));
  const pickup = isPickup(order);
  // WhatsApp opens from the link itself; the shop only keeps that the message was opened.
  const opened = () => logMessage(order.id, "whatsapp", stage, pickup).then(onSaved)
    .catch((e) => toast.error("The message is not in the history", { description: failed(e) }));
  const send = async () => {
    setEmailing(true);
    setResult(await emailOrder(order, stage, text));
    setEmailing(false);
    onSaved();
  };
  const emailState = () => {
    if (emailing) return "Sending the email…";
    if (result?.result === "sent") return <span className="text-emerald-700">Email sent{result.to && ` to ${result.to}`}</span>;
    if (result?.result === "no-address") return "This customer has no confirmed email address.";
    if (result) return <span role="alert" className="text-destructive">The email was not sent. Try again, or use WhatsApp.</span>;
    return order.guest_email ?? "The address of their account";
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[92vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{stage === "returned" ? `Return, order #${order.order_number}` : `Order #${order.order_number} is ${stageTitle(stage, pickup)}`}</DialogTitle>
          <DialogDescription>Tell {customerName(order)}{customerPhone(order) && `, ${customerPhone(order)}`}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="order-message">Message, change it if you like</Label>
          <Textarea id="order-message" rows={11} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <Button asChild className="w-full">
          <a href={number ? whatsappChatUrl(number, text) : whatsappShareUrl(text)} target="_blank" rel="noreferrer" onClick={opened}>
            <MessageCircle className="mr-2 h-4 w-4" /> Open in WhatsApp
          </a>
        </Button>
        {!number && <p className="text-xs text-muted-foreground">No phone number is saved for this order, so you choose the chat in WhatsApp.</p>}
        {canEmail(order) && (
          <div className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
            <p className="min-w-0 break-words" aria-live="polite">{emailState()}</p>
            {result?.result !== "no-address" && (
              <Button size="sm" variant="outline" className="shrink-0" disabled={emailing || !text.trim()} onClick={() => void send()}>
                <Mail className="mr-2 h-4 w-4" />{result?.result === "sent" ? "Send again" : "Send email"}
              </Button>
            )}
          </div>
        )}
        {!pickup && (stage === "confirmed" || stage === "sent") && <DeliveryNoteButton orderId={order.id} />}
      </DialogContent>
    </Dialog>
  );
}

export function DeliveryNoteButton({ orderId }: { orderId: string }) {
  const shop = useShopDetails();
  const [making, setMaking] = useState(false);
  const make = async () => {
    setMaking(true);
    try {
      await shareDeliveryNote(await loadOrder(orderId), shop);
    } catch (e) {
      toast.error("The delivery note was not made", { description: failed(e) });
    }
    setMaking(false);
  };
  return (
    <Button variant="outline" className="w-full gap-2" disabled={making} onClick={() => void make()}>
      <FileText className="h-4 w-4" /> {making ? "Making it…" : "Delivery note"}
    </Button>
  );
}
