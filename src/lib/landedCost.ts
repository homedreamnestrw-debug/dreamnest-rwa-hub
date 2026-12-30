import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { adminProducts, adminVariants } from "@/lib/adminProducts";
import { supplierOf, type SupplierOrder } from "@/lib/purchasing";
import { CURRENCIES, currencyName, rateOf, supplierBalance, type Shipment, type ShipmentCost } from "@/lib/shipments";

/**
 * What one piece of a shipment costs when it is in the shop, and the price that follows.
 *
 * - Goods count at what was really paid for them: the RWF sent to the supplier or a contact, fees included,
 *   and the shipment's rate for the part that is not paid yet.
 * - Transport is shared by volume, clearing fees by the value of the goods. Each expense can be changed.
 * - The cargo price for one CBM gives the freight until the real payment is recorded. Only one of the two counts.
 * - Customs value (CIF) = goods + expenses at source. Each tax is worked out like the calculator of rwandatrade.rw: import duty
 *   by group, the levies as a % of the value, and VAT on the value with the duty and a handling fee by weight.
 * - The 5% withholding tax can be deducted from income tax, so it is shown but stays out of the cost unless the person says otherwise.
 * - Taxes that were paid replace the calculated ones; each product keeps its part.
 * - The margin is a share of the price before VAT. VAT comes on top, and the price goes up to the next 500.
 */
export const VAT = 18;
export const ROUND_TO = 500;
export const START_MARGIN = 40;

export type ShareBy = "volume" | "value" | "taxes";
/** duty is only the import duty, by the HS code of the goods. The levies are the same for all goods. */
export interface TaxGroup { id: string; name: string; duty: number | null; margin: number | null; hs?: string }
/** In %, except handling (RWF for one kg, only counted in the VAT) and processing (RWF for one declaration). */
export interface TaxRates { infrastructure: number; africanUnion: number; inspection: number; plastic: number; withholding: number; handling: number; processing: number }
// Rates of RRA and rwandatrade.rw in December 2026. The plastic levy (0.2%) is only for goods packed in plastic that customs lists.
export const START_RATES: TaxRates = { infrastructure: 1.5, africanUnion: 0.2, inspection: 0.2, plastic: 0, withholding: 5, handling: 10, processing: 3000 };
/** Without a tax clearance certificate (Quitus Fiscal) it is paid. "apart" keeps it out of the cost. */
export type Withholding = "apart" | "cost" | "none";
/** One line of the customs bill. */
export interface TaxLine { key: string; label: string; base: number; rate: number | null; amount: number }
/** A cost that is known before it is paid. */
export interface KnownCost {
  /** Expenses that are its payment, by id, where the name does not say it right. */
  paid?: Record<string, boolean>;
  /** Use the known amount although a payment is recorded, for example while only a part is paid. */
  calculated?: boolean;
}
/** What the cargo company asks in USD for one CBM. */
export interface CargoPrice extends KnownCost {
  price?: number | null;
  /** RWF for 1 USD. Empty follows the shipment. */
  rate?: number | null;
}
/** What the clearing agent asks for the shipment, in RWF. */
export interface ClearingFee extends KnownCost { fee?: number | null }
export interface LineSettings { group?: string; cbm?: number | null; percent?: number | null; /** Typed or chosen. Empty follows the suggestion. */ price?: number | null }
/** Saved with the shipment while it is filled in. */
export interface CostingSettings {
  /** The CBM of one piece is known, or only that of the whole shipment and each product gets a % of it. */
  by?: "cbm" | "percent";
  /** Import VAT is part of the cost, because it is not claimed back. */
  vatInCost?: boolean;
  rates?: Partial<Record<keyof TaxRates, number | null>>;
  withholding?: Withholding;
  /** Of the whole shipment, in kg. */
  weight?: number | null;
  cargo?: CargoPrice;
  clearing?: ClearingFee;
  /** Use the calculated taxes although a payment is recorded, for example while only a part is paid. */
  calculated?: boolean;
  groups?: TaxGroup[];
  lines?: Record<string, LineSettings>;
  /** Expenses that are the payment to customs, by id, where the name does not say it right. */
  customs?: Record<string, boolean>;
  /** How an expense is shared, by its id. */
  fees?: Record<string, ShareBy>;
}

