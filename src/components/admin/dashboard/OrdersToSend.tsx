import { useState } from "react";
import { Link } from "react-router-dom";
import { differenceInCalendarDays } from "date-fns";
import { Empty, Panel } from "@/components/admin/analytics/shared";
import { OrderDetailDialog } from "@/components/admin/OrderDetailDialog";
import { OrderActions } from "@/components/admin/orders/OrderActions";
import { Button } from "@/components/ui/button";
import type { OpenOrder } from "@/lib/dayBoard";
import { customerName } from "@/lib/orderCustomer";
import { formatRWF } from "@/lib/reportAggregations";
import { cn } from "@/lib/utils";

const SHOWN = 6;

/** Confirmed online orders that still have to leave the shop. */
export function OrdersToSend({ orders, now, onChanged, className }: {
  orders: OpenOrder[]; now: Date; onChanged: () => void; className?: string;
}) {
  const [detail, setDetail] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  return (
    <Panel title="Orders to send" note="Confirmed online orders, oldest first" className={className}
      action={<Link to="/admin/orders" className="text-sm font-medium underline underline-offset-4">All orders</Link>}>
      {!orders.length ? <Empty>Every confirmed order has been sent</Empty> : (
        <ul className="divide-y">
          {(all ? orders : orders.slice(0, SHOWN)).map((o) => {
            const days = differenceInCalendarDays(now, new Date(o.created_at));
            const pickup = o.delivery_method === "pickup";
            return (
              <li key={o.id} className="flex items-center gap-3 py-2.5 text-sm">
                <button type="button" onClick={() => setDetail(o.id)} aria-label={`Open order #${o.order_number}`}
                  className="grid min-w-0 flex-1 grid-cols-[1fr_auto] items-center gap-x-3 rounded text-left hover:underline sm:grid-cols-[3.5rem_1.1fr_1fr_3.75rem_5.75rem]">
                  <span className="font-semibold">#{o.order_number}</span>
                  <span className="order-3 truncate sm:order-none">{customerName(o)}</span>
                  <span className="order-5 col-span-2 truncate text-xs text-muted-foreground sm:order-none sm:col-span-1 sm:text-sm">
                    {pickup ? "Pickup" : o.shipping_city || o.shipping_address || "No address"}
                  </span>
                  <span className={cn("order-2 justify-self-end whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold sm:order-none sm:justify-self-start",
                    days >= 2 ? "bg-red-100 text-red-800" : days === 1 ? "bg-amber-100 text-amber-800" : "bg-muted text-muted-foreground")}>
                    {days < 1 ? "Today" : days === 1 ? "1 day" : `${days} days`}
                  </span>
                  <span className="order-4 justify-self-end tabular-nums sm:order-none">{formatRWF(o.total)}</span>
                </button>
                <OrderActions order={o} onChanged={onChanged} />
              </li>
            );
          })}
        </ul>
      )}
      {!all && orders.length > SHOWN && (
        <Button variant="link" size="sm" className="mt-1 h-auto p-0" onClick={() => setAll(true)}>Show {orders.length - SHOWN} more</Button>
      )}
      <OrderDetailDialog orderId={detail} open={!!detail} onOpenChange={(open) => !open && setDetail(null)} onOrderChanged={onChanged} />
    </Panel>
  );
}
