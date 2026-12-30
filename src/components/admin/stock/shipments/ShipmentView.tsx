import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { ArrowLeft, Check, FileUp, Paperclip, Pencil, Plus } from "lucide-react";
import { kigaliToday } from "@/components/admin/calendar/agenda";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { loadPayees } from "@/lib/expenses";
import { formatRwfPrice } from "@/lib/money";
import { isOpen, itemName, orderStatus, supplierOf, usePurchasing } from "@/lib/purchasing";
import {
  costRate, currencyName, deleteShipment, formatMoney, formatRate, isLate, nextStep, orderAmount, PARTS, piecesOf, reached, stepDay, STEPS, supplierBalance,
  useRefreshShipments, useShipmentCosts, useShipmentFiles, useShipments, type ShipmentCost, type ShipmentPart, type StepKey,
} from "@/lib/shipments";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { LoadState } from "../LoadState";
import { OrderDialog } from "../OrderDialog";
import { ChipButton } from "../ChipButton";
import { CostDialog } from "./CostDialog";
import { Costing } from "./Costing";
import { ShipmentFiles } from "./ShipmentFiles";
import { NewProducts } from "./NewProducts";
import { ShipmentForm } from "./ShipmentForm";
import { StepDialog } from "./StepDialog";
import { UploadList } from "./UploadList";

const day = (d: string) => format(parseISO(d), "d MMM");