/** What the shop knows about a product or option today. */
export interface ShopItem { price: number; cost: number; stock: number; categoryId: string | null }
export interface CostItem {
  /** Option id, or product id. */
  key: string; productId: string; optionId: string | null; name: string; option: string | null; images: string[] | null; hidden_images: string[] | null;
  quantity: number; received: number;
  /** All pieces, in RWF, at what was really paid. */
  goods: number;
}
export interface Approved {
  item_id: string; quantity: number; landed_cost: number; old_pieces: number; old_cost: number; new_cost: number; old_price: number; new_price: number; approved_at: string;
}

/** RWF for one unit of a currency, over what is ordered: paid at its own rate, the rest at the shipment's. */
export function paidRate(ordered: number, paid: number, paidRwf: number, rate: number): number {
  if (!(paid > 0) || !(ordered > 0)) return rate;
  return paid >= ordered ? paidRwf / paid : (paidRwf + (ordered - paid) * rate) / ordered;
}

/** What did not come is not in the cost once the order is closed. */
const piecesIn = (o: SupplierOrder, i: SupplierOrder["purchase_order_items"][number]) => (o.status === "received" ? i.received_quantity : i.quantity);

/** Every product of the shipment once, with all its orders together. */
export function costItems(shipment: Pick<Shipment, "usd_rate" | "cny_rate">, allOrders: SupplierOrder[], costs: ShipmentCost[]): CostItem[] {
  const orders = allOrders.filter((o) => o.status !== "cancelled");
  const balance = supplierBalance(orders, costs);
  const rates = Object.fromEntries(CURRENCIES.map((currency) => {
    const b = balance.find((x) => x.currency === currency);
    const rwf = costs.filter((c) => c.shipment_part === "supplier" && c.currency === currency).reduce((s, c) => s + Number(c.amount), 0);
    const agreed = currency === "RWF" ? 1 : Number(rateOf(shipment, currency) ?? orders.find((o) => o.currency === currency)?.exchange_rate ?? 0);
    return [currency, currency === "RWF" ? 1 : paidRate(b?.ordered ?? 0, b?.paid ?? 0, rwf, agreed)];
  }));
  const out = new Map<string, CostItem>();
  orders.forEach((o) => o.purchase_order_items.forEach((i) => {
    const key = i.variant_id ?? i.product_id;
    const quantity = piecesIn(o, i);
    if (!key || !i.product_id || !quantity) return;
    const currency = o.currency ?? "RWF";
    const each = currency === "RWF" ? i.unit_cost : Number(i.unit_price ?? 0) * rates[currency];
    const line = out.get(key) ?? {
      key, productId: i.product_id, optionId: i.variant_id, name: i.products?.name ?? "Deleted product", option: i.product_variants?.variant_name ?? null,
      images: i.products?.images ?? null, hidden_images: i.products?.hidden_images ?? null, quantity: 0, received: 0, goods: 0,
    };
    line.quantity += quantity;
    line.received += i.received_quantity;
    line.goods += quantity * each * (o.tax > 0 ? 1 + VAT / 100 : 1);
    out.set(key, line);
  }));
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name) || (a.option ?? "").localeCompare(b.option ?? ""));
}

const TAXES = /\b(tax|taxes|duty|duties|vat|tva|douane|rra)\b/i;
const FEE = /clear|custom|agent|insur|bank|declar/i;
/** A start for how an expense is shared, from its name. */
export function guessShare(c: Pick<ShipmentCost, "shipment_part" | "description">): ShareBy {
  const name = c.description ?? "";
  if (c.shipment_part === "landed" && TAXES.test(name)) return "taxes";
  return FEE.test(name) ? "value" : "volume";
}
/** Taxes are only paid after landing, and a fee agreed with the agent is no payment to customs. */
const isCustomsPayment = (s: CostingSettings, c: Pick<ShipmentCost, "id" | "shipment_part" | "description">) =>
  c.shipment_part === "landed" && c.id !== CLEARING && (s.customs?.[c.id] ?? guessShare(c) === "taxes");
export const shareOf = (s: CostingSettings, c: Pick<ShipmentCost, "id" | "shipment_part" | "description">): ShareBy => {
  if (isCustomsPayment(s, c)) return "taxes";
  const share = s.fees?.[c.id] ?? guessShare(c);
  // "taxes" was once a choice beside volume and value. It is only said among the taxes now.
  return share === "taxes" ? (FEE.test(c.description ?? "") || TAXES.test(c.description ?? "") ? "value" : "volume") : share;
};

