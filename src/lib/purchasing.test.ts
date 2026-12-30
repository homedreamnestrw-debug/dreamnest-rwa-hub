import { describe, expect, it } from "vitest";
import { costOf, orderMessage, orderMessageUrl, orderPlan, orderStatus, suggestOrder, whatsAppNumber, type OrderItem, type Purchasing, type SupplierOrder } from "./purchasing";

const now = new Date("2026-12-28").getTime();
const item = (extra: Partial<OrderItem> = {}): OrderItem => ({
  id: "i", product_id: "sheets", variant_id: "king", quantity: 10, received_quantity: 0, unit_cost: 100, total: 1000,
  products: { name: "Sheets", images: null, hidden_images: null }, product_variants: { variant_name: "King" }, ...extra,
});
const order = (status: SupplierOrder["status"], items = [item()], phone: string | null = "0788 123 456") => ({
  id: "o", po_number: "PO-0012", status, purchase_order_items: items, suppliers: { id: "s", name: "Supplier A", phone, contact_person: "Alice" },
}) as SupplierOrder;

describe("what to order", () => {
  it("covers the days ahead, less what is here and on the way", () => {
    expect(suggestOrder({ sold30: 9, total: 1 }, "2026-01-01", 0, 60, now)).toBe(17);
    expect(suggestOrder({ sold30: 9, total: 1 }, "2026-01-01", 17, 60, now)).toBe(0);
    expect(suggestOrder({ sold30: 0, total: 0 }, "2026-01-01", 0, 60, now)).toBe(0);
  });
  it("does not take the first day of a new product as its pace", () => {
    expect(suggestOrder({ sold30: 7, total: 0 }, "2026-12-27", 0, 30, now)).toBe(30);
  });
  it("counts the missing pieces of open orders only, per option", () => {
    const data = {
      stock: {
        products: [{ id: "sheets", name: "Sheets", sku: null, is_active: true, low_stock_threshold: 5, created_at: "2026-01-01", images: null }],
        options: [{ id: "king", product_id: "sheets", variant_name: "King", sku: null }, { id: "queen", product_id: "sheets", variant_name: "Queen", sku: null }],
        branches: [{ id: "shop", name: "Shop" }], productStock: [], optionStock: [],
        moves: ["king", "queen"].map((variant_id) => ({ product_id: "sheets", variant_id, location_id: "shop", movement_type: "sale", quantity: 30, previous_stock: 30, new_stock: 0, created_at: "2026-12-20" })),
      },
      suppliers: [], orders: [order("sent", [item({ received_quantity: 4 })]), order("cancelled"), order("received", [item({ received_quantity: 2 })])],
      costs: { sheets: 50, king: 70 }, supplierOf: { sheets: "s" },
    } as unknown as Purchasing;
    expect(orderPlan(data, 30, now).map((l) => [l.line.key, l.onTheWay, l.suggested, l.cost, l.supplierId])).toEqual([["king", 6, 24, 70, "s"], ["queen", 0, 30, 50, "s"]]);
  });
  it("starts from the price of the supplier when the cost price holds transport and taxes too", () => {
    const line = { key: "king", product: { id: "sheets" } } as never;
    const costs = { sheets: 50, king: 170 };
    expect([costOf({ costs, orders: [order("received")] }, line), costOf({ costs, orders: [{ ...order("received"), shipment_id: "s" }] }, line)]).toEqual([170, 100]);
  });
});

describe("orders", () => {
  it("says where an order stands", () => {
    const part = [item({ received_quantity: 4 })];
    expect([order("draft"), order("sent"), order("sent", part), order("received", part), order("received", [item({ received_quantity: 12 })]), order("received"), order("cancelled")].map(orderStatus))
      .toEqual(["Not sent yet", "On the way", "Part arrived", "Received, part missing", "Received", "Received", "Cancelled"]);
  });
  it("writes to the supplier without prices, and asks only for what is missing", () => {
    expect(orderMessage(order("draft"))).toContain("would like to order (PO-0012):\n• Sheets, King × 10");
    expect(orderMessage(order("draft"))).not.toContain("100");
    expect(orderMessage(order("sent", [item({ received_quantity: 4 }), item({ received_quantity: 10, product_variants: { variant_name: "Queen" } })]))).toMatch(/still missing[^]*King × 6/);
    expect(orderMessage(order("sent", [item({ received_quantity: 10, product_variants: { variant_name: "Queen" } }), item({ received_quantity: 1 })]))).not.toContain("Queen");
  });
  it("reads phone numbers as they are written here", () => {
    expect(["0788 123 456", "788123456", "+250 788 123 456", "00250788123456", "+90 212 555 0101", "12345", null].map(whatsAppNumber))
      .toEqual(["250788123456", "250788123456", "250788123456", "250788123456", "902125550101", null, null]);
    expect(orderMessageUrl(order("draft", [item()], null))).toMatch(/^https:\/\/wa\.me\/\?text=/);
  });
});
