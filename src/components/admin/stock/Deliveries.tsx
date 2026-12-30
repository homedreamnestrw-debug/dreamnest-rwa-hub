import { useState } from "react";
import { format, parseISO } from "date-fns";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatRwfPrice } from "@/lib/money";
import { hasArrivals, isOpen, itemName, orderStatus, usePurchasing, type SupplierOrder } from "@/lib/purchasing";
import { cn } from "@/lib/utils";
import { ChipButton } from "./ChipButton";
import { LoadState } from "./LoadState";
import { OrderDialog } from "./OrderDialog";
import { OrderForm } from "./OrderForm";

const FILTERS: { label: string; match: (o: SupplierOrder) => boolean }[] = [
  { label: "Open", match: isOpen },
  { label: "Received", match: (o) => o.status === "received" },
  { label: "Cancelled", match: (o) => o.status === "cancelled" },
];

/** The orders to suppliers, and receiving what arrives. */
export function Deliveries() {
  const { data, isLoading, problem, refetch, refresh } = usePurchasing();
  const [filter, setFilter] = useState(FILTERS[0]);
  const [search, setSearch] = useState("");
  const [opened, setOpened] = useState<{ id: string; receive?: boolean } | null>(null);
  const [making, setMaking] = useState(false);
  if (isLoading || problem || !data) return <LoadState loading={isLoading} problem={problem} retry={() => refetch()} />;

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = data.orders.filter((o) => {
    const text = [o.po_number, o.suppliers?.name, ...o.purchase_order_items.flatMap((i) => [itemName(i), i.supplier_name])].join(" ").toLowerCase();
    return filter.match(o) && words.every((w) => text.includes(w));
  });
  const today = format(new Date(), "yyyy-MM-dd");
  const order = data.orders.find((o) => o.id === opened?.id);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Search order, supplier or product" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
        </div>
        <Button onClick={() => setMaking(true)}><Plus className="mr-2 h-4 w-4" /> New order</Button>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {FILTERS.map((f) => <ChipButton key={f.label} on={f === filter} onClick={() => setFilter(f)}>{f.label} {data.orders.filter(f.match).length}</ChipButton>)}
      </div>
      {shown.length === 0 ? (
        <p className="rounded-lg border bg-card py-12 text-center text-muted-foreground">{words.length ? "Nothing here matches." : "No orders here."}</p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {shown.map((o) => {
            const ordered = o.purchase_order_items.reduce((s, i) => s + i.quantity, 0);
            const arrived = o.purchase_order_items.reduce((s, i) => s + i.received_quantity, 0);
            const late = isOpen(o) && !!o.expected_delivery && o.expected_delivery < today;
            return (
              <li key={o.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <button type="button" className="min-w-0 flex-1 basis-60 text-left" onClick={() => setOpened({ id: o.id })}>
                  <span className="block font-medium">{o.suppliers?.name ?? "Unknown supplier"} <span className="font-normal text-muted-foreground">{o.po_number}</span></span>
                  <span className="block truncate text-sm text-muted-foreground">{o.purchase_order_items.map((i) => `${i.quantity} ${itemName(i)}`).join(", ") || "Empty order"}</span>
                  <span className="block text-xs text-muted-foreground">
                    {hasArrivals(o) ? `${arrived} of ${ordered} arrived` : `${ordered} piece${ordered === 1 ? "" : "s"}`} · {formatRwfPrice(o.total)}
                    {o.expected_delivery && isOpen(o) && <> · <span className={cn(late && "font-semibold text-destructive")}>{late ? "late, " : ""}expected {format(parseISO(o.expected_delivery), "d MMM")}</span></>}
                  </span>
                </button>
                <span className={cn("rounded-md px-2 py-1 text-xs font-semibold", o.status === "received" ? "bg-green-100 text-green-900" : o.status === "sent" ? "bg-sky-100 text-sky-900" : "bg-muted text-muted-foreground")}>{orderStatus(o)}</span>
                {isOpen(o) && <Button variant={o.status === "sent" ? "default" : "outline"} size="sm" onClick={() => setOpened({ id: o.id, receive: true })}>Receive</Button>}
              </li>
            );
          })}
        </ul>
      )}
      {making && <OrderForm data={data} refresh={refresh} onClose={(id) => { setMaking(false); if (id) setOpened({ id }); }} />}
      {order && !making && <OrderDialog key={order.id} order={order} startReceiving={opened?.receive} data={data} refresh={refresh} onClose={() => setOpened(null)} />}
    </div>
  );
}