/** The ids of the costs that are known but not paid yet, among the expenses. */
export const CARGO = "cargo";
export const CLEARING = "clearing";
export const isCargoPayment = (s: CostingSettings, c: Pick<ShipmentCost, "id" | "description">) =>
  s.cargo?.paid?.[c.id] ?? (/freight|cargo|shipping/i.test(c.description ?? "") && !/to (the )?cargo|agent/i.test(c.description ?? ""));

export const isClearingPayment = (s: CostingSettings, c: Pick<ShipmentCost, "id" | "description">) =>
  s.clearing?.paid?.[c.id] ?? /clear|agent|declar/i.test(c.description ?? "");

/** The groups in use: those saved, and one for each category that has none yet, with the % used last under that name. */
export function groupsFor(s: CostingSettings, items: Pick<CostItem, "key">[], shop: Record<string, ShopItem>, categories: Record<string, string>, earlier: CostingSettings[] = []): TaxGroup[] {
  const groups = [...(s.groups ?? [])];
  items.forEach((i) => {
    const id = groupOf(s, i.key, shop);
    if (groups.some((g) => g.id === id)) return;
    const name = categories[id] ?? "Other goods";
    const last = earlier.flatMap((e) => e.groups ?? []).find((g) => g.name.trim().toLowerCase() === name.trim().toLowerCase());
    groups.push({ id, name, duty: last?.duty ?? null, margin: last?.margin ?? START_MARGIN });
  });
  return groups;
}
/** The rates of this shipment. What was used last is the start of the next one. */
export function ratesFor(s: CostingSettings, earlier: CostingSettings[] = []): TaxRates {
  const set = { ...START_RATES, ...earlier.find((e) => e.rates)?.rates, ...s.rates };
  return Object.fromEntries(Object.entries(set).map(([k, v]) => [k, v ?? 0])) as unknown as TaxRates;
}
export function groupOf(s: CostingSettings, key: string, shop: Record<string, ShopItem>): string {
  const chosen = s.lines?.[key]?.group;
  // A group that was removed gives its products back to their category.
  return chosen && s.groups?.some((g) => g.id === chosen) ? chosen : shop[key]?.categoryId ?? "other";
}

/** Gives the empty lines what is left of 100%, by their number of pieces. */
export function shareTheRest(items: Pick<CostItem, "key" | "quantity">[], lines: Record<string, LineSettings>): Record<string, LineSettings> {
  const empty = items.filter((i) => lines[i.key]?.percent == null);
  const left = 100 - items.reduce((s, i) => s + (lines[i.key]?.percent ?? 0), 0);
  if (!empty.length || left <= 0) return lines;
  const pieces = empty.reduce((s, i) => s + i.quantity, 0);
  let given = 0;
  const out = { ...lines };
  empty.forEach((i, n) => {
    const percent = n === empty.length - 1 ? left - given : Math.round((left * i.quantity / pieces) * 10) / 10;
    given += percent;
    out[i.key] = { ...out[i.key], percent: Math.round(percent * 100) / 100 };
  });
  return out;
}

export const priceFor = (cost: number, margin: number) => Math.ceil(Math.round((cost / (1 - margin / 100)) * (1 + VAT / 100)) / ROUND_TO) * ROUND_TO;
/** VAT that is inside a selling price. */
export const vatInPrice = (price: number) => price - Math.round(price / (1 + VAT / 100));
/** Whole numbers that add up to the total, as near to the parts as possible. */
export function wholeParts(total: number, parts: number[]): number[] {
  const out = parts.map(Math.floor);
  const byRest = parts.map((x, i) => ({ i, rest: x - Math.floor(x) })).sort((a, b) => b.rest - a.rest);
  const left = total - out.reduce((s, x) => s + x, 0);
  for (let k = 0; k < Math.abs(left) && byRest.length; k++) out[(left > 0 ? byRest : [...byRest].reverse())[k % byRest.length].i] += Math.sign(left);
  return out;
}
/** Old and new stock together. A piece without a known cost does not pull the average down. */
export const averageCost = (oldPieces: number, oldCost: number, pieces: number, cost: number) =>
  Math.round(oldPieces > 0 && oldCost > 0 ? (oldPieces * oldCost + pieces * cost) / (oldPieces + pieces) : cost);

