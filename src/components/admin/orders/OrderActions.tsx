import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { CREDIT_METHODS } from "@/lib/credit";
import { stillOwed } from "@/lib/dayBoard";
import {
  confirmOrder, isCashOnDelivery, isPickup, moveOrder, paysAtTheDoor, receiveAtTheDoor, refuseOrder, stageOf, type ActiveOrder,
} from "@/lib/orders";
import { customerName } from "@/lib/orderCustomer";
import { methodLabel } from "@/lib/pos";
import { formatRWF } from "@/lib/reportAggregations";

const reasonOf = (e: unknown) => (e as { message?: string }).message || "Please check the connection and try again.";

interface AskProps { order: ActiveOrder; onClose: () => void; onChanged: () => void }

/** A question with one answer that is saved. It stays open when saving fails. */
function Ask({ title, detail, button, destructive, disabled, children, onSave, onClose }: {
  title: string; detail: ReactNode; button: string; destructive?: boolean; disabled?: boolean; children?: ReactNode; onSave: () => Promise<void>; onClose: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await onSave();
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
  const cash = isCashOnDelivery(order);
  const sent = order.status !== "pending" && order.status !== "processing";
  return (
    <Ask title={cash ? `Confirm order #${order.order_number}?` : `Money received for order #${order.order_number}?`} button={cash ? "Confirm order" : "Yes, money received"} onClose={onClose}
      detail={cash
        ? `${customerName(order)} pays ${formatRWF(order.total)} ${sent ? "at the door" : isPickup(order) ? "when they pick it up" : "on delivery"}. The goods leave the stock now.`
        : `${formatRWF(order.total)} from ${customerName(order)}${order.payment_method ? ` with ${methodLabel(order.payment_method)}` : ""}. Confirm only when you see the money. The goods leave the stock now.`}
      onSave={async () => {
        await confirmOrder(order);
        toast.success(`Order #${order.order_number} is confirmed`);
        onClose();
        onChanged();
      }} />
  );
}

function RefuseDialog({ order, onClose, onChanged }: AskProps) {
  const [reason, setReason] = useState("");
  return (
    <Ask title={`Refuse order #${order.order_number}?`} button="Refuse and cancel" destructive onClose={onClose}
      detail="The order is cancelled and cannot be opened again. No goods were taken from the stock."
      onSave={async () => {
        const emailed = await refuseOrder(order, reason.trim());
        toast.success(`Order #${order.order_number} is cancelled`, emailed ? undefined : { description: "The email about it to your own mailbox was not sent." });
        onClose();
        onChanged();
      }}>
      <div className="space-y-2">
        <Label htmlFor="refuse-reason">Reason (optional)</Label>
        <Input id="refuse-reason" maxLength={300} placeholder="Payment not received…" value={reason} onChange={(e) => setReason(e.target.value)} />
        {order.guest_email && <p className="text-xs text-muted-foreground">The customer reads this in an email.</p>}
      </div>
    </Ask>
  );
}

function ReceiveDialog({ order, onClose, onChanged }: AskProps) {
  const { isAdmin } = useAuth();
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
    <Ask title={`Receive ${amount}`} detail={`Order #${order.order_number}, ${customerName(order)}`} button="Received, order done" onClose={onClose}
      onSave={async () => {
        await receiveAtTheDoor(order, method, batch.current, reference.trim());
        toast.success(`Order #${order.order_number} is delivered and paid`);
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

/** The next step of an order, as one or two buttons. */
export function OrderActions({ order, onChanged }: { order: ActiveOrder; onChanged: () => void }) {
  const { isAdmin } = useAuth();
  const [ask, setAsk] = useState<"confirm" | "refuse" | "receive" | null>(null);
  const [saving, setSaving] = useState(false);
  const stage = stageOf(order);
  const pickup = isPickup(order);
  const pays = paysAtTheDoor(order);

  const move = async (to: ActiveOrder["status"], done: string) => {
    const from = order.status;
    setSaving(true);
    try {
      await moveOrder(order, from, to);
      toast.success(`Order #${order.order_number} is marked as ${done}`, {
        action: { label: "Undo", onClick: () => { moveOrder(order, to, from).catch((e) => toast.error(reasonOf(e))).finally(onChanged); } },
      });
    } catch (e) {
      toast.error(reasonOf(e));
    }
    setSaving(false);
    onChanged();
  };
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
    if (stage === "send" && !pickup) return <Button size="sm" disabled={saving} onClick={() => void move("shipped", "sent")}>Mark as sent</Button>;
    if (stage !== "send" && stage !== "way") return null;
    const done = pickup ? "Picked up" : "Delivered";
    if (pays) return <Button size="sm" onClick={() => setAsk("receive")}>{order.status === "delivered" ? "Take payment" : `${done}, take payment`}</Button>;
    return <Button size="sm" disabled={saving} onClick={() => void move("delivered", done.toLowerCase())}>{done}</Button>;
  };
  const props = { order, onClose: () => setAsk(null), onChanged };
  return (
    <>
      <span className="inline-flex flex-wrap items-center justify-end gap-2">{buttons()}</span>
      {ask === "confirm" && <ConfirmDialog {...props} />}
      {ask === "refuse" && <RefuseDialog {...props} />}
      {ask === "receive" && <ReceiveDialog {...props} />}
    </>
  );
}
