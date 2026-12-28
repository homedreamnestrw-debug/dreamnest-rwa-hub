import { useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { CREDIT_METHODS } from "@/lib/credit";
import { stillOwed } from "@/lib/dayBoard";
import {
  confirmOrder, isCashOnDelivery, isPickup, loadDelivery, moveOrder, paysAtTheDoor, receiveAtTheDoor, refuseOrder, stageOf, type ActiveOrder,
} from "@/lib/orders";
import { customerName } from "@/lib/orderCustomer";
import { canEmail } from "@/lib/orderMessages";
import { methodLabel } from "@/lib/pos";
import { formatRWF } from "@/lib/reportAggregations";
import { useTellCustomer } from "./TellCustomer";

const reasonOf = (e: unknown) => (e as { message?: string }).message || "Please check the connection and try again.";

interface AskProps { order: ActiveOrder; onClose: () => void; onChanged: () => void }

/** A question with one answer that is saved. It stays open when saving fails. With `mails`, the customer gets an email unless that is ticked off. */
function Ask({ title, detail, button, destructive, disabled, mails, children, onSave, onClose }: {
  title: string; detail: ReactNode; button: string; destructive?: boolean; disabled?: boolean; mails?: boolean; children?: ReactNode;
  onSave: (email: boolean) => Promise<void>; onClose: () => void;
}) {
  const [email, setEmail] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await onSave(!!mails && email);
    } catch (e) {
      setError(reasonOf(e));
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-h-[92vh] max-w-md overflow-y-auto">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (!disabled && !saving) void save(); }}>
          <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{detail}</DialogDescription></DialogHeader>
          {children}
          {mails && (
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={email} onCheckedChange={(on) => setEmail(on === true)} /> Email the customer about it</label>
          )}
          {error && <p role="alert" className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm">Not saved. {error}</p>}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Close</Button>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={saving || disabled}>{saving ? "Saving…" : button}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmDialog({ order, onClose, onChanged }: AskProps) {
  const tell = useTellCustomer();
  const cash = isCashOnDelivery(order);
  const sent = order.status !== "pending" && order.status !== "processing";
  return (
    <Ask title={cash ? `Confirm order #${order.order_number}?` : `Money received for order #${order.order_number}?`} button={cash ? "Confirm order" : "Yes, money received"} mails={!sent && canEmail(order)} onClose={onClose}
      detail={cash
        ? `${customerName(order)} pays ${formatRWF(order.total)} ${sent ? "at the door" : isPickup(order) ? "when they pick it up" : "on delivery"}. The goods leave the stock now.`
        : `${formatRWF(order.total)} from ${customerName(order)}${order.payment_method ? ` with ${methodLabel(order.payment_method)}` : ""}. Confirm only when you see the money. The goods leave the stock now.`}
      onSave={async (email) => {
        await confirmOrder(order);
        toast.success(`Order #${order.order_number} is confirmed`);
        // An order that left long ago needs no message that it is being prepared.
        if (!sent) void tell(order.id, "confirmed", { email });
        onClose();
        onChanged();
      }} />
  );
}

function RefuseDialog({ order, onClose, onChanged }: AskProps) {
  const tell = useTellCustomer();
  const [reason, setReason] = useState("");
  return (
    <Ask title={`Refuse order #${order.order_number}?`} button="Refuse and cancel" destructive mails={canEmail(order)} onClose={onClose}
      detail="The order is cancelled and cannot be opened again. No goods were taken from the stock."
      onSave={async (email) => {
        const emailed = await refuseOrder(order, reason.trim());
        toast.success(`Order #${order.order_number} is cancelled`, emailed ? undefined : { description: "The email about it to your own mailbox was not sent." });
        void tell(order.id, "cancelled", { email, reason: reason.trim() });
        onClose();
        onChanged();
      }}>
      <div className="space-y-2">
        <Label htmlFor="refuse-reason">Reason (optional)</Label>
        <Input id="refuse-reason" maxLength={300} placeholder="Payment not received…" value={reason} onChange={(e) => setReason(e.target.value)} />
        <p className="text-xs text-muted-foreground">The customer reads this in the message.</p>
      </div>
    </Ask>
  );
}

function ReceiveDialog({ order, onClose, onChanged }: AskProps) {
  const { isAdmin } = useAuth();
  const tell = useTellCustomer();
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  // The same number for every try, so a payment that was saved while the answer got lost is not saved twice.
  const batch = useRef(crypto.randomUUID());
  const amount = formatRWF(stillOwed(order));
  const unpaid = async () => {
    try {
      await moveOrder(order, order.status, "delivered");
      toast.success(`Order #${order.order_number} is delivered. ${amount} is now on the Credit page.`);
    } catch (e) {
      toast.error(reasonOf(e));
    }
    onClose();
    onChanged();
  };
  return (
    <Ask title={`Receive ${amount}`} detail={`Order #${order.order_number}, ${customerName(order)}`} button="Received, order done" mails={order.status !== "delivered" && canEmail(order)} onClose={onClose}
      onSave={async (email) => {
        await receiveAtTheDoor(order, method, batch.current, reference.trim());
        toast.success(`Order #${order.order_number} is delivered and paid`);
        if (order.status !== "delivered") void tell(order.id, "delivered", { email });
        onClose();
        onChanged();
      }}>
      <div className="space-y-2">
        <p className="text-sm font-medium">Paid with</p>
        <div className="flex flex-wrap gap-2">{CREDIT_METHODS.map((m) => <ChipButton key={m} on={method === m} onClick={() => setMethod(m)}>{methodLabel(m)}</ChipButton>)}</div>
        {method === "cash" && <p className="text-xs text-muted-foreground">Put it in the till of the branch that sent the goods. It is counted there at Close the day.</p>}
      </div>
      {method !== "cash" && (
        <div className="space-y-2">
          <Label htmlFor="door-reference">Reference (optional)</Label>
          <Input id="door-reference" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />
        </div>
      )}
      {isAdmin && order.status !== "delivered" && (
        <button type="button" className="justify-self-start text-sm underline underline-offset-4" onClick={() => void unpaid()}>Delivered, but the customer pays later</button>
      )}
    </Ask>
  );
}

function SendDialog({ order, onClose, onChanged }: AskProps) {
  const tell = useTellCustomer();
  const saved = useQuery({ queryKey: ["order-delivery", order.id], queryFn: () => loadDelivery(order.id), gcTime: 0 });
  const [by, setBy] = useState<string | null>(null);
  const [expected, setExpected] = useState<string | null>(null);
  const who = by ?? saved.data?.delivery_by ?? "";
  const when = expected ?? saved.data?.delivery_expected ?? "";
  return (
    <Ask title={`Send order #${order.order_number}`} detail={`To ${customerName(order)}. Both lines below are optional, and the customer reads them.`}
      button="Mark as sent" mails={canEmail(order)} disabled={saved.isLoading} onClose={onClose}
      onSave={async (email) => {
        await moveOrder(order, order.status, "shipped", saved.data ? { delivery_by: who.trim() || null, delivery_expected: when.trim() || null } : undefined);
        toast.success(`Order #${order.order_number} is marked as sent`);
        void tell(order.id, "sent", { email });
        onClose();
        onChanged();
      }}>
      {saved.data && (
        <>
          <div className="space-y-2">
            <Label htmlFor="send-by">Who brings it</Label>
            <Input id="send-by" maxLength={120} placeholder="Moto driver, 078…" value={who} onChange={(e) => setBy(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="send-expected">Expected</Label>
            <Input id="send-expected" maxLength={120} placeholder="Today, before 17:00" value={when} onChange={(e) => setExpected(e.target.value)} />
          </div>
        </>
      )}
    </Ask>
  );
}

function DeliveredDialog({ order, onClose, onChanged }: AskProps) {
  const tell = useTellCustomer();
  const done = isPickup(order) ? "picked up" : "delivered";
  return (
    <Ask title={`Is order #${order.order_number} ${done}?`} detail={`${customerName(order)} has everything, and the order is paid.`} button={`Yes, ${done}`} mails={canEmail(order)} onClose={onClose}
      onSave={async (email) => {
        await moveOrder(order, order.status, "delivered");
        toast.success(`Order #${order.order_number} is ${done}`);
        void tell(order.id, "delivered", { email });
        onClose();
        onChanged();
      }} />
  );
}

/** The next step of an order, as one or two buttons. */
export function OrderActions({ order, onChanged }: { order: ActiveOrder; onChanged: () => void }) {
  const { isAdmin } = useAuth();
  const [ask, setAsk] = useState<"confirm" | "refuse" | "receive" | "send" | "delivered" | null>(null);
  const tell = useTellCustomer();
  const stage = stageOf(order);
  const pickup = isPickup(order);
  const pays = paysAtTheDoor(order);

  const buttons = () => {
    if (stage === "check") {
      const sent = order.status === "shipped" || order.status === "delivered";
      return !isAdmin ? <span className="text-xs text-muted-foreground">An admin confirms it first</span> : (
        <>
          {!sent && <Button size="sm" variant="outline" onClick={() => setAsk("refuse")}>Refuse</Button>}
          <Button size="sm" onClick={() => setAsk("confirm")}>{isCashOnDelivery(order) ? "Confirm order" : "Money received"}</Button>
        </>
      );
    }
    if (stage === "send" && !pickup) return <Button size="sm" onClick={() => setAsk("send")}>Mark as sent</Button>;
    if (stage !== "send" && stage !== "way") return null;
    const done = pickup ? "Picked up" : "Delivered";
    return (
      <>
        {pickup && stage === "send" && <Button size="sm" variant="outline" onClick={() => void tell(order.id, "ready")}>It is ready</Button>}
        <Button size="sm" onClick={() => setAsk(pays ? "receive" : "delivered")}>{!pays ? done : order.status === "delivered" ? "Take payment" : `${done}, take payment`}</Button>
      </>
    );
  };
  const props = { order, onClose: () => setAsk(null), onChanged };
  return (
    <>
      <span className="inline-flex flex-wrap items-center justify-end gap-2">{buttons()}</span>
      {ask === "confirm" && <ConfirmDialog {...props} />}
      {ask === "refuse" && <RefuseDialog {...props} />}
      {ask === "send" && <SendDialog {...props} />}
      {ask === "delivered" && <DeliveredDialog {...props} />}
      {ask === "receive" && <ReceiveDialog {...props} />}
    </>
  );
}
