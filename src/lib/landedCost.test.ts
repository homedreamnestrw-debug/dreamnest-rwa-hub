import { describe, expect, it } from "vitest";
import { averageCost, changedSince, guessShare, landedCosts, paidRate, priceFor, ratesFor, shareTheRest, START_RATES, wholeParts, type Approved, type CostingSettings } from "./landedCost";
import type { SupplierOrder } from "./purchasing";
import type { ShipmentCost } from "./shipments";

const item = (id: string, quantity: number, unit_price: number | null, extra = {}) =>
  ({ id, product_id: id, variant_id: null, quantity, received_quantity: 0, unit_cost: 1000, unit_price, products: { name: id, images: null, hidden_images: null }, product_variants: null, ...extra });
const order = (items: ReturnType<typeof item>[], extra = {}) => ({ id: "o", status: "sent", currency: "CNY", exchange_rate: 200, tax: 0, total: 0, purchase_order_items: items, ...extra }) as unknown as SupplierOrder;
const cost = (id: string, shipment_part: string, amount: number, extra = {}) => ({ id, shipment_part, description: id, amount, currency: "RWF", foreign_amount: null, ...extra }) as unknown as ShipmentCost;
const shop = { sheets: { price: 96_000, cost: 47_500, stock: 6, categoryId: "bed" }, box: { price: 90_000, cost: 0, stock: 0, categoryId: "home" } };
const groups = [{ id: "bed", name: "Bedding", duty: 35, margin: 40 }, { id: "home", name: "Home items", duty: 25, margin: 35 }];
// The older checks are about sharing, so they leave the levies out.
const NO_LEVIES = { infrastructure: 0, africanUnion: 0, inspection: 0, plastic: 0, withholding: 0, handling: 0, processing: 0 };
const run = (settings: CostingSettings, costs: ShipmentCost[] = [], orders = [order([item("sheets", 10, 100), item("box", 10, 50)])], approved?: Approved[]) =>
  landedCosts({ shipment: { usd_rate: 1450, cny_rate: 200, cbm: 3 }, orders, costs, settings: { groups, rates: NO_LEVIES, ...settings }, shop, categories: { bed: "Bedding", home: "Home items" }, approved });

