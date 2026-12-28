import { differenceInCalendarDays, format, formatDistance } from "date-fns";
import { itemsText, paymentText, placeText, stageOf, type ActiveOrder, type ShopOrder } from "@/lib/orders";
import { customerName, customerPhone } from "@/lib/orderCustomer";
import { formatInt } from "@/lib/reportAggregations";
import { cn } from "@/lib/utils";
import { OrderActions } from "./OrderActions";

const LOOK = { green: "bg-emerald-100 text-emerald-900", amber: "bg-amber-100 text-amber-900", blue: "bg-sky-100 text-sky-900", grey: "bg-muted text-foreground" };

export function PaymentTag({ order }: { order: ActiveOrder }) {
  const { look, text } = paymentText(order);
  return <span className={cn("whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium", LOOK[look])}>{text}</span>;
}

export function OrderList({ rows, now, branchName, onOpen, onChanged }: {
  rows: ShopOrder[]; now: Date; branchName: (id: string | null) => string; onOpen: (id: string) => void; onChanged: () => void;
}) {
  const time = (o: ShopOrder) => {
    const stage = stageOf(o);
    const days = differenceInCalendarDays(now, new Date(o.created_at));
    if (stage === "check" && (o.status === "shipped" || o.status === "delivered")) return <span className="font-medium text-red-700">Already sent, stock not taken</span>;
    if (["check", "send"].includes(stage) && days >= 1) return <span className={cn(days >= 2 && "font-medium text-red-700")}>Waiting {days} {days === 1 ? "day" : "days"}</span>;
    return days < 1 ? formatDistance(new Date(o.created_at), now, { addSuffix: true }) : format(new Date(o.created_at), "d MMM yyyy, HH:mm");
  };
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {rows.map((o) => (
        <li key={o.id} className="grid gap-x-4 gap-y-2 p-3 text-sm lg:grid-cols-[8.5rem_1fr_1.5fr_9.5rem_14rem] lg:items-center">
          <div className="flex items-baseline justify-between gap-3 lg:block">
            <button type="button" onClick={() => onOpen(o.id)} aria-label={`Open order #${o.order_number}`} className="font-semibold underline-offset-4 hover:underline">#{o.order_number}</button>
            <p className="text-xs text-muted-foreground">{time(o)}</p>
          </div>
          <button type="button" tabIndex={-1} onClick={() => onOpen(o.id)} className="min-w-0 text-left">
            <span className="block truncate font-medium">{customerName(o)}</span>
            <span className="block truncate text-xs text-muted-foreground">{customerPhone(o) ?? "No phone"}</span>
          </button>
          <div className="min-w-0">
            <p className="line-clamp-2">{itemsText(o)}</p>
            <p className="truncate text-xs text-muted-foreground">{placeText(o) || branchName(o.location_id)}</p>
          </div>
          <div className="flex items-center justify-between gap-2 lg:block lg:space-y-1">
            <p className="font-semibold tabular-nums">{formatInt(o.total)}</p><PaymentTag order={o} />
          </div>
          <div className="flex justify-end empty:hidden"><OrderActions order={o} onChanged={onChanged} /></div>
        </li>
      ))}
    </ul>
  );
}
