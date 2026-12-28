import { useState } from "react";
import { format } from "date-fns";
import { RemovePaymentDialog } from "@/components/admin/credit/RemovePaymentDialog";
import { useAuth } from "@/contexts/AuthContext";
import type { Tables } from "@/integrations/supabase/types";
import type { CreditPayment } from "@/lib/credit";
import { isPickup, type OrderEvent } from "@/lib/orders";
import { methodLabel } from "@/lib/pos";
import { formatInt } from "@/lib/reportAggregations";
import { cn } from "@/lib/utils";

/** How far an online order is. */
export function OrderSteps({ status, confirmed, pickup }: { status: string; confirmed: boolean; pickup: boolean }) {
  const names = pickup ? ["Ordered", "Confirmed", "Picked up"] : ["Ordered", "Confirmed", "Sent", "Delivered"];
  const done = status === "delivered" ? names.length : status === "shipped" ? 3 : confirmed ? 2 : 1;
  return (
    <ol className="grid auto-cols-fr grid-flow-col gap-1.5" aria-label="Order steps">
      {names.map((name, i) => (
        <li key={name} className={cn("text-xs", i < done ? "font-medium text-emerald-800" : "text-muted-foreground")}>
          <span className={cn("mb-1 block h-1.5 rounded-full", i < done ? "bg-emerald-700" : "bg-muted")} />{name}
        </li>
      ))}
    </ol>
  );
}

interface Step { key: string; at: string; title: string; detail?: string | null; payment?: CreditPayment }

export function OrderHistory({ order, events, names, branch, onChanged }: {
  order: Tables<"orders"> & { credit_payments: CreditPayment[] }; events: OrderEvent[]; names: Record<string, string>; branch: string; onChanged: () => void;
}) {
  const { isAdmin } = useAuth();
  const [removing, setRemoving] = useState<CreditPayment | null>(null);
  const online = order.channel === "online";
  const by = (id: string | null) => (id ? ` by ${names[id] ?? "a former colleague"}` : "");
  const titles: Record<string, string> = {
    pending: "Moved back to new", processing: "Not sent after all", shipped: "Sent", delivered: isPickup(order) ? "Picked up" : "Delivered",
  };
  // Confirming and cancelling are saved on the order itself, so orders from before this history show them too.
  const steps: Step[] = [
    { key: "ordered", at: order.created_at, title: online ? "Ordered on the website" : `Sold${by(order.served_by)}` },
    ...(online && order.payment_approved_at ? [{ key: "confirmed", at: order.payment_approved_at, title: `Confirmed${by(order.payment_approved_by)}`, detail: `Goods taken from ${branch}` }] : []),
    ...events.filter((e) => titles[e.kind]).map((e) => ({ key: e.id, at: e.created_at, title: `${titles[e.kind]}${by(e.created_by)}`, detail: e.note })),
    ...order.credit_payments.map((p) => ({ key: p.id, at: p.created_at, title: `Payment received${by(p.received_by)}`, detail: [methodLabel(p.payment_method), p.reference].filter(Boolean).join(", "), payment: p })),
    ...(order.cancelled_at ? [{ key: "cancelled", at: order.cancelled_at, title: `Cancelled${by(order.cancelled_by)}`, detail: order.cancellation_reason }] : []),
  ].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <section>
      <h3 className="mb-2 text-sm font-medium text-muted-foreground">What happened with this order</h3>
      <ul className="rounded-lg border px-3">
        {steps.map((s) => (
          <li key={s.key} className="flex items-start justify-between gap-3 border-b py-2.5 text-sm last:border-0">
            <div className="min-w-0">
              <p className="font-medium">{s.title}</p>
              <p className="break-words text-xs text-muted-foreground">{[format(new Date(s.at), "d MMM yyyy, HH:mm"), s.detail].filter(Boolean).join(", ")}</p>
            </div>
            {s.payment && (
              <div className="shrink-0 text-right">
                <p className="font-semibold tabular-nums">{formatInt(Number(s.payment.amount))}</p>
                {isAdmin && online && order.status !== "cancelled" && (
                  <button type="button" className="text-xs underline underline-offset-4" onClick={() => setRemoving(s.payment!)}>Remove</button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {removing && (
        <RemovePaymentDialog payment={{ id: removing.id, at: removing.created_at, amount: Number(removing.amount), method: removing.payment_method, reference: null, note: null, receivedBy: null, orders: [order.id] }}
          onClose={() => setRemoving(null)} onRemoved={() => { setRemoving(null); onChanged(); }} />
      )}
    </section>
  );
}