/** One expense or tax in the cost of one piece, in whole RWF. The parts of a kind add up to its amount in `each`. */
export interface CostPart { key: string; kind: "fees" | "duty" | "vat" | "apart"; label: string; rate: number | null; amount: number }
export interface CostLine extends CostItem {
  group: TaxGroup; percentOfVolume: number | null;
  /** CBM of all pieces, null while it is not known. */
  cbm: number | null;
  /** All pieces, in RWF: their part of the expenses that are shared by volume. Null while the volumes are not complete. */
  transport: number | null;
  /** For one piece, in whole RWF. Duty holds the levies too. */
  each: { goods: number; fees: number; duty: number; vat: number };
  /** Every expense and tax. "apart" is paid but not in the cost. */
  parts: CostPart[];
  landed: number; oldPieces: number; oldCost: number; average: number;
  priceNow: number; suggested: number;
  price: number;
  /** The price would go down and nobody has decided it. */
  review: boolean;
  /** Left of the price after VAT and the landed cost. */
  keep: number;
}
/** payments are the expenses that can be its payment. */
export interface KnownState { paid: number; usesPaid: boolean; payments: { cost: ShipmentCost; on: boolean }[] }
export interface Costing {
  lines: CostLine[]; groups: (TaxGroup & { tax: number })[];
  fees: { cost: ShipmentCost; share: ShareBy }[];
  /** The volume and transport of each supplier's goods. */
  suppliers: { name: string; pieces: number; cbm: number | null; transport: number | null }[];
  /** withholding is what is paid, also when it is not in the cost (all). */
  totals: { goods: number; fees: number; duty: number; levies: number; vat: number; withholding: number; all: number };
  /** Null without a price for one CBM. The amount is null while the CBM or the rate is not known. */
  cargo: { cbm: number | null; rate: number | null; usd: number | null; amount: number | null } & KnownState | null;
  /** Null without a known fee. */
  clearing: KnownState | null;
  taxes: KnownState & { calculated: number; lines: TaxLine[]; /** Goods and expenses at source. */ value: number; source: number; rates: TaxRates; withholding: Withholding };
  /** CBM of all pieces when they were typed one by one, or the sum of the %. */
  volume: { by: "cbm" | "percent"; sum: number; complete: boolean; needed: boolean };
  notes: string[];
  /** What has to be filled in before the numbers are final. */
  problems: string[];
}

