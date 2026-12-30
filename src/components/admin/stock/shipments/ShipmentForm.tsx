import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { hasArrivals, itemName, supplierOf, type SupplierOrder } from "@/lib/purchasing";
import { canShip, formatMoney, lastRate, orderAmount, rateOf, saveShipment, useRefreshShipments, type Shipment } from "@/lib/shipments";
import { DecimalBox } from "../DecimalBox";

/** Makes a shipment, or changes one. */
export function ShipmentForm({ shipment = null, shipments, orders, onClose }: {
  shipment?: Shipment | null; shipments: Shipment[]; orders: SupplierOrder[]; onClose: (savedId?: string) => void;
}) {
  const refresh = useRefreshShipments();
  const [cargo, setCargo] = useState(shipment?.cargo_company ?? "");
  const [tracking, setTracking] = useState(shipment?.tracking_number ?? "");
  const [expected, setExpected] = useState(shipment?.expected_arrival ?? "");
  const [cbm, setCbm] = useState(shipment?.cbm ?? null);
  const [usd, setUsd] = useState(shipment ? rateOf(shipment, "USD") : lastRate(shipments, "USD"));
  const [cny, setCny] = useState(shipment ? rateOf(shipment, "CNY") : lastRate(shipments, "CNY"));
  const [notes, setNotes] = useState(shipment?.notes ?? "");
  const mine = orders.filter((o) => shipment && o.shipment_id === shipment.id);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(mine.map((o) => o.id)));
  const [saving, setSaving] = useState(false);
  const choices = [...mine, ...orders.filter(canShip)];
  const cargoNames = [...new Set(shipments.map((s) => s.cargo_company).filter((n): n is string => !!n))];

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    const { data: id, error } = await saveShipment(
      { cargo_company: cargo, tracking_number: tracking, expected_arrival: expected || null, cbm: cbm || null, usd_rate: usd || null, cny_rate: cny || null, notes },
      [...chosen], shipment?.id ?? null);
    if (!error) await refresh();
    setSaving(false);
    if (error) return void toast({ title: "Shipment not saved", description: error, variant: "destructive" });
    onClose(id ?? undefined);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-lg grid-cols-1 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{shipment ? `Change ${shipment.shipment_number}` : "New shipment"}</DialogTitle>
          <DialogDescription>You can fill in the rest later, while the goods travel.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="space-y-2">
            <p className="text-sm font-medium">Supplier orders in it</p>
            {choices.length ? (
              <ul className="max-h-60 divide-y overflow-y-auto rounded-lg border">
                {choices.map((o) => (
                  <li key={o.id}>
                    <label className="flex items-start gap-3 px-3 py-2.5 text-sm">
                      <Checkbox className="mt-0.5" checked={chosen.has(o.id)} disabled={mine.includes(o) && hasArrivals(o)}
                        onCheckedChange={(on) => setChosen((old) => { const next = new Set(old); if (on) next.add(o.id); else next.delete(o.id); return next; })} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{supplierOf(o)} <span className="font-normal text-muted-foreground">{o.po_number}</span></span>
                        <span className="block truncate text-xs text-muted-foreground">{o.purchase_order_items.map((i) => `${i.quantity} ${itemName(i)}`).join(", ")}</span>
                      </span>
                      <span className="whitespace-nowrap tabular-nums">{formatMoney(orderAmount(o), o.currency ?? "RWF")}</span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : <p className="rounded-lg border px-3 py-2.5 text-sm text-muted-foreground">No open supplier orders. Make the order under Supplier orders, then add it here.</p>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="ship-cargo">Cargo company</Label>
              <Input id="ship-cargo" className="h-11" list="ship-cargos" maxLength={120} value={cargo} onChange={(e) => setCargo(e.target.value)} />
              <datalist id="ship-cargos">{cargoNames.map((n) => <option key={n} value={n} />)}</datalist>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ship-tracking">Tracking number</Label>
              <Input id="ship-tracking" className="h-11" maxLength={120} value={tracking} onChange={(e) => setTracking(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ship-expected">Expected arrival</Label>
              <Input id="ship-expected" type="date" className="h-11" value={expected} onChange={(e) => setExpected(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ship-cbm">Volume in CBM</Label>
              <DecimalBox id="ship-cbm" className="w-full" value={cbm} onChange={setCbm} />
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">Exchange rates</p>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <label className="space-y-1.5"><span className="block text-muted-foreground">1 USD in RWF</span><DecimalBox className="w-full" value={usd} onChange={setUsd} /></label>
              <label className="space-y-1.5"><span className="block text-muted-foreground">1 RMB in RWF</span><DecimalBox className="w-full" value={cny} onChange={setCny} /></label>
            </div>
            <p className="text-xs text-muted-foreground">Orders and payments of this shipment follow these rates. One payment can have its own.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="ship-notes">Notes</Label>
            <Textarea id="ship-notes" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <Button type="submit" className="h-11 w-full" disabled={saving}>{saving ? "Saving..." : shipment ? "Save the shipment" : "Make the shipment"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
