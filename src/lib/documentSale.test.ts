import { describe, expect, it } from "vitest";
import { hereFor, needsKind, startLines } from "./documentSale";
import { docStage, docTag, goodsLeft, owedOn, paidOn, type Doc, type DocItem, type PickProduct } from "./documents";

const product = (id: string, name: string, kinds: string[] = []) => ({ id, name, price: 1, sku: null, product_variants: kinds.map((k) => ({ id: `${id}-${k}`, variant_name: k, price_override: null, is_active: true })) }) as PickProduct;
const products = [product("p", "Pillow"), product("s", "Sheet Set", ["King", "Queen"])];
const item = (id: string, description: string, quantity: number, product_id: string | null = null, variant_id: string | null = null) => ({ id, description, quantity, unit_price: 10, total: 10 * quantity, product_id, variant_id }) as DocItem;

it("finds a typed product that is already there, and leaves a new one new", () => {
  const lines = startLines([item("1", " pillow ", 2), item("2", "Sheet set, king", 1), item("3", "Bathrobe with logo", 5), item("4", "Sheet Set", 1), item("5", "Old name", 1, "s")], products);
  expect(lines.map((l) => [l.product_id, l.variant_id])).toEqual([["p", null], ["s", "s-King"], [null, null], [null, null], ["s", null]]);
  expect(lines.map((l) => needsKind(l, products))).toEqual([false, false, false, false, true]);
});

it("shares the stock over the lines of one product and never stops the sale", () => {
  const lines = startLines([item("1", "Pillow", 8, "p"), item("2", "Pillow", 8, "p"), item("3", "Robe", 5)], products);
  lines[2].inShop = "9";
  expect(hereFor(lines, { p: 12 })).toEqual({ 1: 8, 2: 4, 3: 5 });
  expect(hereFor(lines, {})).toMatchObject({ 1: 0, 2: 0 });
});

describe("a quote that becomes a sale", () => {
  const doc = (d: Partial<Doc>) => ({ document_type: "proforma", status: "sent", total: 1000, deposit: 0, order_id: null, orders: null, invoice_payments: [], ...d }) as unknown as Doc;
  const pay = (amount: number) => [{ id: "x", amount, payment_method: "cash", created_at: "2026-12-29T09:00:00Z" }] as never;
  const sale = (to_give: number) => ({ order_number: 7, channel: "in_store", status: "delivered", payment_status: "paid", total: 1000, credit_payments: [], pos_sale_payments: [], order_items: [{ id: "i", to_give, products: { name: "Pillow" }, product_variants: null }] }) as never;
  it("is ready once accepted, paid, or when the deposit is in", () => {
    expect(docStage(doc({ status: "accepted" }))).toBe("accepted");
    expect(docStage(doc({ status: "paid", invoice_payments: pay(1000) }))).toBe("accepted");
    expect(docStage(doc({ deposit: 500, invoice_payments: pay(500) }))).toBe("accepted");
    expect(docStage(doc({ deposit: 500, invoice_payments: pay(200) }))).toBe("money");
    expect(docStage(doc({ document_type: "invoice", status: "paid" }))).toBe("done");
  });
  it("then asks no money itself, and the invoice waits for the goods", () => {
    const was = doc({ status: "accepted", order_id: "o", orders: sale(5) });
    expect([docStage(was), owedOn(was), paidOn(was), docTag(was, new Date()).text]).toEqual(["done", 0, 0, "Became sale #7"]);
    const invoice = doc({ document_type: "invoice", status: "paid", order_id: "o", orders: sale(5) });
    expect([docStage(invoice), docTag(invoice, new Date()).text]).toEqual(["goods", "Goods to hand over"]);
    expect(goodsLeft(invoice)).toEqual([{ id: "i", name: "Pillow", to_give: 5 }]);
    expect(docStage(doc({ document_type: "invoice", status: "paid", order_id: "o", orders: sale(0) }))).toBe("done");
  });
});
