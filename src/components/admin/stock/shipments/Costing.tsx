import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { format } from "date-fns";
import { Plus, Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ProductThumb } from "@/components/ui/product-thumb";
import { toast } from "@/hooks/use-toast";
import {
  approveCosts, CARGO, changedSince, CLEARING, groupOf, landedCosts, ROUND_TO, saveCosting, shareTheRest, useCosting, useKeepSettings, useRefreshCosts, VAT, vatInPrice,
  type CargoPrice, type ClearingFee, type CostingData, type CostingSettings, type CostLine, type KnownState, type LineSettings, type ShareBy, type TaxGroup, type TaxRates, type Withholding,
} from "@/lib/landedCost";
import { formatRwfPrice } from "@/lib/money";
import { isOpen, type SupplierOrder } from "@/lib/purchasing";
import type { Shipment, ShipmentCost, ShipmentPart } from "@/lib/shipments";
import { goodsByCode, sortByGoods, TARIFF } from "@/lib/tariff";
import { stillToDo, useNewProducts } from "@/lib/supplierList";
import { visibleImages } from "@/lib/utils";
import { ChipButton } from "../ChipButton";
import { DecimalBox } from "../DecimalBox";
import { LoadState } from "../LoadState";
import { CostingPrint, printCosting } from "./CostingPrint";

const n = (x: number) => Math.round(x).toLocaleString("en-US");
const n2 = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 2 });
const cbm = (x: number) => `${Math.round(x * 1000) / 1000} CBM`;
const fullName = (l: Pick<CostLine, "name" | "option">) => [l.name, l.option].filter(Boolean).join(", ");
const SHARES: { key: ShareBy; label: string }[] = [{ key: "volume", label: "By volume" }, { key: "value", label: "By value" }];
const SELECT = "h-10 rounded-md border border-input bg-background px-2 text-sm";
const CARD = "rounded-lg border bg-card p-4";

interface Props { shipment: Shipment; orders: SupplierOrder[]; costs: ShipmentCost[]; onChangeShipment: () => void; /** Opens the form for a payment that is known already. */ onRecord: (part: ShipmentPart, what: string) => void }

/** What each product of a shipment cost to get here, and its new price. */
export function Costing(props: Props) {
  const query = useCosting(props.shipment.id, props.orders.flatMap((o) => o.purchase_order_items.flatMap((i) => i.product_id ?? [])));
  if (!query.data) return <LoadState loading={query.isLoading} problem={query.problem} retry={() => { void query.refetch(); }} />;
  return <CostingForm key={props.shipment.id} {...props} data={query.data} reload={query.refetch} />;
}

