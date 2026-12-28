import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ProductThumb } from "@/components/ui/product-thumb";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { formatRwfPrice } from "@/lib/money";
import { orderPlan, saveOrder, setSupplier, usePurchasing, type OrderLine } from "@/lib/purchasing";
import { cn, visibleImages } from "@/lib/utils";
import { ChipButton } from "./ChipButton";
import { LoadState } from "./LoadState";
import { NumberBox } from "./NumberBox";
import { OrderDialog } from "./OrderDialog";

const PERIODS = [30, 60, 90, 120];

/** What to buy, worked out from the sales, with one order for each supplier. */
export function ToOrder() {
  const { data, isLoading, problem, refetch, refresh } = usePurchasing();
  const [days, setDays] = useState(60);
  /** Numbers the person typed over the suggestion. */
  const [typed, setTyped] = useState<Record<string, number>>({});
  const [withSoldOut, setWithSoldOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [openOrder, setOpenOrder] = useState<string | null>(null);

  const plan = useMemo(() => (data ? orderPlan(data, days) : []), [data, days]);
  if (isLoading || problem || !data) return <LoadState loading={isLoading} problem={problem} retry={() => refetch()} />;

  // Nothing sold in 30 days may mean "nobody wants it" or "it was never there to buy": the person decides.
  const quiet = (l: OrderLine) => l.line.total <= 0 && l.line.sold30 === 0 && l.onTheWay === 0;
  const shown = plan.filter((l) => l.suggested > 0 || l.line.key in typed || (withSoldOut && quiet(l)));
  const amount = (l: OrderLine) => typed[l.line.key] ?? l.suggested;
  const groups = [...data.suppliers, null]
    .map((supplier) => ({ supplier, lines: shown.filter((l) => l.supplierId === (supplier?.id ?? null)) }))
    .filter((g) => g.lines.length);

  const makeOrder = async (supplierId: string, lines: OrderLine[]) => {
    setBusy(true);
    const { data: id, error } = await saveOrder({
      supplierId, vat: false, expected: null, notes: null,
      items: lines.filter((l) => amount(l) > 0).map((l) => ({ product_id: l.line.product.id, variant_id: l.line.option?.id ?? null, quantity: amount(l), unit_cost: l.cost })),
    });
    if (error) toast({ title: "Order not made", description: error, variant: "destructive" });
    else {
      const done = new Set(lines.map((l) => l.line.key));
      await refresh();
      setTyped((old) => Object.fromEntries(Object.entries(old).filter(([key]) => !done.has(key))));
      setOpenOrder(id);
    }
    setBusy(false);
  };

  const chooseSupplier = async (lines: OrderLine[], supplierId: string) => {
    setBusy(true);
    const error = await setSupplier([...new Set(lines.map((l) => l.line.product.id))], supplierId);
    if (error) toast({ title: "Supplier not saved", description: error, variant: "destructive" });
    else await refresh();
    setBusy(false);
  };

  const supplierSelect = (label: string, lines: OrderLine[], className: string) => (
    <Select value="" disabled={busy} onValueChange={(id) => chooseSupplier(lines, id)}>
      <SelectTrigger className={className} aria-label={label}><SelectValue placeholder={label} /></SelectTrigger>
      <SelectContent>{data.suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
    </Select>
  );
  const quietCount = plan.filter(quiet).length;
  const order = data.orders.find((o) => o.id === openOrder);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">Worked out from the last 30 days of sales, minus what you have and what is on the way.</p>
        <Select value={String(days)} onValueChange={(v) => { setDays(Number(v)); setTyped({}); }}>
          <SelectTrigger className="w-full sm:w-52" aria-label="Order enough for"><SelectValue /></SelectTrigger>
          <SelectContent>{PERIODS.map((n) => <SelectItem key={n} value={String(n)}>Enough for: {n} days</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {quietCount > 0 && <ChipButton on={withSoldOut} onClick={() => setWithSoldOut(!withSoldOut)}>Also show sold out without sales {quietCount}</ChipButton>}

      {groups.length === 0 && <p className="rounded-lg border bg-card py-12 text-center text-muted-foreground">Nothing to order for the next {days} days.</p>}
      {groups.map(({ supplier, lines }) => {
        const total = lines.reduce((s, l) => s + amount(l) * l.cost, 0);
        const noCost = lines.some((l) => amount(l) > 0 && !l.cost);
        return (
          <section key={supplier?.id ?? "none"} aria-label={supplier?.name ?? "No supplier yet"} className="rounded-lg border bg-card">
            <h2 className="border-b px-4 py-3 font-semibold">{supplier?.name ?? "No supplier yet"}</h2>
            <div className="hidden grid-cols-[1fr_5rem_7rem_7rem_7rem_8rem] gap-3 border-b px-4 py-2 text-right text-xs text-muted-foreground md:grid">
              <span /><span>Have</span><span>On the way</span><span>Sold in 30 days</span><span className="text-center">Order</span><span>Cost</span>
            </div>
            <ul className="divide-y">
              {lines.map((l, i) => {
                const { product, option } = l.line;
                const name = [product.name, option?.variant_name].filter(Boolean).join(", ");
                const first = lines[i - 1]?.line.product.id !== product.id;
                return (
                  <li key={l.line.key} className="px-4 py-3">
                    <div className="grid grid-cols-[1fr_auto] items-center gap-3 text-sm md:grid-cols-[1fr_5rem_7rem_7rem_7rem_8rem]">
                      <div className="flex min-w-0 items-center gap-3">
                        <ProductThumb src={visibleImages(product)[0]} alt={product.name} className="h-10 w-10" />
                        <div className="min-w-0">
                          <span className="block font-medium leading-snug">{product.name}</span>
                          {option && <span className="block text-xs text-muted-foreground">{option.variant_name}</span>}
                          <span className="block text-xs text-muted-foreground md:hidden">
                            <span className={cn(l.line.total <= 0 && "font-semibold text-destructive")}>{l.line.total} left</span>
                            {` · ${l.line.sold30} sold`}{l.onTheWay > 0 && ` · ${l.onTheWay} on the way`}
                          </span>
                        </div>
                      </div>
                      <span className={cn("hidden text-right tabular-nums md:block", l.line.total <= 0 && "font-semibold text-destructive")}>{l.line.total}</span>
                      <span className="hidden text-right tabular-nums md:block">{l.onTheWay || ""}</span>
                      <span className="hidden text-right tabular-nums md:block">{l.line.sold30}</span>
                      <div className="justify-self-end md:justify-self-center">
                        <NumberBox label={`Order ${name}`} value={amount(l)} onChange={(n) => setTyped({ ...typed, [l.line.key]: n })} />
                      </div>
                      <span className="hidden text-right tabular-nums md:block">{!l.cost ? <span className="text-xs text-muted-foreground">No cost price</span> : formatRwfPrice(amount(l) * l.cost)}</span>
                    </div>
                    {!supplier && first && data.suppliers.length > 0 && supplierSelect(`Supplier of ${product.name}`, [l], "mt-2 h-9 w-full md:ml-[3.25rem] md:w-72")}
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
              <p className="text-sm"><b>{formatRwfPrice(total)}</b>{noCost && <span className="text-muted-foreground"> without the products that have no cost price</span>}</p>
              {supplier ? (
                <Button className="h-11 w-full sm:w-auto" disabled={busy || !lines.some((l) => amount(l) > 0)} onClick={() => makeOrder(supplier.id, lines)}>Make the order</Button>
              ) : data.suppliers.length ? (
                supplierSelect("All from the same supplier", lines, "h-11 w-full sm:w-72")
              ) : (
                <Button asChild variant="outline" className="h-11 w-full sm:w-auto"><Link to="/admin/suppliers">Add your first supplier</Link></Button>
              )}
            </div>
          </section>
        );
      })}
      {order && <OrderDialog order={order} data={data} refresh={refresh} onClose={() => setOpenOrder(null)} />}
    </div>
  );
}
