import { cn } from "@/lib/utils";

/** How far an online order is. Shown in the admin and in the customer's account. */
export function OrderSteps({ status, confirmed, pickup }: { status: string; confirmed: boolean; pickup: boolean }) {
  const names = pickup ? ["Ordered", "Confirmed", "Picked up"] : ["Ordered", "Confirmed", "Sent", "Delivered"];
  const done = status === "delivered" ? names.length : status === "shipped" && !pickup ? 3 : confirmed || status === "shipped" ? 2 : 1;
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