export function landedCosts(input: {
  shipment: Pick<Shipment, "usd_rate" | "cny_rate" | "cbm">; orders: SupplierOrder[]; costs: ShipmentCost[]; settings: CostingSettings;
  shop: Record<string, ShopItem>; categories: Record<string, string>; earlier?: CostingSettings[]; approved?: Approved[];
}): Costing {
  const { settings: s, costs, shop } = input;
  const items = costItems(input.shipment, input.orders, costs);
  const groups = groupsFor(s, items, shop, input.categories, input.earlier);
  let fees = costs.filter((c) => c.shipment_part !== "supplier").map((cost) => ({ cost, share: shareOf(s, cost) }));
  const problems: string[] = [];
  const notes: string[] = [];
  const sum = <T,>(rows: T[], value: (r: T) => number) => rows.reduce((t, r) => t + value(r), 0);

  // Volume
  const by = s.by ?? "cbm";
  const typed = items.map((i) => { const l = s.lines?.[i.key]; return by === "percent" ? l?.percent ?? null : l?.cbm ? l.cbm * i.quantity : null; });
  const volume = sum(typed, (v) => v ?? 0);

  // What is known before it is paid: its payment takes its place.
  const known = (k: Pick<KnownCost, "calculated">, rows: typeof fees, isPayment: (s: CostingSettings, c: ShipmentCost) => boolean): KnownState => {
    const payments = rows.map(({ cost }) => ({ cost, on: isPayment(s, cost) }));
    const paid = sum(payments.filter((p) => p.on), (p) => Number(p.cost.amount));
    return { payments, paid, usesPaid: paid > 0 && !k.calculated };
  };
  const idsOf = (k: KnownState) => new Set(k.payments.filter((p) => p.on).map((p) => p.cost.id));
  const recorded = fees;
  let cargoIds = new Set<string>();
  let cargo: Costing["cargo"] = null;
  if (s.cargo?.price) {
    const each = typed.every((v) => v !== null) && by === "cbm" ? volume : 0;
    const cbm = Number(input.shipment.cbm) || Math.round(each * 1000) / 1000 || null;
    const rate = s.cargo.rate ?? (Number(input.shipment.usd_rate) || null);
    const usd = cbm && Math.round(cbm * s.cargo.price * 100) / 100;
    const amount = usd && rate ? Math.round(usd * rate) : null;
    cargo = { cbm, rate, usd, amount, ...known(s.cargo, fees.filter((f) => f.share !== "taxes"), isCargoPayment) };
    cargoIds = idsOf(cargo);
    const mine = cargoIds, { paid } = cargo;
    if (cargo.usesPaid) {
      // Freight belongs to the customs value, also when it is paid after landing.
      fees = fees.map((f) => (mine.has(f.cost.id) ? { ...f, cost: { ...f.cost, shipment_part: "source" } } : f));
    } else {
      if (!cbm) problems.push("Write the CBM of the shipment, for the cargo price");
      if (!rate) problems.push("Write the rate of the dollar, for the cargo price");
      const cost = { id: CARGO, shipment_part: "source", amount: amount ?? 0, currency: "USD", foreign_amount: usd,
        description: `Cargo, ${cbm ?? "?"} CBM at USD ${s.cargo.price.toLocaleString("en-US")}` } as ShipmentCost;
      fees = [{ cost, share: shareOf(s, cost) }, ...fees.filter((f) => !mine.has(f.cost.id))];
      if (amount) notes.push(paid > 0 ? "The cargo is counted by its price for one CBM, not by what was paid." : "The cargo is still an estimate. When you pay it, record the payment under Follow and it takes the place of the estimate.");
    }
  }
  let clearing: Costing["clearing"] = null;
  if (s.clearing?.fee) {
    // An expense that pays the cargo cannot pay the agent too.
    clearing = known(s.clearing, recorded.filter((f) => f.share !== "taxes" && f.cost.shipment_part === "landed" && !cargoIds.has(f.cost.id)), isClearingPayment);
    if (!clearing.usesPaid) {
      const mine = idsOf(clearing);
      const cost = { id: CLEARING, shipment_part: "landed", amount: Math.round(s.clearing.fee), currency: "RWF", foreign_amount: null, description: "Clearing agent, agreed fee" } as ShipmentCost;
      fees = [...fees.filter((f) => !mine.has(f.cost.id)), { cost, share: shareOf(s, cost) }];
      notes.push(clearing.paid > 0 ? "The clearing agent is counted by the agreed fee, not by what was paid." : "The clearing agent is not paid yet. When you pay, record it under Follow and it takes the place of the agreed fee.");
    }
  }
  const needed = fees.some((f) => f.share === "volume") && items.length > 1;
  const complete = by === "percent" ? Math.abs(volume - 100) < 0.05 && typed.every((v) => v !== null) : typed.every((v) => v !== null);
  if (needed && !complete) {
    const empty = typed.filter((v) => v === null).length;
    problems.push(empty ? `Write the ${by === "percent" ? "% of the volume" : "CBM"} of ${empty === 1 ? "1 product" : `${empty} products`}` : `The volumes add up to ${Math.round(volume * 100) / 100}%, not 100%`);
  }
  const goods = sum(items, (i) => i.goods);
  const byValue = items.map((i) => (goods ? i.goods / goods : 1 / items.length));
  // Until the volumes are complete the value of the goods stands in for them.
  const byVolume = complete && volume > 0 ? typed.map((v) => (v ?? 0) / volume) : byValue;
  const shared = (rows: typeof fees, n: number) => sum(rows, (f) => Number(f.cost.amount) * (f.share === "volume" ? byVolume : byValue)[n]);

  // Taxes
  const group = items.map((i) => groups.find((g) => g.id === groupOf(s, i.key, shop))!);
  const used = groups.filter((g) => group.includes(g));
  const ownFees = fees.filter((f) => f.share !== "taxes");
  const base = items.map((i, n) => i.goods + shared(ownFees.filter((f) => f.cost.shipment_part === "source"), n));
  let duty = base.map((b, n) => (b * (group[n].duty ?? 0)) / 100);
  const all = (list: number[]) => sum(list, (x) => x);
  const value = all(base);
  const part = base.map((b) => (value ? b / value : 0));
  const rates = ratesFor(s, input.earlier);
  const withholding = s.withholding ?? input.earlier?.find((e) => e.withholding)?.withholding ?? "apart";
  const handling = rates.handling * (s.weight ?? 0);
  let vat = base.map((b, n) => ((b + duty[n] + handling * part[n]) * VAT) / 100);
  const percentOf = (key: string, label: string, rate: number, of = value): TaxLine => ({ key, label, base: of, rate, amount: (of * rate) / 100 });
  const levyLines = [
    percentOf("infrastructure", "Infrastructure levy", rates.infrastructure),
    percentOf("africanUnion", "African Union levy", rates.africanUnion),
    // The calculator takes it on the value without 1% insurance.
    percentOf("inspection", "Quality inspection", rates.inspection, value / 1.01),
    percentOf("plastic", "Plastic packaging levy", rates.plastic),
    { key: "processing", label: "Processing fee", base: 1, rate: rates.processing, amount: value ? rates.processing : 0 },
  ];
  let levies = part.map((p) => p * sum(levyLines, (l) => l.amount));
  let held = base.map((b) => (withholding === "none" ? 0 : (b * rates.withholding) / 100));
  const taxLines: TaxLine[] = [
    ...used.map((g) => ({ key: `duty-${g.id}`, label: `Import duty, ${g.name}`, base: sum(base.filter((_, n) => group[n] === g), (x) => x), rate: g.duty, amount: sum(duty.filter((_, n) => group[n] === g), (x) => x) })),
    { key: "vat", label: "Import VAT", base: value + all(duty) + handling, rate: VAT, amount: all(vat) },
    ...levyLines,
    ...(withholding === "none" ? [] : [percentOf("withholding", "Withholding tax", rates.withholding)]),
  ];
  const calculated = sum(taxLines, (l) => l.amount);
  const customs = known(s, recorded.filter((f) => f.cost.shipment_part === "landed"), isCustomsPayment);
  const { paid, usesPaid } = customs;
  const paidPart = usesPaid && calculated > 0 ? paid / calculated : 1;
  if (usesPaid && calculated > 0) {
    duty = duty.map((x) => (x * paid) / calculated);
    vat = vat.map((x) => (x * paid) / calculated);
    levies = levies.map((x) => (x * paid) / calculated);
    held = held.map((x) => (x * paid) / calculated);
  }
  const noDuty = used.filter((g) => g.duty === null);
  if (noDuty.length) problems.push(`Write the import duty % of ${noDuty.map((g) => g.name).join(" and ")}`);
  const noMargin = used.filter((g) => g.margin === null || g.margin >= 95);
  if (noMargin.length) problems.push(`Check the margin of ${noMargin.map((g) => g.name).join(" and ")}`);
  const vatPaid = vat;
  if (s.vatInCost === false) vat = vat.map(() => 0);

  // Before the taxes had their own lines, the % of a group held the levies too.
  if (!s.rates && s.groups?.some((g) => g.duty !== null)) notes.push("The % of a tax group is now only the import duty. The levies are added on their own lines, so type the duty again without them.");

  // What was paid in a currency that no order uses cannot give the goods their rate.
  supplierBalance(input.orders, costs).filter((b) => !b.ordered && b.paid).forEach((b) =>
    notes.push(`A supplier payment is in ${currencyName(b.currency)}, but no order is. The goods count at the rate of the shipment.`));
  const short = sum(input.orders.filter((o) => o.status === "received").flatMap((o) => o.purchase_order_items), (i) => Math.max(0, i.quantity - i.received_quantity));
  if (short) notes.push(`${short} ordered ${short === 1 ? "piece" : "pieces"} did not come. What you paid for ${short === 1 ? "it" : "them"} is not in the cost of the others.`);
  if (by === "cbm" && complete && input.shipment.cbm && Math.abs(volume - Number(input.shipment.cbm)) > 0.02)
    notes.push(`The pieces add up to ${Math.round(volume * 1000) / 1000} CBM and the shipment is ${Number(input.shipment.cbm)} CBM. Transport is shared in proportion.`);

  const volumeFees = sum(ownFees.filter((f) => f.share === "volume"), (f) => Number(f.cost.amount));
  const lines = items.map((i, n): CostLine => {
    const each = {
      goods: Math.round(i.goods / i.quantity), fees: Math.round(shared(ownFees, n) / i.quantity),
      duty: Math.round((duty[n] + levies[n] + (withholding === "cost" ? held[n] : 0)) / i.quantity), vat: Math.round(vat[n] / i.quantity),
    };
    const whole = (total: number, parts: Omit<CostPart, "amount">[], amounts: number[]): CostPart[] => {
      const amount = wholeParts(total, amounts.map((x) => x / i.quantity));
      return parts.map((x, k) => ({ ...x, amount: amount[k] }));
    };
    const taxed = levyLines.filter((l) => l.amount);
    const heldPart = { key: "withholding", label: "Withholding tax", rate: rates.withholding };
    const parts: CostPart[] = [
      ...whole(each.fees, ownFees.map((f) => ({ key: f.cost.id, kind: "fees", label: f.cost.description ?? "Expense", rate: null })), ownFees.map((f) => shared([f], n))),
      ...whole(each.duty, [
        { key: "duty", kind: "duty", label: "Import duty", rate: group[n].duty },
        ...taxed.map((l) => ({ key: l.key, kind: "duty" as const, label: l.label, rate: l.key === "processing" ? null : l.rate })),
        ...(withholding === "cost" ? [{ ...heldPart, kind: "duty" as const }] : []),
      ], [duty[n], ...taxed.map((l) => l.amount * part[n] * paidPart), ...(withholding === "cost" ? [held[n]] : [])]),
      { key: "vat", kind: s.vatInCost === false ? "apart" : "vat", label: "Import VAT", rate: VAT, amount: Math.round(vatPaid[n] / i.quantity) },
      ...(withholding === "apart" ? [{ ...heldPart, kind: "apart" as const, amount: Math.round(held[n] / i.quantity) }] : []),
    ];
    const landed = each.goods + each.fees + each.duty + each.vat;
    const now = shop[i.key];
    const before = input.approved?.find((a) => a.item_id === i.key);
    const oldPieces = before?.old_pieces ?? Math.max(0, (now?.stock ?? 0) - i.received);
    const oldCost = before?.old_cost ?? now?.cost ?? 0;
    const priceNow = now?.price ?? 0;
    const suggested = priceFor(landed, Math.min(group[n].margin ?? 0, 94));
    const chosen = s.lines?.[i.key]?.price ?? null;
    const price = chosen ?? suggested;
    return {
      ...i, group: group[n], percentOfVolume: complete ? byVolume[n] * 100 : null,
      cbm: typed[n] === null ? null : by === "cbm" ? typed[n] : input.shipment.cbm ? (Number(input.shipment.cbm) * typed[n]!) / 100 : null, parts,
      transport: complete || items.length === 1 ? volumeFees * (complete ? byVolume[n] : 1) : null, each, landed, oldPieces, oldCost, average: averageCost(oldPieces, oldCost, i.quantity, landed),
      priceNow, suggested, price, review: chosen === null && price < priceNow, keep: price - vatInPrice(price) - landed,
    };
  });
  // A product that two suppliers sent is divided by its pieces.
  const suppliers = new Map<string, Costing["suppliers"][number]>();
  input.orders.filter((o) => o.status !== "cancelled").forEach((o) => o.purchase_order_items.forEach((i) => {
    const line = lines.find((l) => l.key === (i.variant_id ?? i.product_id));
    const pieces = piecesIn(o, i);
    if (!line || !pieces) return;
    const name = supplierOf(o);
    const row = suppliers.get(name) ?? { name, pieces: 0, cbm: 0, transport: 0 };
    const add = (total: number | null, all: number | null) => (total === null || all === null ? null : total + (all * pieces) / line.quantity);
    suppliers.set(name, { name, pieces: row.pieces + pieces, cbm: add(row.cbm, line.cbm), transport: add(row.transport, line.transport) });
  }));
  const unpriced = lines.filter((l) => !l.each.goods).length;
  if (unpriced) problems.push(`${unpriced === 1 ? "1 product has" : `${unpriced} products have`} no buying price or rate`);
  return {
    lines, notes, problems, fees, cargo, clearing, suppliers: [...suppliers.values()], groups: groups.map((g) => ({ ...g, tax: sum(duty.map((d, n) => (group[n] === g ? d : 0)), (x) => x) })),
    totals: {
      goods, fees: sum(ownFees, (f) => Number(f.cost.amount)), duty: all(duty), levies: all(levies), vat: all(vat), withholding: all(held),
      all: goods + sum(ownFees, (f) => Number(f.cost.amount)) + all(duty) + all(levies) + all(vat) + (withholding === "cost" ? all(held) : 0),
    },
    taxes: { ...customs, calculated, lines: taxLines, value, source: value - goods, rates, withholding }, volume: { by, sum: volume, complete, needed },
  };
}

