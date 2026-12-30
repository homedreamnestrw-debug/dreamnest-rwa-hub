import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { formatRwfPrice } from "@/lib/money";
import { costOf, isChinese, isOpen, itemName, saveOrder, type Purchasing, type SupplierOrder } from "@/lib/purchasing";
import { CURRENCIES, currencyName, formatMoney, lastRate, rateOf, useShipments } from "@/lib/shipments";
import { buildStockGroups, filterGroups, type StockLine } from "@/lib/stock";
import { ChipButton } from "./ChipButton";
import { DecimalBox } from "./DecimalBox";
import { NumberBox } from "./NumberBox";

interface Row { key: string; productId: string; optionId: string | null; name: string; quantity: number; cost: number; price: number | null; supplierName: string; hideName: boolean }

/** Makes a new order, or changes one that nothing has arrived for. */
export function OrderForm({ order, data, refresh, onClose }: {
  order?: SupplierOrder; data: Purchasing; refresh: () => Promise<unknown>; onClose: (savedId?: string) => void;
}) {
  const [supplier, setSupplier] = useState(order?.supplier_id ?? "");
  const [rows, setRows] = useState<Row[]>(() => (order?.purchase_order_items ?? []).filter((i) => i.product_id).map((i) => ({
    key: i.id, productId: i.product_id!, optionId: i.variant_id, name: itemName(i), quantity: i.quantity, cost: i.unit_cost, price: i.unit_price ?? null, supplierName: i.supplier_name ?? "", hideName: isChinese(i.supplier_name),
  })));
  const [search, setSearch] = useState("");
  const [vat, setVat] = useState((order?.tax ?? 0) > 0);
  const [expected, setExpected] = useState(order?.expected_delivery ?? "");
  const [notes, setNotes] = useState(order?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const { data: shipments } = useShipments();
  const [currency, setCurrency] = useState(order?.currency ?? "RWF");
  const [typedRate, setTypedRate] = useState<number | null | undefined>(order?.exchange_rate ?? undefined);
  const foreign = currency !== "RWF";
  // An order in a shipment uses the rate of the shipment.
  const shipmentRate = rateOf(shipments?.find((s) => s.id === order?.shipment_id), currency);
  const rate = shipmentRate ?? (typedRate !== undefined ? typedRate : lastRate(shipments ?? [], currency)
    ?? data.orders.find((o) => o.currency === currency)?.exchange_rate ?? null);
  /** What this product cost last time in this currency. */
  const lastPrice = (r: Pick<Row, "productId" | "optionId">, c: string) => data.orders.filter((o) => o.currency === c).flatMap((o) => o.purchase_order_items)
    .find((i) => i.product_id === r.productId && i.variant_id === r.optionId)?.unit_price ?? null;
  /** The invoice name used last, from this supplier if there is one. */
  const lastName = (productId: string, optionId: string | null) => {
    const used = data.orders.flatMap((o) => o.purchase_order_items.filter((i) => i.supplier_name && i.product_id === productId && i.variant_id === optionId).map((i) => ({ from: o.supplier_id, name: i.supplier_name! })));
    return (used.find((u) => u.from === supplier) ?? (supplier ? undefined : used[0]))?.name ?? "";
  };
  const chooseCurrency = (c: string) => {
    if (c === currency) return;
    setCurrency(c);
    setTypedRate(undefined);
    setRows((old) => old.map((r) => ({ ...r, price: c === "RWF" ? null : lastPrice(r, c) })));
  };

  // Products that are being prepared are not active yet, but they are on an open order.
  const groups = useMemo(() => {
    const coming = new Set(data.orders.filter(isOpen).flatMap((o) => o.purchase_order_items.map((i) => i.product_id)));
    return buildStockGroups(data.stock, null).filter((g) => g.product.is_active || coming.has(g.product.id));
  }, [data]);
  const chosen = new Set(rows.map((r) => r.optionId ?? r.productId));
  const found = search.trim() ? filterGroups(groups, search, new Set()).flatMap((g) => g.lines).filter((l) => !chosen.has(l.key)).slice(0, 15) : [];
  const withOptions = new Set(data.stock.options.map((o) => o.product_id));
  const noOption = (r: Row) => !r.optionId && withOptions.has(r.productId);

  const add = (l: StockLine) => {
    const supplierName = lastName(l.product.id, l.option?.id ?? null);
    setRows([...rows, { key: l.key, productId: l.product.id, optionId: l.option?.id ?? null, name: [l.product.name, l.option?.variant_name].filter(Boolean).join(", "), quantity: 1, cost: costOf(data, l), price: foreign ? lastPrice({ productId: l.product.id, optionId: l.option?.id ?? null }, currency) : null, supplierName, hideName: isChinese(supplierName) }]);
    setSearch("");
  };
  const change = (key: string, part: Partial<Row>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...part } : r)));
  const each = (r: Row) => (foreign ? r.price ?? 0 : r.cost);
  const subtotal = rows.reduce((s, r) => s + r.quantity * each(r), 0);
  const total = subtotal * (vat ? 1.18 : 1);
  const ready = (!!supplier || (!!order && !order.supplier_id)) && rows.length > 0 && rows.every((r) => r.quantity > 0 && !noOption(r) && (!foreign || r.price !== null)) && (!foreign || !!rate);

  const save = async () => {
    setSaving(true);
    const { data: id, error } = await saveOrder({
      id: order?.id, supplierId: supplier || null, vat, expected: expected || null, notes: notes || null,
      items: rows.map((r) => ({ product_id: r.productId, variant_id: r.optionId, quantity: r.quantity, ...(foreign ? { unit_price: r.price ?? 0 } : { unit_cost: r.cost }), ...(r.supplierName.trim() && { supplier_name: r.supplierName }) })),
      foreign: foreign && rate ? { currency, rate } : null,
    });
    if (!error) await refresh();
    setSaving(false);
    if (error) return void toast({ title: "Order not saved", description: error, variant: "destructive" });
    onClose(id ?? undefined);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-lg grid-cols-1 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{order ? `Change ${order.po_number}` : "New order"}</DialogTitle>
          <DialogDescription>Costs are filled in from the product and can be changed for this order.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label>Supplier</Label>
          {data.suppliers.length ? (
            <Select value={supplier} onValueChange={setSupplier}>
              <SelectTrigger className="h-11" aria-label="Supplier"><SelectValue placeholder="Choose the supplier" /></SelectTrigger>
              <SelectContent>{data.suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
            </Select>
          ) : <Button asChild variant="outline" className="h-11 w-full"><Link to="/admin/suppliers">Add your first supplier</Link></Button>}
        </div>
        {(shipments || foreign) && (
          <div className="space-y-2">
            <Label>Prices in</Label>
            <div className="flex flex-wrap items-center gap-2">
              {CURRENCIES.map((c) => <ChipButton key={c} on={c === currency} onClick={() => chooseCurrency(c)}>{currencyName(c)}</ChipButton>)}
              {foreign && (shipmentRate
                ? <span className="text-sm text-muted-foreground">1 {currencyName(currency)} = Rwf {shipmentRate}, from the shipment</span>
                : <span className="flex items-center gap-2 text-sm">1 {currencyName(currency)} = Rwf <DecimalBox key={currency} label="Exchange rate" value={rate} onChange={setTypedRate} /></span>)}
            </div>
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="order-search">Products</Label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input id="order-search" className="h-11 pl-10" placeholder="Search a product, size or colour to add" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {search.trim() && (
            <ul className="max-h-60 divide-y overflow-y-auto rounded-lg border">
              {found.map((l) => (
                <li key={l.key}>
                  <button type="button" className="flex w-full justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted" onClick={() => add(l)}>
                    <span>{l.product.name}{l.option && <span className="text-muted-foreground">, {l.option.variant_name}</span>}</span>
                    <span className="whitespace-nowrap text-muted-foreground">{l.total} left</span>
                  </button>
                </li>
              ))}
              {!found.length && <li className="px-3 py-2.5 text-sm text-muted-foreground">Nothing to add with this name.</li>}
            </ul>
          )}
          {rows.length > 0 && (
            <ul className="divide-y rounded-lg border">
              {rows.map((r) => (
                <li key={r.key} className="space-y-2 px-3 py-2.5 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium leading-snug">{r.name}</span>
                    <button type="button" className="-mr-1 p-1 text-muted-foreground hover:text-destructive" aria-label={`Remove ${r.name}`} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}><X className="h-4 w-4" /></button>
                  </div>
                  {noOption(r) && <p className="text-xs text-destructive">Remove this line and add the size or colour you want.</p>}
                  <div className="flex items-center gap-2">
                    <NumberBox label={`Quantity ${r.name}`} value={r.quantity} onChange={(quantity) => change(r.key, { quantity })} />
                    <span className="text-muted-foreground">× {foreign ? currencyName(currency) : "Rwf"}</span>
                    {foreign
                      ? <DecimalBox key={currency} label={`Price ${r.name}`} value={r.price} onChange={(price) => change(r.key, { price })} />
                      : <NumberBox label={`Cost ${r.name}`} max={1_000_000_000} className="w-28" value={r.cost} onChange={(cost) => change(r.key, { cost })} />}
                    <span className="ml-auto whitespace-nowrap tabular-nums">{formatMoney(r.quantity * each(r), currency)}</span>
                  </div>
                  {shipments && !r.hideName && <Input aria-label={`Supplier's name for ${r.name}`} className="h-9 text-sm" maxLength={300} placeholder="Name on the supplier's invoice, if different" value={r.supplierName} onChange={(e) => change(r.key, { supplierName: e.target.value })} />}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 text-sm">
          <label className="flex items-center gap-2"><Checkbox checked={vat} onCheckedChange={(v) => setVat(v === true)} /> Add 18% VAT</label>
          <span className="text-right text-base font-semibold">Total {formatMoney(total, currency)}{foreign && !!rate && <span className="block text-sm font-normal text-muted-foreground">about {formatRwfPrice(total * rate)}</span>}</span>
        </div>
        <div className="space-y-2">
          <Label htmlFor="order-expected">Expected on (optional)</Label>
          <Input id="order-expected" type="date" className="h-11" value={expected} onChange={(e) => setExpected(e.target.value)} />
          <p className="text-xs text-muted-foreground">It appears in the calendar, and on the Dashboard when it is late.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="order-notes">Notes (optional)</Label>
          <Textarea id="order-notes" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <Button className="h-11 w-full" disabled={saving || !ready} onClick={save}>{saving ? "Saving..." : order ? "Save the order" : "Make the order"}</Button>
      </DialogContent>
    </Dialog>
  );
}
