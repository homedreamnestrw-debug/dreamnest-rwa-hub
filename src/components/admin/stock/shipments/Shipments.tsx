import { useState } from "react";
import { format, parseISO } from "date-fns";
import { Plus, Search } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { kigaliToday } from "@/components/admin/calendar/agenda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isOpen, itemName, usePurchasing } from "@/lib/purchasing";
import { isDone, isLate, piecesOf, reached, STEPS, useShipments, type Shipment } from "@/lib/shipments";
import { cn } from "@/lib/utils";
import { ChipButton } from "../ChipButton";
import { Deliveries } from "../Deliveries";
import { LoadState } from "../LoadState";
import { ShipmentForm } from "./ShipmentForm";
import { ShipmentView } from "./ShipmentView";

const FILTERS: { label: string; match: (s: Shipment) => boolean }[] = [
  { label: "On the way", match: (s) => !isDone(s) },
  { label: "In stock", match: isDone },
];

/** Shipments and the supplier orders they carry. The address says which one is open, so other pages can link to it. */
export function Shipments() {
  const [params, setParams] = useSearchParams();
  const id = params.get("shipment");
  const orders = params.get("list") === "orders";
  const go = (key: "shipment" | "list", value: string | null) =>
    setParams((p) => { p.delete("shipment"); p.delete("list"); if (value) p.set(key, value); return p; });

  if (id) return <ShipmentView key={id} id={id} onBack={() => go("shipment", null)} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        <ChipButton on={!orders} onClick={() => go("list", null)}>Shipments</ChipButton>
        <ChipButton on={orders} onClick={() => go("list", "orders")}>Supplier orders</ChipButton>
      </div>
      {orders ? <Deliveries /> : <ShipmentList onOpen={(s) => go("shipment", s)} />}
    </div>
  );
}

function ShipmentList({ onOpen }: { onOpen: (id: string) => void }) {
  const { data, isLoading, problem, refetch } = useShipments();
  const purchasing = usePurchasing();
  const [filter, setFilter] = useState(FILTERS[0]);
  const [search, setSearch] = useState("");
  const [making, setMaking] = useState(false);
  if (isLoading || purchasing.isLoading || problem || purchasing.problem || !data || !purchasing.data) {
    return <LoadState loading={isLoading || purchasing.isLoading} problem={problem ?? purchasing.problem} retry={() => { void refetch(); void purchasing.refetch(); }} />;
  }

  const today = kigaliToday();
  const ordersOf = (s: Shipment) => purchasing.data!.orders.filter((o) => o.shipment_id === s.id);
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = data.filter((s) => {
    const text = [s.shipment_number, s.cargo_company, s.tracking_number, ...ordersOf(s).flatMap((o) => [o.po_number, o.suppliers?.name, ...o.purchase_order_items.flatMap((i) => [itemName(i), i.supplier_name])])].join(" ").toLowerCase();
    return filter.match(s) && words.every((w) => text.includes(w));
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Search shipment, supplier or product" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
        </div>
        <Button onClick={() => setMaking(true)}><Plus className="mr-2 h-4 w-4" /> New shipment</Button>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Which shipments">
        {FILTERS.map((f) => <ChipButton key={f.label} on={f === filter} onClick={() => setFilter(f)}>{f.label} {data.filter(f.match).length}</ChipButton>)}
      </div>
      {!shown.length ? (
        <p className="rounded-lg border bg-card px-4 py-12 text-center text-muted-foreground">
          {words.length ? "Nothing here matches." : data.length ? "No shipments here." : "No shipments yet. Make one, and put your supplier orders in it."}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {shown.map((s) => {
            const at = reached(s);
            const orders = ordersOf(s);
            const late = isLate(s, today);
            const suppliers = [...new Set(orders.map((o) => o.suppliers?.name).filter(Boolean))].join(", ");
            return (
              <li key={s.id}>
                <button type="button" className="flex w-full flex-wrap items-center gap-x-6 gap-y-2.5 px-4 py-3.5 text-left hover:bg-muted/50" onClick={() => onOpen(s.id)}>
                  <span className="min-w-0 flex-1 basis-60">
                    <span className="block font-medium">{s.shipment_number} <span className="font-normal text-muted-foreground">{suppliers || "no orders yet"}</span></span>
                    <span className="block text-sm text-muted-foreground">
                      {[s.cargo_company, orders.length > 0 && `${piecesOf(orders)} pieces`].filter(Boolean).join(" · ")}
                    </span>
                    {s.expected_arrival && !isDone(s) && <span className={cn("block text-xs", late ? "font-semibold text-destructive" : "text-muted-foreground")}>{late ? "Late, expected" : "Expected"} {format(parseISO(s.expected_arrival), "d MMM yyyy")}</span>}
                  </span>
                  <span className="w-full sm:w-64">
                    <span className="mb-1.5 block text-sm font-medium">{at < 0 ? "Not ordered yet" : STEPS[at].label}</span>
                    <span className="flex gap-1" aria-hidden>{STEPS.map((x, i) => <span key={x.key} className={cn("h-1.5 flex-1 rounded-full", i <= at ? "bg-primary" : "bg-muted")} />)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {making && <ShipmentForm shipments={data} orders={purchasing.data.orders} onClose={(saved) => { setMaking(false); if (saved) onOpen(saved); }} />}
      {purchasing.data.orders.some((o) => isOpen(o) && !o.shipment_id) && data.length > 0 && !words.length && (
        <p className="text-sm text-muted-foreground">
          {purchasing.data.orders.filter((o) => isOpen(o) && !o.shipment_id).length} open supplier orders are not in a shipment. You can receive them under Supplier orders.
        </p>
      )}
    </div>
  );
}