function CostingForm({ shipment, orders, costs, onChangeShipment, onRecord, data, reload }: Props & { data: CostingData; reload: () => Promise<unknown> }) {
  const refresh = useRefreshCosts();
  const keep = useKeepSettings(shipment.id);
  const pending = useNewProducts(shipment.id);
  const [settings, setSettings] = useState<CostingSettings>(data.settings);
  const [saved, setSaved] = useState<"yes" | "waiting" | "failed">("yes");
  const [detailed, setDetailed] = useState(false);
  const [approving, setApproving] = useState(false);

  // Saves by itself a moment after the last change, and when the page is left.
  const waiting = useRef<{ value: CostingSettings; timer: number } | null>(null);
  const flush = useCallback(async (): Promise<string | null> => {
    const next = waiting.current;
    if (!next) return null;
    window.clearTimeout(next.timer);
    waiting.current = null;
    // Coming back to this page shows what was typed, also while it is still being saved.
    keep(next.value);
    const error = await saveCosting(shipment.id, next.value);
    if (error) toast({ title: "Your changes were not saved", description: error, variant: "destructive" });
    // Something typed meanwhile is still waiting for its own turn.
    if (!waiting.current) setSaved(error ? "failed" : "yes");
    return error;
  }, [shipment.id, keep]);
  useEffect(() => {
    const leaving = (e: BeforeUnloadEvent) => { if (waiting.current) { void flush(); e.preventDefault(); } };
    window.addEventListener("beforeunload", leaving);
    return () => { window.removeEventListener("beforeunload", leaving); void flush(); };
  }, [flush]);
  const change = (part: Partial<CostingSettings>) => {
    const value = { ...settings, ...part };
    setSettings(value);
    setSaved("waiting");
    if (waiting.current) window.clearTimeout(waiting.current.timer);
    waiting.current = { value, timer: window.setTimeout(() => { void flush(); }, 700) };
  };
  const line = (key: string, part: Partial<LineSettings>) => change({ lines: { ...settings.lines, [key]: { ...settings.lines?.[key], ...part } } });

  const c = landedCosts({ shipment, orders, costs, settings, shop: data.shop, categories: data.categories, earlier: data.earlier, approved: data.approved });
  // The groups that follow from the categories are written down with the first change to one of them.
  const groups: TaxGroup[] = c.groups.map(({ tax: _, ...g }) => g);
  const group = (id: string, part: Partial<TaxGroup>) => change({ groups: groups.map((g) => (g.id === id ? { ...g, ...part } : g)), ...("duty" in part && { rates: c.taxes.rates }) });
  const rate = (key: keyof TaxRates) => (settings.rates && key in settings.rates ? settings.rates[key] ?? null : c.taxes.rates[key]);
  const setRate = (key: keyof TaxRates, value: number | null) => change({ rates: { ...c.taxes.rates, ...settings.rates, [key]: value } });
  const sorted = sortByGoods(c.lines, groups, settings.lines ?? {});
  // The price asked last is offered, not filled in: it changes with the season.
  const lastPrice = data.earlier.find((e) => e.cargo?.price)?.cargo?.price;
  const cargo = (part: Partial<CargoPrice>) => change({ cargo: { ...settings.cargo, ...part } });
  const lastFee = data.earlier.find((e) => e.clearing?.fee)?.clearing?.fee;
  const clearing = (part: Partial<ClearingFee>) => change({ clearing: { ...settings.clearing, ...part } });
  // The payment to customs is among the taxes.
  const fees = c.fees.filter((f) => f.share !== "taxes");
  const byVolume = c.fees.filter((f) => f.share === "volume");
  const transport = byVolume.reduce((s, f) => s + Number(f.cost.amount), 0);
  const addGroup = () => change({ groups: [...groups, { id: crypto.randomUUID(), name: `Group ${groups.length + 1}`, duty: null, margin: groups[0]?.margin ?? null }] });

  if (!c.lines.length) return <p className={`${CARD} text-sm text-muted-foreground`}>Add the supplier orders to this shipment first. Their products appear here.</p>;

  const open = orders.some(isOpen);
  const review = c.lines.filter((l) => l.review);
  const approved = data.approved.length > 0;
  const changed = approved && changedSince(c, data.approved);
  const percent = c.volume.by === "percent";
  const stop = c.problems[0] ?? (open ? "Receive the orders first" : review.length ? `Decide ${review.length === 1 ? "1 lower price" : `${review.length} lower prices`}` : null);
  const approvedOn = approved && format(new Date(data.approved[0].approved_at), "d MMM yyyy");

  // New products go in the shop with this approval. Without a photo only the POS gets them.
  const live = (pending.data ?? []).filter((p) => c.lines.some((l) => l.productId === p.id));
  const noPhoto = live.filter((p) => stillToDo(p).includes("photo"));
  const several = (x: number, one: string) => `${x} ${one}${x === 1 ? "" : "s"}`;

  const approve = async () => {
    const moving = c.lines.filter((l) => l.price !== l.priceNow).length;
    if (!window.confirm(`Give ${c.lines.length} ${c.lines.length === 1 ? "product its" : "products their"} new cost${moving ? `, and change ${moving} ${moving === 1 ? "price" : "prices"} in the shop` : ""}?${live.length ? ` ${several(live.length, "new product")} will be for sale.` : ""}`)) return;
    setApproving(true);
    // What was approved keeps its own rates when they change for a later shipment.
    change({ groups, rates: { ...c.taxes.rates, ...settings.rates }, withholding: c.taxes.withholding });
    let error = await flush();
    if (!error) error = await approveCosts(shipment.id, c.lines);
    if (error) toast({ title: "Nothing was changed", description: error, variant: "destructive" });
    else toast({ title: "Costs and prices are approved", description: "The products have them now. Past sales keep the cost they had." });
    await reload();
    setApproving(false);
    if (!error) await refresh();
  };

  return (
    <div className="space-y-4">
      {approved && (
        <p role="status" className={`rounded-lg px-4 py-3 text-sm ${changed ? "bg-amber-100 text-amber-950" : "bg-emerald-100 text-emerald-950"}`}>
          {changed ? `Something changed after you approved on ${approvedOn}. Approve again to correct the costs and prices.` : `Approved on ${approvedOn}. The products have these costs and prices.`}
        </p>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section aria-label="Tax groups" className={`${CARD} space-y-3`}>
          <div>
            <h3 className="font-semibold">Tax groups and margins</h3>
            <p className="text-sm text-muted-foreground">Choose what the goods are and the duty is filled in, from the East African tariff of July 2023. Rwanda can have another rate this year, so check it on <a className="font-medium text-foreground underline underline-offset-4" href="https://rwandatrade.rw/Tariffs?l=en" target="_blank" rel="noreferrer">rwandatrade.rw</a>. The other taxes are added below. Margin is your share of the price before VAT.</p>
          </div>
          {sorted && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm">
              <span className="min-w-0 flex-1 basis-52">Goods with another duty need their own group, for example duvets 25% and pillows 35%.</span>
              <Button size="sm" variant="outline" className="bg-background" onClick={() => change({ ...sorted, rates: c.taxes.rates })}>Sort my products</Button>
            </div>
          )}
          <ul className="divide-y [&>li]:py-4 [&>li:first-child]:pt-0">
            {c.groups.map((g) => {
              const used = c.lines.some((l) => l.group.id === g.id);
              return (
                <li key={g.id} className="grid grid-cols-[1fr_4.75rem_4.75rem_1.25rem] items-end gap-2 text-sm sm:grid-cols-[1fr_7rem_4.75rem_4.75rem_1.25rem]">
                  <label className="col-span-full min-w-0 sm:col-span-1"><span className="mb-1 block text-xs text-muted-foreground">Group</span><Input aria-label="Name of the group" className="h-11" maxLength={60} value={g.name} onChange={(e) => group(g.id, { name: e.target.value })} /></label>
                  <select className={`${SELECT} order-first col-span-full h-11 w-full min-w-0`} aria-label={`Kind of goods ${g.name}`} value={goodsByCode(g.hs)?.hs ?? ""}
                    onChange={(e) => { const goods = goodsByCode(e.target.value); group(g.id, goods ? { hs: goods.hs, duty: goods.duty } : { hs: "" }); }}>
                    <option value="">What are these goods?</option>
                    {TARIFF.map((t) => <optgroup key={t.title} label={t.title}>{t.goods.map((x) => <option key={x.id} value={x.hs}>{x.label}, {x.duty}%</option>)}</optgroup>)}
                  </select>
                  <label className="min-w-0"><span className="mb-1 block text-xs text-muted-foreground">HS code</span><Input aria-label={`HS code ${g.name}`} className="h-11 px-2" maxLength={20} placeholder="Optional" value={g.hs ?? ""} onChange={(e) => { const goods = goodsByCode(e.target.value); group(g.id, { hs: e.target.value, ...(goods && { duty: goods.duty }) }); }} /></label>
                  <label><span className="mb-1 block text-xs text-muted-foreground">Duty %</span><DecimalBox label={`Duty % ${g.name}`} className="w-full px-1" placeholder="?" value={g.duty} onChange={(duty) => group(g.id, { duty: duty !== null && duty > 300 ? 300 : duty })} /></label>
                  <label><span className="mb-1 block text-xs text-muted-foreground">Margin %</span><DecimalBox label={`Margin % ${g.name}`} className="w-full px-1" placeholder="?" value={g.margin} onChange={(margin) => group(g.id, { margin })} /></label>
                  {!used ? <button type="button" className="mb-3 text-muted-foreground hover:text-destructive" aria-label={`Remove ${g.name}`} onClick={() => change({ groups: groups.filter((x) => x.id !== g.id) })}><X className="h-4 w-4" /></button> : <span />}
                </li>
              );
            })}
          </ul>
          <Button size="sm" variant="outline" onClick={addGroup}><Plus className="mr-1.5 h-4 w-4" /> Add a group</Button>
        </section>

        <section aria-label="How expenses are shared" className={`${CARD} space-y-3`}>
          <div>
            <h3 className="font-semibold">Transport and fees</h3>
            <p className="text-sm text-muted-foreground">Type what you agreed with the cargo and the agent. The payment you record under Follow takes its place.</p>
          </div>
          <div role="group" aria-label="Cargo price" className="space-y-3 rounded-lg bg-muted px-3 py-3 text-sm">
            <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
              <label><span className="mb-1 block text-xs text-muted-foreground">Cargo price for 1 CBM, USD</span><DecimalBox label="Cargo price for 1 CBM" className="bg-background" placeholder="?" value={settings.cargo?.price ?? null} onChange={(price) => cargo({ price })} /></label>
              <label><span className="mb-1 block text-xs text-muted-foreground">RWF for 1 USD</span><DecimalBox label="RWF for 1 USD" className="bg-background" placeholder="?" value={settings.cargo?.rate ?? shipment.usd_rate} onChange={(v) => cargo({ rate: v })} /></label>
              {lastPrice && !settings.cargo?.price && <Button size="sm" variant="outline" className="mb-1 bg-background" onClick={() => cargo({ price: lastPrice })}>Last time {lastPrice}</Button>}
            </div>
            {!c.cargo ? <p className="text-muted-foreground">Type the price of the cargo company and the transport is worked out from the CBM, before you pay it.</p> : (
              <>
                <p className="tabular-nums">
                  {c.cargo.cbm ? `${c.cargo.cbm} CBM` : <button type="button" className="font-medium underline underline-offset-4" onClick={onChangeShipment}>Write the CBM of the shipment</button>}
                  {c.cargo.usd && ` at USD ${n2(settings.cargo!.price!)} is USD ${n2(c.cargo.usd)}`}{c.cargo.amount && <>, <b>{formatRwfPrice(c.cargo.amount)}</b></>}.
                </p>
                <Paid what="cargo payment" waiting="Not paid yet, so this amount counts." known="Use the price for 1 CBM" state={c.cargo} record="Record the payment" onRecord={() => onRecord("source", "Cargo freight")} onPaid={(paid) => cargo({ paid: { ...settings.cargo?.paid, ...paid } })} onCalculated={(calculated) => cargo({ calculated })} />
              </>
            )}
          </div>
          <div role="group" aria-label="Clearing agent's fee" className="space-y-3 rounded-lg bg-muted px-3 py-3 text-sm">
            <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
              <label><span className="mb-1 block text-xs text-muted-foreground">Clearing agent's fee for the shipment, RWF</span><DecimalBox label="Clearing agent's fee" className="w-36 bg-background" placeholder="?" value={settings.clearing?.fee ?? null} onChange={(fee) => clearing({ fee })} /></label>
              {lastFee && !settings.clearing?.fee && <Button size="sm" variant="outline" className="mb-1 bg-background" onClick={() => clearing({ fee: lastFee })}>Last time {n(lastFee)}</Button>}
            </div>
            {!c.clearing ? <p className="text-muted-foreground">Type the fee you agreed, without the customs taxes.</p>
              : <Paid what="payment to the agent" waiting="Not paid yet, so this amount counts." known="Use the agreed fee" state={c.clearing} record="Record the payment" onRecord={() => onRecord("landed", "Clearing agent")} onPaid={(paid) => clearing({ paid: { ...settings.clearing?.paid, ...paid } })} onCalculated={(calculated) => clearing({ calculated })} />}
          </div>
          {fees.length ? (
            <div>
              <h4 className="text-sm font-semibold">How each cost is shared between the products</h4>
              <p className="text-sm text-muted-foreground">By volume, bulky goods carry more. By value, expensive goods carry more.</p>
              <ul className="divide-y text-sm">
                {fees.map(({ cost, share }) => (
                  <li key={cost.id} className="flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1"><span className="block font-medium leading-snug">{cost.description}</span><span className="tabular-nums text-muted-foreground">{formatRwfPrice(cost.amount)}{cost.id === CARGO || cost.id === CLEARING ? "" : ", paid"}</span></span>
                    <select className={SELECT} aria-label={`Share ${cost.description}`} value={share} onChange={(e) => change({ fees: { ...settings.fees, [cost.id]: e.target.value as ShareBy } })}>
                      {SHARES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                    </select>
                  </li>
                ))}
              </ul>
            </div>
          ) : <p className="text-sm text-muted-foreground">No expenses yet. Add the clearing and transport under Follow.</p>}
          <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 border-t pt-3 text-sm tabular-nums [&>dd]:text-right">
            <dt>Goods, as paid</dt><dd>{n(c.totals.goods)}</dd>
            <dt>Transport and fees</dt><dd>{n(c.totals.fees)}</dd>
            <dt>Import duty</dt><dd>{n(c.totals.duty)}</dd>
            <dt>Levies and processing</dt><dd>{n(c.totals.levies)}</dd>
            <dt>Import VAT{settings.vatInCost === false && ", claimed back"}</dt><dd>{n(c.totals.vat)}</dd>
            {c.taxes.withholding === "cost" && <><dt>Withholding tax</dt><dd>{n(c.totals.withholding)}</dd></>}
            <dt className="font-semibold">Whole shipment</dt><dd className="font-semibold">{formatRwfPrice(c.totals.all)}</dd>
          </dl>
        </section>
      </div>

      <section aria-label="Import taxes" className={`${CARD} space-y-4`}>
        <div>
          <h3 className="font-semibold">Import taxes</h3>
          <p className="text-sm text-muted-foreground">Customs value {n(c.taxes.value)}: goods {n(c.totals.goods)} and cargo and expenses at source {n(c.taxes.source)}. Change a rate if your declaration has another one.</p>
        </div>
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3 text-sm">
          <label><span className="mb-1 block text-xs text-muted-foreground">Weight of the shipment, kg</span><DecimalBox label="Weight in kg" placeholder="?" value={settings.weight ?? null} onChange={(weight) => change({ weight })} /></label>
          <label><span className="mb-1 block text-xs text-muted-foreground">Handling fee, RWF for one kg</span><DecimalBox label="Handling fee" value={rate("handling")} onChange={(v) => setRate("handling", v)} /></label>
          <p className="basis-full text-xs text-muted-foreground">Customs adds the handling fee to the value before the VAT. It is not a tax of its own.</p>
        </div>
        <div role="table" aria-label="Taxes to pay at customs" className="text-sm tabular-nums">
          <div role="row" className="grid grid-cols-[minmax(0,1fr)_6rem_5.5rem] gap-3 pb-2 text-right text-xs text-muted-foreground sm:grid-cols-[minmax(0,1fr)_8rem_8rem_8rem]">
            {["Tax", "Counted on", "Rate", "RWF"].map((h) => <span role="columnheader" key={h} className={h === "Tax" ? "text-left" : h === "Counted on" ? "hidden sm:block" : ""}>{h}</span>)}
          </div>
          {c.taxes.lines.map((t) => (
            <div role="row" key={t.key} className="grid min-h-14 grid-cols-[minmax(0,1fr)_6rem_5.5rem] items-center gap-3 border-t py-1.5 text-right sm:grid-cols-[minmax(0,1fr)_8rem_8rem_8rem]">
              <span role="cell" className="text-left"><span className="block font-medium leading-snug">{t.label}</span><span className="block text-xs text-muted-foreground sm:hidden">{t.key === "processing" ? "One declaration" : `on ${n(t.base)}`}</span></span>
              <span role="cell" className="hidden sm:block">{t.key === "processing" ? "One declaration" : n(t.base)}</span>
              <span role="cell" className="flex items-center justify-end gap-1.5">
                {t.key in c.taxes.rates
                  ? <DecimalBox label={`Rate ${t.label}`} className="h-10 w-[4.5rem] px-1" value={rate(t.key as keyof TaxRates)} onChange={(v) => setRate(t.key as keyof TaxRates, v)} />
                  : <span className="font-semibold">{t.rate ?? "?"}</span>}
                <span className="w-7 text-left text-xs text-muted-foreground">{t.key === "processing" ? "RWF" : "%"}</span>
              </span>
              <span role="cell">{n(t.amount)}</span>
            </div>
          ))}
          <div role="row" className="flex justify-between gap-3 border-t pt-3 font-semibold"><span role="cell">To pay at customs</span><span role="cell">{formatRwfPrice(c.taxes.calculated)}</span></div>
        </div>
        <div role="group" aria-label="Customs payment" className="space-y-3 rounded-lg bg-muted px-3 py-3 text-sm">
          <Paid what="payment to customs" waiting="Not paid yet, so the calculated taxes count." known="Use the calculation" state={c.taxes} record="Record what I paid to RRA" onRecord={() => onRecord("landed", "Customs taxes")} onPaid={(paid) => change({ customs: { ...settings.customs, ...paid } })} onCalculated={(calculated) => change({ calculated })} />
          {c.taxes.usesPaid
            ? <p>Each product carries its part of what you paid.{c.taxes.withholding === "apart" && c.totals.withholding > 0 && <> About <b className="tabular-nums">{formatRwfPrice(Math.round(c.totals.withholding))}</b> of it is withholding tax, which stays out of the product cost.</>}</p>
            : !c.taxes.paid && <p className="text-muted-foreground">Type the total of the RRA invoice, with the withholding tax. It takes the place of the calculation.</p>}
        </div>
        <div className="grid gap-4 border-t pt-4 text-sm md:grid-cols-2">
          <label className="space-y-1.5"><span className="block font-medium">Withholding tax</span>
            <select className={`${SELECT} w-full`} aria-label="Withholding tax" value={c.taxes.withholding} onChange={(e) => change({ withholding: e.target.value as Withholding })}>
              <option value="apart">Paid, not in the product cost</option>
              <option value="cost">Paid, and part of the product cost</option>
              <option value="none">Not paid, I have a Quitus Fiscal</option>
            </select>
            <span className="block text-muted-foreground">You can deduct it from your income tax, so it normally stays out of the cost.</span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={settings.vatInCost !== false} onChange={(e) => change({ vatInCost: e.target.checked })} />
            <span>Import VAT is part of the cost <span className="block text-muted-foreground">Take the tick off if you claim it back from RRA.</span></span>
          </label>
        </div>
      </section>

      <section aria-label="Volume and group of each product" className={`${CARD} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold">Volume and group of each product</h3>
          <div className="flex flex-wrap gap-2">
            <ChipButton on={!percent} onClick={() => change({ by: "cbm" })}>I know the CBM of each</ChipButton>
            <ChipButton on={percent} onClick={() => change({ by: "percent" })}>Only the whole shipment</ChipButton>
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          {percent ? <>Give each product its part of the {shipment.cbm ? `${Number(shipment.cbm)} CBM` : "whole volume"}, in %. </> : "Write the CBM of one piece. "}
          {percent && !shipment.cbm && <button type="button" className="font-medium text-foreground underline underline-offset-4" onClick={onChangeShipment}>Write the CBM of the shipment</button>}
        </p>
        <ul className="divide-y">
          {c.lines.map((l) => (
            <li key={l.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 text-sm">
              <span className="min-w-0 flex-1 basis-52"><span className="block font-medium leading-snug">{fullName(l)}</span><span className="text-muted-foreground">{n(l.quantity)} pieces{l.cbm ? `, ${cbm(l.cbm)}` : ""}</span></span>
              {transport > 0 && <span className="basis-full tabular-nums sm:basis-32 sm:text-right"><span className="text-muted-foreground sm:block sm:text-xs">Transport </span><b className="font-semibold">{l.transport === null ? "?" : formatRwfPrice(Math.round(l.transport))}</b></span>}
              <span className="flex items-center gap-1.5">
                {percent
                  ? <DecimalBox key="percent" label={`Volume % ${fullName(l)}`} className="w-20" placeholder="?" value={settings.lines?.[l.key]?.percent ?? null} onChange={(v) => line(l.key, { percent: v })} />
                  : <DecimalBox key="cbm" label={`CBM ${fullName(l)}`} className="w-24" placeholder="?" value={settings.lines?.[l.key]?.cbm ?? null} onChange={(v) => line(l.key, { cbm: v })} />}
                <span className="text-muted-foreground">{percent ? "%" : "CBM"}</span>
              </span>
              <select className={`${SELECT} min-w-0 flex-1 basis-32 sm:flex-none`} aria-label={`Group ${fullName(l)}`} value={groupOf({ ...settings, groups }, l.key, data.shop)}
                onChange={(e) => change({ groups, lines: { ...settings.lines, [l.key]: { ...settings.lines?.[l.key], group: e.target.value } } })}>
                {c.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="tabular-nums">Together {Math.round(c.volume.sum * 1000) / 1000}{percent ? "%" : ` CBM${shipment.cbm ? ` of ${Number(shipment.cbm)}` : ""}`}</span>
          {percent && c.volume.sum < 99.95 && c.lines.some((l) => settings.lines?.[l.key]?.percent == null) && (
            <Button size="sm" variant="outline" onClick={() => change({ lines: shareTheRest(c.lines, settings.lines ?? {}) })}>Share the rest by pieces</Button>
          )}
        </div>
        <div className="space-y-2 rounded-lg bg-muted px-3 py-3 text-sm">
          <h4 className="font-semibold">Transport of each supplier</h4>
          <table className="w-full tabular-nums [&_td]:py-1.5 [&_td]:align-top [&_th]:pb-1 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted-foreground [&_:is(td,th)]:pl-3 [&_:is(td,th)]:text-right [&_:is(td,th):first-child]:pl-0 [&_:is(td,th):first-child]:text-left">
            <thead><tr>{["Supplier", "Pieces", "CBM", "Transport, RWF"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>
              {c.suppliers.map((x) => (
                <tr key={x.name} className="border-t"><td className="font-medium">{x.name}</td><td>{n(x.pieces)}</td><td>{x.cbm === null ? "?" : Math.round(x.cbm * 1000) / 1000}</td><td>{!transport || x.transport === null ? "?" : n(x.transport)}</td></tr>
              ))}
              {c.suppliers.length > 1 && (
                <tr className="border-t font-semibold"><td>Together</td><td>{n(c.suppliers.reduce((s, x) => s + x.pieces, 0))}</td><td>{c.suppliers.some((x) => x.cbm === null) ? "?" : Math.round(c.suppliers.reduce((s, x) => s + x.cbm!, 0) * 1000) / 1000}</td><td>{transport ? n(transport) : "?"}</td></tr>
              )}
            </tbody>
          </table>
          <p className="text-muted-foreground">{transport ? `All expenses shared by volume: ${byVolume.map((f) => f.cost.description).join("; ")}.` : "Type the cargo price for 1 CBM above, and the transport appears here."}</p>
        </div>
      </section>

      <section aria-label="Cost and price of each product" className={`${CARD} space-y-3`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold">Cost and price of each product</h3>
            <p className="text-sm text-muted-foreground">RWF for one piece. Change a margin above, or type your own price.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ChipButton on={!detailed} onClick={() => setDetailed(false)}>Short</ChipButton>
            <ChipButton on={detailed} onClick={() => setDetailed(true)}>Every tax and fee</ChipButton>
            <Button variant="outline" size="sm" onClick={() => printCosting(shipment.shipment_number)}><Printer className="mr-1.5 h-4 w-4" /> Print</Button>
          </div>
        </div>
        {c.problems.length > 0 && <div className="rounded-lg bg-amber-100 px-3 py-2.5 text-sm text-amber-950"><p className="font-medium">These numbers are an estimate until you:</p><ul className="list-disc pl-5">{c.problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}
        <div role="table" aria-label="Costs and prices" className="text-sm tabular-nums">
          <div role="row" className="hidden grid-cols-[minmax(0,1fr)_repeat(6,4.6rem)_8.5rem_4.6rem] gap-2 pb-2 text-right text-xs text-muted-foreground xl:grid">
            {["Product", "Bought at", "Fees", "Duty, levies", "Import VAT", "Landed cost", "Price now", "New price", "You keep"].map((h) => <span role="columnheader" key={h} className="first:text-left">{h}</span>)}
          </div>
          {c.lines.map((l) => (
            <div role="row" key={l.key} className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t py-3 xl:grid-cols-[minmax(0,1fr)_repeat(6,4.6rem)_8.5rem_4.6rem] xl:items-center xl:gap-2 xl:text-right">
              <span role="cell" className="col-span-2 flex items-center gap-3 text-left xl:col-span-1">
                <ProductThumb src={visibleImages(l)[0]} alt={l.name} />
                <span className="min-w-0"><span className="block font-medium leading-snug">{l.name}</span><span className="block text-xs text-muted-foreground">{[l.option, `${n(l.quantity)} pieces`].filter(Boolean).join(", ")}</span></span>
              </span>
              <Cell label="Bought at">{n(l.each.goods)}</Cell>
              <Cell label="Fees">{n(l.each.fees)}</Cell>
              <Cell label="Duty and levies">{n(l.each.duty)}</Cell>
              <Cell label="Import VAT">{n(l.each.vat)}</Cell>
              <Cell label="Landed cost"><b>{n(l.landed)}</b></Cell>
              <Cell label="Price now">{l.priceNow ? n(l.priceNow) : "None"}</Cell>
              <span role="cell" className="col-span-2 flex items-center justify-between gap-2 xl:col-span-1 xl:justify-end">
                <span className="text-muted-foreground xl:sr-only">New price</span>
                <DecimalBox label={`New price ${fullName(l)}`} className={`w-32 ${l.review ? "border-amber-600" : ""}`} value={l.price} onChange={(price) => line(l.key, { price: price ? Math.round(price) : null })} />
              </span>
              <Cell label="You keep"><span className={l.keep < 0 ? "font-semibold text-destructive" : ""}>{n(l.keep)}</span></Cell>
              {(l.review || l.price !== l.suggested || (l.oldPieces > 0 && l.oldCost > 0)) && (
                <div className="col-span-2 flex flex-wrap items-center justify-end gap-2 xl:col-span-9">
                  {l.oldPieces > 0 && l.oldCost > 0 && <span className="mr-auto text-xs text-muted-foreground">New average cost {n(l.average)}, with the {n(l.oldPieces)} you had at {n(l.oldCost)}</span>}
                  {l.review ? (
                    <>
                      <span className="rounded-md bg-amber-100 px-2 py-1 text-xs font-medium text-amber-950">Lower than now, review</span>
                      <Button size="sm" variant="outline" onClick={() => line(l.key, { price: l.priceNow })}>Keep {n(l.priceNow)}</Button>
                      <Button size="sm" variant="outline" onClick={() => line(l.key, { price: l.suggested })}>Use {n(l.suggested)}</Button>
                    </>
                  ) : l.price !== l.suggested && <button type="button" className="text-xs font-medium underline underline-offset-4" onClick={() => line(l.key, { price: null })}>Back to the suggested {n(l.suggested)}</button>}
                </div>
              )}
              {detailed && <Details line={l} paid={c.taxes.usesPaid} />}
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Suggested prices include {VAT}% VAT and go up to the next {ROUND_TO}. "You keep" is what is left after VAT and the landed cost.</p>
        {live.length > 0 && (
          <div className="rounded-lg bg-muted px-3 py-2.5 text-sm">
            <p><b>{several(live.length, "new product")}</b> will be for sale when you approve: {live.map((p) => p.name).join(", ")}.</p>
            {noPhoto.length > 0 && <p className="mt-1 text-amber-900">Without a photo, {noPhoto.map((p) => p.name).join(", ")} will be in the POS but not on the website. Add the photo under Follow first.</p>}
          </div>
        )}
        {c.notes.map((x) => <p key={x} className="rounded-lg bg-muted px-3 py-2.5 text-sm">{x}</p>)}
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span aria-live="polite" className="text-sm text-muted-foreground">{saved === "yes" ? "" : saved === "waiting" ? "Saving..." : <button type="button" className="text-destructive underline" onClick={() => change({})}>Not saved, try again</button>}</span>
          <Button className="h-11 w-full sm:w-auto" disabled={approving || !!stop || (approved && !changed)} onClick={approve}>
            {approving ? "Approving..." : approved && !changed ? "Approved" : stop ?? (approved ? "Approve again" : "Approve costs and prices")}
          </Button>
        </div>
      </section>
      <CostingPrint shipment={shipment} costing={c} detailed={detailed} />
    </div>
  );
}

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return <span role="cell" className="flex justify-between gap-2 xl:block"><span className="text-muted-foreground xl:sr-only">{label}</span><span>{children}</span></span>;
}

/** Every tax and fee of one product, and what is left of its price. */
function Details({ line: l, paid }: { line: CostLine; paid: boolean }) {
  const vat = vatInPrice(l.price);
  const before = l.price - vat;
  const row = (key: string, label: string, amount: number, style = "") => (
    <tr key={key} className={style}><td>{label}</td><td>{n(amount)}</td><td>{n(amount * l.quantity)}</td></tr>
  );
  const named = (x: CostLine["parts"][number]) => row(x.key, x.rate === null || (paid && x.kind !== "fees") ? x.label : `${x.label} ${x.rate}%`, x.amount);
  const apart = l.parts.filter((x) => x.kind === "apart");
  const TABLE = "w-full tabular-nums [&_td]:py-1 [&_td]:align-top [&_th]:pb-1 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted-foreground [&_:is(td,th)]:pl-3 [&_:is(td,th)]:text-right [&_:is(td,th):first-child]:pl-0 [&_:is(td,th):first-child]:text-left";
  const head = (title: string) => <thead><tr>{[title, "One piece", `All ${n(l.quantity)}`].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>;
  const SUM = "border-t font-semibold";
  return (
    <div role="cell" aria-label={`Details ${fullName(l)}`} className="col-span-2 grid items-start gap-x-8 gap-y-4 rounded-lg bg-muted px-3 py-3 text-left md:grid-cols-2 xl:col-span-9">
      <table className={TABLE}>
        {head("What it costs")}
        <tbody>
          {row("goods", "Bought at", l.each.goods)}
          {l.parts.filter((x) => x.kind !== "apart").map(named)}
          {row("landed", "Landed cost", l.landed, SUM)}
        </tbody>
      </table>
      <div className="space-y-4">
        <table className={TABLE}>
          {head("What is left of the price")}
          <tbody>
            {row("price", "New price", l.price)}
            {row("vat", `VAT ${VAT}% in the price`, -vat)}
            {row("before", "Price before VAT", before, SUM)}
            {row("cost", "Landed cost", -l.landed)}
            {row("keep", `You keep${before > 0 ? `, ${Math.round((l.keep / before) * 1000) / 10}%` : ""}`, l.keep, SUM)}
          </tbody>
        </table>
        {apart.length > 0 && <table className={TABLE}>{head("Also paid, not in the cost")}<tbody>{apart.map(named)}</tbody></table>}
      </div>
    </div>
  );
}

/** Whether an agreed or calculated amount is paid already. The payment is found by its name, and a person can correct that. */
function Paid({ what, waiting, known, state, record, onRecord, onPaid, onCalculated }: {
  what: string; waiting: string; known: string; state: KnownState; record: string; onRecord: () => void; onPaid: (part: Record<string, boolean>) => void; onCalculated: (on: boolean) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const paid = state.payments.filter((p) => p.on);
  return (
    <>
      <p>
        {paid.length ? <>Paid: {paid.map((p) => p.cost.description).join(", ")}, <b className="tabular-nums">{formatRwfPrice(state.paid)}</b>. </> : `${waiting} `}
        {state.payments.length > 0 && !choosing && <button type="button" className="font-medium underline underline-offset-4" onClick={() => setChoosing(true)}>{paid.length ? "Not right?" : "Already recorded?"}</button>}
      </p>
      {!paid.length && !choosing && <Button size="sm" variant="outline" className="bg-background" onClick={() => { onCalculated(false); onRecord(); }}>{record}</Button>}
      {choosing && (
        <fieldset className="rounded-lg border bg-background px-3 py-2">
          <legend className="sr-only">Choose the {what}</legend>
          <p className="font-medium">Tick only the {what}. Leave other expenses empty.</p>
          {state.payments.map(({ cost, on }) => (
            <label key={cost.id} className="flex min-h-10 items-center gap-2">
              <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={on} onChange={(e) => onPaid({ [cost.id]: e.target.checked })} />
              <span className="min-w-0 flex-1">{cost.description}</span><span className="tabular-nums text-muted-foreground">{n(Number(cost.amount))}</span>
            </label>
          ))}
          <Button size="sm" variant="outline" className="my-1" onClick={() => setChoosing(false)}>Done</Button>
        </fieldset>
      )}
      {state.paid > 0 && (
        <div className="flex flex-wrap gap-2">
          <ChipButton on={state.usesPaid} onClick={() => onCalculated(false)}>Use the {n(state.paid)} paid</ChipButton>
          <ChipButton on={!state.usesPaid} onClick={() => onCalculated(true)}>{known}</ChipButton>
        </div>
      )}
    </>
  );
}