/** Something was changed after the approval, for example an expense that came later. */
export const changedSince = (c: Costing, approved: Approved[]) =>
  c.lines.some((l) => { const a = approved.find((x) => x.item_id === l.key); return !a || a.landed_cost !== l.landed || a.quantity !== l.quantity || a.new_price !== l.price; });

// ---------------------------------------------------------------- database

// The generated types do not know these tables yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = (name: "shipment_costing" | "shipment_costs") => (supabase.from as any)(name);
const missing = (code?: string) => ["PGRST205", "42P01", "PGRST202"].includes(code ?? "");
const NOT_READY = "The database update for landed costs has not been run yet.";
type Failure = { code?: string; message: string };
const rows = <T,>({ data, error }: { data: unknown; error: unknown }): T[] => { if (error) throw error; return (data ?? []) as T[]; };

export interface CostingData {
  settings: CostingSettings; earlier: CostingSettings[]; approved: Approved[]; shop: Record<string, ShopItem>; categories: Record<string, string>;
}

/** Settings, what was approved, and what the shop has today of these products. Admins only. */
export function useCosting(id: string, productIds: string[]) {
  const ids = [...new Set(productIds)].sort();
  const query = useQuery({
    queryKey: ["admin-shipment-costing", id, ids.join()], refetchOnMount: "always", refetchOnWindowFocus: false,
    queryFn: async (): Promise<CostingData> => {
      const some = ids.length > 0;
      const [all, approved, products, options, categories] = await Promise.all([
        table("shipment_costing").select("shipment_id, settings").order("updated_at", { ascending: false }).limit(200).then(rows<{ shipment_id: string; settings: CostingSettings }>),
        table("shipment_costs").select("*").eq("shipment_id", id).then(rows<Approved>),
        some ? adminProducts("id, price, cost_price, stock_quantity, category_id").in("id", ids).then(rows<{ id: string; price: number; cost_price: number | null; stock_quantity: number; category_id: string | null }>) : [],
        some ? adminVariants("id, product_id, price_override, cost_price, stock_quantity", (q) => q.in("product_id", ids)).then(rows<{ id: string; product_id: string; price_override: number | null; cost_price: number | null; stock_quantity: number }>) : [],
        supabase.from("categories").select("id, name").then(rows<{ id: string; name: string }>),
      ]);
      const shop: Record<string, ShopItem> = {};
      products.forEach((p) => { shop[p.id] = { price: p.price, cost: p.cost_price ?? 0, stock: p.stock_quantity, categoryId: p.category_id }; });
      options.forEach((o) => { const p = shop[o.product_id]; if (p) shop[o.id] = { price: o.price_override ?? p.price, cost: o.cost_price || p.cost, stock: o.stock_quantity, categoryId: p.categoryId }; });
      return {
        settings: all.find((r) => r.shipment_id === id)?.settings ?? {}, earlier: all.filter((r) => r.shipment_id !== id).map((r) => r.settings),
        approved, shop, categories: Object.fromEntries(categories.map((c) => [c.id, c.name])),
      };
    },
    retry: (count, e) => !missing((e as Failure).code) && count < 2,
  });
  return { ...query, problem: !query.error ? null : missing((query.error as unknown as Failure).code) ? NOT_READY : "The costs could not be loaded." };
}