describe("landed cost", () => {
  it("shares transport by volume and clearing by value, and taxes the goods with the expenses at source", () => {
    const c = run({ lines: { sheets: { cbm: 0.1 }, box: { cbm: 0.2 } } }, [cost("Cargo freight", "source", 30_000), cost("Clearing agent", "landed", 30_000)]);
    expect(c.problems).toEqual([]);
    const [box, sheets] = c.lines;
    // Sheets: goods 200,000, freight 10,000, clearing 20,000; duty 35% of 210,000, VAT 18% of 283,500.
    expect(sheets).toMatchObject({ each: { goods: 20_000, fees: 3_000, duty: 7_350, vat: 5_103 }, landed: 35_453, suggested: 70_000, review: true });
    expect(box).toMatchObject({ each: { goods: 10_000, fees: 3_000, duty: 3_000, vat: 2_700 }, landed: 18_700 });
    expect(c.lines.reduce((s, l) => s + l.landed * l.quantity, 0)).toBeCloseTo(c.totals.all, -2);
    expect(sheets.average).toBe(Math.round((6 * 47_500 + 10 * 35_453) / 16));
    expect(box.average).toBe(18_700);
  });
  it("takes a % of the whole volume for each product when single volumes are not known", () => {
    const freight = [cost("Cargo freight", "source", 30_000)];
    expect(run({ by: "percent", lines: { sheets: { percent: 25 }, box: { percent: 75 } } }, freight).lines.map((l) => l.each.fees)).toEqual([2_250, 750]);
    expect(run({ by: "percent", lines: { sheets: { percent: 25 }, box: { percent: 70 } } }, freight).problems).toEqual(["The volumes add up to 95%, not 100%"]);
    expect(run({ by: "percent", lines: { sheets: { percent: 25 } } }, freight).problems).toEqual(["Write the % of the volume of 1 product"]);
    expect(run({}, []).problems).toEqual([]);
    const three = ["a", "b", "c"].map((key) => ({ key, quantity: 1 }));
    expect(shareTheRest(three, { a: { percent: 40 } })).toEqual({ a: { percent: 40 }, b: { percent: 30 }, c: { percent: 30 } });
    expect(Object.values(shareTheRest(three, {})).reduce((s, l) => s + l.percent!, 0)).toBeCloseTo(100, 5);
  });
  it("counts goods at what was paid for them, the rest at the shipment's rate", () => {
    expect([paidRate(1000, 0, 0, 200), paidRate(1000, 500, 110_000, 200), paidRate(1000, 1000, 220_000, 200), paidRate(1000, 1100, 242_000, 200)]).toEqual([200, 210, 220, 220]);
    const c = run({}, [cost("Contact", "supplier", 330_000, { currency: "CNY", foreign_amount: 1500 })]);
    expect(c.lines.map((l) => l.each.goods)).toEqual([11_000, 22_000]);
    expect(c.fees).toEqual([]);
  });
  it("uses the taxes that were paid instead of the calculation, once", () => {
    const paid = [cost("Customs taxes", "landed", 80_000)];
    const c = run({}, paid);
    expect(Math.round(c.totals.duty + c.totals.vat)).toBe(80_000);
    expect(c.totals.fees).toBe(0);
    expect(run({ calculated: true }, paid).totals.duty).toBe(200_000 * 0.35 + 100_000 * 0.25);
    expect(run({ vatInCost: false }).totals.vat).toBe(0);
    // Only what a person marks among the taxes takes their place. The old choice beside volume and value no longer does.
    const shop = [cost("Transport to the shop", "landed", 80_000)];
    expect(run({ fees: { "Transport to the shop": "taxes" } }, shop)).toMatchObject({ taxes: { usesPaid: false }, totals: { fees: 80_000 }, fees: [{ share: "volume" }] });
    expect(run({ customs: { "Transport to the shop": true } }, shop)).toMatchObject({ taxes: { usesPaid: true, paid: 80_000 }, totals: { fees: 0 } });
    expect(run({ customs: { "Customs taxes": false } }, paid)).toMatchObject({ taxes: { usesPaid: false }, totals: { fees: 80_000 } });
    expect((["Clearing agent", "Transport to the shop", "Customs taxes", "RRA import VAT"]).map((description) => guessShare({ shipment_part: "landed", description }))).toEqual(["value", "volume", "taxes", "taxes"]);
  });
  it("works out the cargo from the price for one CBM until it is paid, never both", () => {
    const lines = { sheets: { cbm: 0.1 }, box: { cbm: 0.2 } };
    const cargo = { price: 350 };
    const c = run({ lines, cargo });
    // 3 CBM at USD 350 is USD 1,050, at 1,450.
    expect(c.cargo).toMatchObject({ cbm: 3, usd: 1050, amount: 1_522_500, usesPaid: false });
    expect([c.totals.fees, c.taxes.source, c.problems.length]).toEqual([1_522_500, 1_522_500, 0]);
    expect(run({ lines, cargo: { price: 350, rate: 1400 } }).totals.fees).toBe(1_470_000);
    // Paid after landing, it still belongs to the customs value. The road to the cargo is another expense.
    const paid = [cost("Cargo freight", "landed", 1_500_000), cost("Transport to the cargo", "source", 40_000)];
    const p = run({ lines, cargo }, paid);
    expect([p.totals.fees, Math.round(p.taxes.source), p.fees.length]).toEqual([1_540_000, 1_540_000, 2]);
    expect(run({ lines, cargo: { ...cargo, calculated: true } }, paid).totals.fees).toBe(1_562_500);
    expect(run({ lines, cargo: { ...cargo, paid: { "Cargo freight": false } } }, paid).totals.fees).toBe(3_062_500);
    expect(run({ lines }, paid).cargo).toBeNull();
    const none = landedCosts({ shipment: { usd_rate: null, cny_rate: 200, cbm: null }, orders: [order([item("sheets", 10, 100)])], costs: [], settings: { groups, cargo }, shop, categories: {} });
    expect(none.problems).toEqual(["Write the CBM of the shipment, for the cargo price", "Write the rate of the dollar, for the cargo price"]);
  });
  it("counts the agreed fee of the clearing agent until it is paid, never both", () => {
    const clearing = { fee: 150_000 };
    const c = run({ clearing });
    // By value, and after landing, so not in the customs value.
    expect([c.totals.fees, c.taxes.source, ...c.lines.map((l) => l.each.fees)]).toEqual([150_000, 0, 5_000, 10_000]);
    const paid = [cost("Clearing agent", "landed", 160_000), cost("Agent in China", "source", 20_000), cost("Customs taxes", "landed", 90_000)];
    const p = run({ clearing }, paid);
    expect([p.totals.fees, p.clearing!.payments.length]).toEqual([180_000, 1]);
    expect(run({ clearing: { ...clearing, calculated: true } }, paid).totals.fees).toBe(170_000);
    // An agreed fee is never the tax that was paid, whatever was chosen for it.
    const t = run({ clearing, fees: { clearing: "taxes" } });
    expect([t.taxes.usesPaid, t.totals.duty, t.totals.fees]).toEqual([false, c.totals.duty, 150_000]);
    // One expense cannot pay both the cargo and the agent.
    const both = run({ clearing, cargo: { price: 100, paid: { "Clearing agent": true } }, lines: { sheets: { cbm: 0.1 }, box: { cbm: 0.2 } } }, paid);
    expect([both.totals.fees, both.clearing!.payments.length]).toEqual([330_000, 0]);
  });
  it("lists every tax and fee of a product, and they add up", () => {
    const costs = [cost("Cargo freight", "source", 31_111), cost("Clearing agent", "landed", 7_777), cost("Customs taxes", "landed", 99_999)];
    const settings: CostingSettings = { lines: { sheets: { cbm: 0.1 }, box: { cbm: 0.2 } }, rates: START_RATES, weight: 50 };
    [{}, { calculated: true }, { withholding: "cost" as const }, { vatInCost: false }].forEach((more) => {
      const c = run({ ...settings, ...more }, costs);
      c.lines.forEach((l) => expect(l.each.goods + l.parts.filter((x) => x.kind !== "apart").reduce((s, x) => s + x.amount, 0)).toBe(l.landed));
    });
    const [box] = run({ ...settings, calculated: true }, costs).lines;
    expect(box.parts.map((x) => [x.label, x.rate, x.kind])).toEqual([
      ["Cargo freight", null, "fees"], ["Clearing agent", null, "fees"], ["Import duty", 25, "duty"], ["Infrastructure levy", 1.5, "duty"], ["African Union levy", 0.2, "duty"],
      ["Quality inspection", 0.2, "duty"], ["Processing fee", null, "duty"], ["Import VAT", 18, "vat"], ["Withholding tax", 5, "apart"]]);
    expect(wholeParts(10, [3.4, 3.3, 3.3])).toEqual([4, 3, 3]);
    expect(wholeParts(9, [3.4, 3.3, 3.3])).toEqual([3, 3, 3]);
  });
  it("gives each product and supplier its CBM and transport", () => {
    const orders = [
      order([item("sheets", 10, 100), item("box", 6, 50)], { suppliers: { name: "Yongfa" } }), order([item("box", 4, 50)], { id: "o2", suppliers: { name: "Fiskarna" } }),
      order([item("box", 90, 50)], { id: "o3", status: "cancelled", suppliers: { name: "Gone" } }),
    ];
    const costs = [cost("Cargo freight", "source", 30_000), cost("Clearing agent", "landed", 9_000)];
    const c = run({ lines: { sheets: { cbm: 0.1 }, box: { cbm: 0.2 } } }, costs, orders);
    expect(c.lines.map((l) => [l.key, l.cbm, l.transport])).toEqual([["box", 2, 20_000], ["sheets", 1, 10_000]]);
    expect(c.suppliers.map((x) => [x.name, x.pieces, +x.cbm!.toFixed(3), Math.round(x.transport!)])).toEqual([["Yongfa", 16, 2.2, 22_000], ["Fiskarna", 4, 0.8, 8_000]]);
    expect(run({ by: "percent", lines: { sheets: { percent: 25 }, box: { percent: 75 } } }, costs, orders).lines.map((l) => l.cbm)).toEqual([2.25, 0.75]);
    expect(run({ lines: { sheets: { cbm: 0.1 } } }, costs, orders).suppliers.map((x) => x.transport)).toEqual([null, null]);
  });
  // Printed bed linen, HS 6302.29.00, from China: the example of the calculator of rwandatrade.rw.
  const bedding = [{ id: "bed", name: "Bedding", duty: 25, margin: 40 }];
  const example = (settings: CostingSettings, costs: ShipmentCost[] = []) => run(
    { groups: bedding, weight: 100, rates: { ...START_RATES, processing: 500 }, ...settings },
    [cost("Cargo freight", "source", 100_000), ...costs], [order([item("sheets", 10, null, { unit_cost: 5000 })], { currency: "RWF" })]);
  it("works out each tax like the calculator of Rwanda Trade", () => {
    const c = example({});
    expect(c.taxes.value).toBe(150_000);
    expect(c.taxes.lines.map((l) => [l.key, Math.round(l.base), l.rate, Math.round(l.amount)])).toEqual([
      ["duty-bed", 150_000, 25, 37_500], ["vat", 188_500, 18, 33_930], ["infrastructure", 150_000, 1.5, 2_250], ["africanUnion", 150_000, 0.2, 300],
      ["inspection", 148_515, 0.2, 297], ["plastic", 150_000, 0, 0], ["processing", 1, 500, 500], ["withholding", 150_000, 5, 7_500],
    ]);
    expect(Math.round(c.taxes.calculated)).toBe(82_277);
  });
  it("keeps the withholding tax out of the cost unless the person wants it in", () => {
    const all = (s: CostingSettings, costs?: ShipmentCost[]) => Math.round(example(s, costs).totals.all);
    expect([all({}), all({ withholding: "cost" }), all({ withholding: "none" })]).toEqual([224_777, 232_277, 224_777]);
    expect([example({}), example({ withholding: "none" })].map((c) => Math.round(c.taxes.calculated))).toEqual([82_277, 74_777]);
    // Twice the calculation was paid, withholding tax included.
    const c = example({}, [cost("Customs taxes", "landed", 164_554)]);
    expect(c.totals.withholding).toBeCloseTo(15_000, -1);
    expect(c.lines[0].landed * 10).toBeCloseTo(150_000 + 149_554, -2);
  });
  it("starts with the rates used last, and says when an older % held the levies", () => {
    expect(ratesFor({}, [{}, { rates: { processing: 500 } }])).toEqual({ ...START_RATES, processing: 500 });
    expect(ratesFor({ rates: { inspection: null } }).inspection).toBe(0);
    expect(run({ rates: undefined }).notes[0]).toMatch(/only the import duty/);
    expect(run({}).notes).toEqual([]);
  });
  it("counts what arrived once an order is closed, and says what is missing from the setup", () => {
    const closed = order([item("sheets", 10, 100, { received_quantity: 8 }), item("box", 10, 50)], { status: "received" });
    const c = run({ groups: [{ id: "bed", name: "Bedding", duty: null, margin: 40 }] }, [], [closed]);
    expect(c.lines.map((l) => [l.key, l.quantity])).toEqual([["sheets", 8]]);
    expect(c.problems).toEqual(["Write the import duty % of Bedding"]);
    expect(c.notes[0]).toMatch(/^12 ordered pieces did not come/);
  });
  it("puts the margin on the price before VAT and rounds up", () => {
    expect([priceFor(54_180, 40), priceFor(12_004, 40), priceFor(50_000, 0)]).toEqual([107_000, 24_000, 59_000]);
    expect([averageCost(0, 5, 10, 100), averageCost(10, 0, 10, 100), averageCost(10, 50, 10, 100)]).toEqual([100, 100, 75]);
  });
  it("leaves a lower price to the person, and notices a change after the approval", () => {
    expect(run({}).lines.find((l) => l.key === "sheets")!.review).toBe(true);
    const kept = run({ lines: { sheets: { price: 96_000 } } }).lines.find((l) => l.key === "sheets")!;
    expect(kept).toMatchObject({ review: false, price: 96_000 });
    const c = run({ lines: { sheets: { price: 96_000 } } });
    const approved = c.lines.map((l) => ({ item_id: l.key, quantity: l.quantity, landed_cost: l.landed, new_price: l.price, old_pieces: 6, old_cost: 47_500 })) as Approved[];
    expect(changedSince(c, approved)).toBe(false);
    expect(changedSince(run({ lines: { sheets: { price: 96_000 } } }, [cost("Storage", "landed", 9_000)]), approved)).toBe(true);
  });
});