/** One shipment: its road, orders, money and papers. */
export function ShipmentView({ id, onBack }: { id: string; onBack: () => void }) {
  const { isAdmin } = useAuth();
  const { data, isLoading, problem, refetch } = useShipments();
  const purchasing = usePurchasing();
  const costs = useShipmentCosts(id, isAdmin);
  const { data: files } = useShipmentFiles(id);
  const refresh = useRefreshShipments();
  const [step, setStep] = useState<StepKey | null>(null);
  const [changing, setChanging] = useState(false);
  const [order, setOrder] = useState<{ id: string; receive?: boolean } | null>(null);
  const [money, setMoney] = useState<{ cost: ShipmentCost | null; part: ShipmentPart; what?: string } | null>(null);
  const [pricing, setPricing] = useState(false);
  const [adding, setAdding] = useState<"list" | "hand" | null>(null);
  const cache = useQueryClient();
  const { data: categories = [] } = useQuery({
    queryKey: ["admin-category-names"],
    queryFn: async () => { const { data, error } = await supabase.from("categories").select("id, name").order("name"); if (error) throw error; return data; },
  });
  const [payees, setPayees] = useState<string[]>([]);
  useEffect(() => { if (isAdmin) loadPayees().then(setPayees).catch(() => undefined); }, [isAdmin]);

  const back = <Button variant="ghost" size="sm" className="-ml-2" onClick={onBack}><ArrowLeft className="mr-1.5 h-4 w-4" /> All shipments</Button>;
  const shipment = data?.find((s) => s.id === id);
  if (isLoading || purchasing.isLoading || problem || purchasing.problem || !purchasing.data || !shipment) {
    return <div>{back}<LoadState loading={isLoading || purchasing.isLoading} problem={problem ?? purchasing.problem ?? "This shipment no longer exists."} retry={() => { void refetch(); void purchasing.refetch(); }} /></div>;
  }

  const orders = purchasing.data.orders.filter((o) => o.shipment_id === id);
  const at = reached(shipment);
  const next = nextStep(shipment);
  const late = isLate(shipment, kigaliToday());
  const paid = costs.data ?? [];
  const sum = (part?: ShipmentPart) => paid.filter((c) => !part || c.shipment_part === part).reduce((s, c) => s + Number(c.amount), 0);
  const opened = purchasing.data.orders.find((o) => o.id === order?.id);
  const allRefresh = async () => { await refresh(); await Promise.all([purchasing.refresh(), cache.invalidateQueries({ queryKey: ["admin-new-products"] })]); };

  const remove = async () => {
    if (!window.confirm(`Delete ${shipment.shipment_number}? Its supplier orders stay.`)) return;
    const error = await deleteShipment(id, files ?? []);
    if (error) return void toast({ title: "Shipment not deleted", description: error, variant: "destructive" });
    onBack();
    await refresh();
  };

  if (adding) return <UploadList shipment={shipment} shipments={data!} data={purchasing.data} categories={categories} byHand={adding === "hand"} onBack={() => setAdding(null)} onSaved={allRefresh} />;
  return (
    <div className="space-y-4">
      {back}
      <section aria-label="Status" className="space-y-5 rounded-lg border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">Shipment {shipment.shipment_number}</h2>
            <p className="text-sm text-muted-foreground">
              {[shipment.cargo_company, shipment.tracking_number && `tracking ${shipment.tracking_number}`, `${piecesOf(orders)} pieces`, shipment.cbm && `${Number(shipment.cbm)} CBM`].filter(Boolean).join(" · ")}
            </p>
            {shipment.expected_arrival && at < 5 && <p className={cn("text-sm", late ? "font-semibold text-destructive" : "text-muted-foreground")}>{late ? "Late, expected" : "Expected"} {format(parseISO(shipment.expected_arrival), "d MMM yyyy")}</p>}
            {shipment.notes && <p className="mt-1 whitespace-pre-line text-sm">{shipment.notes}</p>}
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            <Button variant="outline" className="flex-1" onClick={() => setChanging(true)}><Pencil className="mr-2 h-4 w-4" /> Change</Button>
            {next?.ask && <Button className="flex-1" onClick={() => setStep(next.key)}>{next.ask}</Button>}
          </div>
        </div>
        <ol className="grid gap-1 md:grid-cols-8 md:gap-0">
          {STEPS.map((s, i) => {
            const on = stepDay(shipment, s.key);
            const isNext = i === at + 1;
            const inner = (
              <>
                {i > 0 && <span aria-hidden className={cn("absolute right-1/2 top-[13px] hidden h-0.5 w-full md:block", i <= at ? "bg-primary" : "bg-border")} />}
                <span className={cn("relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold",
                  on ? "border-primary bg-primary text-primary-foreground" : isNext ? "border-primary bg-card" : "border-border bg-card text-muted-foreground")}>{on ? <Check className="h-3.5 w-3.5" /> : i + 1}</span>
                <span className="flex-1 text-sm font-medium md:mt-1.5 md:flex-none">{s.label}</span>
                <span className="text-xs text-muted-foreground">{on ? day(on) : i < at ? "No day" : isNext ? (s.key === "in_stock" ? "Receive the orders" : "Next") : ""}&nbsp;</span>
              </>
            );
            const look = "relative flex w-full items-center gap-3 rounded-md py-1 text-left md:flex-col md:gap-0 md:text-center";
            return <li key={s.key}>{s.key === "in_stock" ? <div className={look}>{inner}</div>
              : <button type="button" className={cn(look, "hover:bg-muted/60")} aria-label={`${s.label}${on ? `, ${day(on)}` : ""}`} onClick={() => setStep(s.key)}>{inner}</button>}</li>;
          })}
        </ol>
      </section>

      {isAdmin && (
        <div role="group" aria-label="What to see" className="flex gap-2">
          <ChipButton on={!pricing} onClick={() => setPricing(false)}>Follow</ChipButton>
          <ChipButton on={pricing} onClick={() => setPricing(true)}>Cost and price</ChipButton>
        </div>
      )}
      {pricing && (costs.data
        ? <Costing shipment={shipment} orders={orders} costs={costs.data} onChangeShipment={() => setChanging(true)} onRecord={(part, what) => setMoney({ cost: null, part, what })} />
        : <LoadState loading={costs.isLoading} problem="The payments could not be loaded." retry={() => { void costs.refetch(); }} />)}

      {!pricing && <div className="grid items-start gap-4 lg:grid-cols-[1.35fr_1fr]">
        <div className="space-y-4">
          <section aria-label="Supplier orders" className="rounded-lg border bg-card p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="mr-auto font-semibold">Supplier orders</h3>
              {!stepDay(shipment, "in_stock") && <>
                <Button size="sm" variant="outline" onClick={() => setAdding("hand")}><Plus className="mr-1.5 h-4 w-4" /> Add by hand</Button>
                <Button size="sm" variant="outline" onClick={() => setAdding("list")}><FileUp className="mr-1.5 h-4 w-4" /> Upload a list</Button>
              </>}
            </div>
            {orders.length ? (
              <ul className="divide-y">
                {orders.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                    <button type="button" className="min-w-0 flex-1 basis-48 text-left text-sm" onClick={() => setOrder({ id: o.id })}>
                      <span className="block font-medium">{supplierOf(o)} <span className="font-normal text-muted-foreground">{o.po_number}, {orderStatus(o).toLowerCase()}</span></span>
                      <span className="block text-muted-foreground">{o.purchase_order_items.map((i) => `${i.quantity} ${itemName(i)}`).join(", ")}</span>
                    </button>
                    <span className="text-sm font-medium tabular-nums">{formatMoney(orderAmount(o), o.currency ?? "RWF")}</span>
                    {isOpen(o) && <Button size="sm" variant={at >= 5 ? "default" : "outline"} onClick={() => setOrder({ id: o.id, receive: true })}>Receive</Button>}
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">No orders in it yet. Add the products by hand or upload the list of the supplier, or tap Change to add an order you made.</p>}
          </section>

          <NewProducts shipmentId={id} categories={categories} />

          {isAdmin && (
            <section aria-label="Expenses" className="rounded-lg border bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold">Payments and expenses</h3>
                <Button size="sm" variant="outline" onClick={() => setMoney({ cost: null, part: at >= 5 ? "landed" : "source" })}><Plus className="mr-1.5 h-4 w-4" /> Add an expense</Button>
              </div>
              {costs.isError && <p className="py-3 text-sm text-destructive">The payments could not be loaded. <button type="button" className="underline" onClick={() => costs.refetch()}>Try again</button></p>}
              {costs.data && !paid.length && <p className="py-3 text-sm text-muted-foreground">Nothing recorded yet. Each payment also appears in Expenses, so you type it once.</p>}
              {PARTS.filter((p) => paid.some((c) => c.shipment_part === p.key)).map((p) => (
                <div key={p.key} className="mt-3">
                  <p className="flex justify-between rounded-md bg-muted px-3 py-1.5 text-sm font-medium"><span>{p.label}</span><span className="tabular-nums">{formatRwfPrice(sum(p.key))}</span></p>
                  <ul className="divide-y">
                    {paid.filter((c) => c.shipment_part === p.key).map((c) => (
                      <li key={c.id} className="flex items-center gap-2 px-3">
                        <button type="button" className="flex min-w-0 flex-1 items-center justify-between gap-3 py-2.5 text-left text-sm" onClick={() => setMoney({ cost: c, part: p.key })}>
                          <span className="min-w-0">
                            <span className="block font-medium">{c.description}</span>
                            <span className="block text-xs text-muted-foreground">{[day(c.expense_date), c.paid_to].filter(Boolean).join(" · ")}</span>
                          </span>
                          <span className="shrink-0 text-right tabular-nums">
                            <span className="block font-medium">{formatRwfPrice(c.amount)}</span>
                            {c.foreign_amount && <span className="block text-xs text-muted-foreground">{formatMoney(Number(c.foreign_amount), c.currency)} at {formatRate(costRate(c)!)}</span>}
                          </span>
                        </button>
                        {c.receipt_url && <a href={c.receipt_url} target="_blank" rel="noreferrer" aria-label={`Receipt of ${c.description}`} className="p-1.5 text-primary"><Paperclip className="h-4 w-4" /></a>}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {paid.length > 0 && <p className="mt-2 flex justify-between border-t-2 px-3 pt-3 font-semibold"><span>Spent so far</span><span className="tabular-nums">{formatRwfPrice(sum())}</span></p>}
            </section>
          )}
        </div>

        <div className="space-y-4">
          {isAdmin && (
            <section aria-label="Paid to the supplier" className="space-y-3 rounded-lg border bg-card p-4 text-sm">
              <h3 className="text-base font-semibold">Paid to the supplier</h3>
              {costs.data && supplierBalance(orders, paid).map((b) => {
                const left = Math.round((b.ordered - b.paid) * 100) / 100;
                return (
                  <dl key={b.currency} className="grid grid-cols-[1fr_auto] gap-y-1.5 tabular-nums [&>dd]:text-right">
                    <dt>Ordered</dt><dd>{formatMoney(b.ordered, b.currency)}</dd>
                    <dt>Paid</dt><dd>{formatMoney(b.paid, b.currency)}</dd>
                    <dt className="font-semibold">{left < 0 ? "Paid too much" : "Still to pay"}</dt><dd className="font-semibold">{formatMoney(Math.abs(left), b.currency)}</dd>
                  </dl>
                );
              })}
              <Button className="w-full" variant="outline" onClick={() => setMoney({ cost: null, part: "supplier" })}>Pay the supplier</Button>
            </section>
          )}
          <section aria-label="Exchange rates" className="rounded-lg border bg-card p-4 text-sm">
            <h3 className="mb-2 text-base font-semibold">Exchange rates</h3>
            <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 tabular-nums">
              {(["USD", "CNY"] as const).map((c) => {
                const rate = c === "USD" ? shipment.usd_rate : shipment.cny_rate;
                return [<dt key={c}>1 {currencyName(c)}</dt>, <dd key={`${c}v`} className="text-right font-medium">{rate ? `Rwf ${formatRate(Number(rate))}` : <span className="font-normal text-muted-foreground">Not set</span>}</dd>];
              })}
            </dl>
            <button type="button" className="mt-2 font-medium underline underline-offset-4" onClick={() => setChanging(true)}>Change the rates</button>
          </section>
          <ShipmentFiles id={id} />
          {!paid.length && !orders.some((o) => o.purchase_order_items.some((i) => i.received_quantity > 0)) && (
            <Button variant="ghost" size="sm" className="text-destructive" onClick={remove}>Delete this shipment</Button>
          )}
        </div>
      </div>}

      {step && <StepDialog shipment={shipment} step={step} onClose={() => setStep(null)} />}
      {changing && <ShipmentForm shipment={shipment} shipments={data!} orders={purchasing.data.orders} onClose={() => setChanging(false)} />}
      {money && <CostDialog shipment={shipment} cost={money.cost} part={money.part} what={money.what} payees={payees} onClose={() => setMoney(null)} />}
      {opened && <OrderDialog key={opened.id} order={opened} startReceiving={order?.receive} data={purchasing.data} refresh={allRefresh} onClose={() => setOrder(null)} />}
    </div>
  );
}