/** Puts settings in what is loaded already. */
export function useKeepSettings(id: string) {
  const cache = useQueryClient();
  return useCallback((settings: CostingSettings) => cache.setQueriesData<CostingData>({ queryKey: ["admin-shipment-costing", id] }, (d) => d && { ...d, settings }), [cache, id]);
}

export async function saveCosting(id: string, settings: CostingSettings): Promise<string | null> {
  const { error } = await table("shipment_costing").upsert({ shipment_id: id, settings });
  return error ? (missing(error.code) ? NOT_READY : error.message) : null;
}

export async function approveCosts(id: string, lines: CostLine[]): Promise<string | null> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase.rpc as any)("approve_shipment_costs", {
    p_shipment: id,
    p_lines: lines.map((l) => ({
      product_id: l.productId, variant_id: l.optionId, quantity: l.quantity, ...l.each, landed_cost: l.landed, old_price: l.priceNow, new_price: l.price,
    })),
  });
  return error ? (missing(error.code) ? NOT_READY : error.message) : null;
}

/** After an approval: products, stock and reports show the new costs and prices. */
export function useRefreshCosts() {
  const cache = useQueryClient();
  return () => cache.invalidateQueries({ predicate: (q) => /^admin-|product/.test(String(q.queryKey[0])) });
}
