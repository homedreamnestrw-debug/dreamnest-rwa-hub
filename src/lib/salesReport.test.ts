import { describe, expect, it } from "vitest";
import {
  costLookup, EMPTY_SALES, productsWithoutCost, runningOut, stockByProduct, stockRows, summarizeSales,
  STOCK_PAYMENT, type Catalog, type SaleOrder, type SalesData,
} from "./salesReport";
import { toCSV } from "./reportAggregations";
import { previousRange, comparisonRange } from "@/components/admin/reports/useDateRange";

const period = { from: new Date(2026, 11, 1), to: new Date(2026, 11, 26, 23, 59, 59) };
const at = (day: number, month = 11) => new Date(2026, month, day, 12).toISOString();
const order = (id: string, o: Partial<SaleOrder> = {}): SaleOrder => ({
  id, created_at: at(10), channel: "in_store", status: "delivered", payment_status: "paid", payment_approved: false,
  payment_approved_at: null, payment_method: "cash", total: 100_000, tax_amount: 0, location_id: "main", ...o,
});
const online = (id: string, o: Partial<SaleOrder> = {}) =>
  order(id, { channel: "online", status: "pending", payment_status: "unpaid", payment_method: "mtn_momo", location_id: null, ...o });
const data = (d: Partial<SalesData>): SalesData => ({ ...EMPTY_SALES, ...d });
const noCosts = costLookup([], []);
const summary = (d: Partial<SalesData>, branch: string | null = null, costs = noCosts) => summarizeSales(data(d), period, costs, branch);

describe("sales", () => {
  it("leaves out unpaid online orders, refunds and cancellations", () => {
    const s = summary({ orders: [
      order("paid"), online("waiting", { total: 200_000 }),
      order("refund", { payment_status: "refunded", total: 50_000 }), order("cancelled", { status: "cancelled", total: 30_000 }),
    ] });
    expect(s).toMatchObject({
      salesTotal: 100_000, received: 100_000, orderCount: 1, waitingAmount: 200_000, waitingCount: 1,
      toCollect: 200_000, cancelledTotal: 80_000, cancelledCount: 2,
    });
  });

  it("lowers the money received on the day it was given back for returned goods", () => {
    const back = (id: string, amount: number, day: number) => ({ order_id: id, amount, payment_method: "cash", created_at: at(day) });
    const orders = [
      order("one of two back", { total: 50_000 }), order("all back", { payment_status: "refunded", total: 80_000 }),
      order("from November", { created_at: at(5, 10), total: 30_000 }),
    ];
    const returns = [back("one of two back", 50_000, 12), back("all back", 80_000, 28), back("from November", 20_000, 3)];
    // 100,000 less 50,000. Then 80,000 that was given back after the period, and 20,000 for November's sale.
    expect(summary({ orders, returns })).toMatchObject({ salesTotal: 50_000, orderCount: 1, received: 50_000 + 80_000 - 20_000 });
    const lines = [{ order_id: "one of two back", amount: 100_000, payment_method: "cash", created_at: at(10) }];
    expect(summary({ orders: [orders[0]], returns: [returns[0]], posPayments: lines }).received).toBe(50_000);
  });

  it("counts an online order once it is approved or on its way", () => {
    const s = summary({ orders: [
      online("approved", { payment_approved: true, payment_approved_at: at(12), payment_status: "paid", status: "processing" }),
      online("cash on delivery", { status: "shipped" }),
    ] });
    expect(s).toMatchObject({ salesTotal: 200_000, received: 100_000, creditOwed: 100_000, waitingCount: 0 });
  });

  it("counts cash on delivery as a sale to collect, and as credit only after it was handed over unpaid", () => {
    const cash = (id: string, status: string) => online(id, { payment_approved: true, payment_approved_at: at(12), payment_method: "cash", status });
    expect(summary({ orders: [cash("on its way", "shipped"), cash("handed over", "delivered")] }))
      .toMatchObject({ salesTotal: 200_000, received: 0, creditOwed: 100_000, waitingAmount: 100_000, toCollect: 200_000 });
  });

  it("dates credit payments on the day they came in", () => {
    const s = summary({
      orders: [order("credit", { payment_status: "partial", status: "pending" }), order("november", { created_at: at(5, 10), payment_status: "paid" })],
      creditPayments: [
        { order_id: "credit", amount: 30_000, payment_method: "cash", created_at: at(10) },
        { order_id: "november", amount: 60_000, payment_method: "card", created_at: at(5, 10) },
        { order_id: "november", amount: 40_000, payment_method: "card", created_at: at(3) },
      ],
    });
    expect(s).toMatchObject({ salesTotal: 100_000, received: 70_000, creditOwed: 70_000, creditCount: 1 });
    expect(s.receivedByMethod).toEqual([{ method: "card", amount: 40_000 }, { method: "cash", amount: 30_000 }]);
  });

  it("lowers what is owed when the payment came after the period", () => {
    const s = summary({
      orders: [order("credit", { payment_status: "paid" })],
      creditPayments: [{ order_id: "credit", amount: 100_000, payment_method: "cash", created_at: at(29) }],
    });
    expect(s).toMatchObject({ salesTotal: 100_000, received: 0, toCollect: 0 });
  });

  it("splits a POS sale over its payment methods", () => {
    const s = summary({
      orders: [order("split")],
      posPayments: [
        { order_id: "split", amount: 40_000, payment_method: "cash", created_at: at(10) },
        { order_id: "split", amount: 60_000, payment_method: "mtn_momo", created_at: at(10) },
      ],
    });
    expect(s.receivedByMethod).toEqual([{ method: "mtn_momo", amount: 60_000 }, { method: "cash", amount: 40_000 }]);
  });

  it("counts an eGift Card as money when bought and as a sale when used", () => {
    const s = summary({
      orders: [order("used", { total: 20_000 })],
      voucherUses: [{ order_id: "used", amount_used: 50_000 }],
      eGiftCards: [{ amount: 75_000, payment_method: "mtn_momo", created_at: at(1, 10), payment_approved_at: at(2) }],
    });
    expect(s).toMatchObject({ salesTotal: 70_000, received: 95_000, eGiftSold: 75_000 });
  });

  it("counts a card sold at the POS for its branch, and one bought online only for the whole business", () => {
    const d = data({ eGiftCards: [
      { amount: 75_000, payment_method: "cash", created_at: at(2), payment_approved_at: at(2), sold_location_id: "main" },
      { amount: 50_000, payment_method: "mtn_momo", created_at: at(2), payment_approved_at: at(2) },
    ] });
    expect([null, "main", "second"].map((b) => summary(d, b).eGiftSold)).toEqual([125_000, 75_000, 0]);
  });

  it("uses the cost of the option sold and reports missing costs", () => {
    const costs = costLookup([{ id: "set", cost_price: 40_000 }, { id: "pillow", cost_price: 0 }], [{ id: "king", cost_price: 70_000 }, { id: "single", cost_price: null }]);
    const item = (product_id: string, variant_id: string | null) => ({ order_id: "o", product_id, variant_id, quantity: 1, total: 0 });
    const s = summary({
      orders: [order("o", { total: 300_000 }), online("waiting")],
      items: [item("set", "king"), item("set", "single"), item("pillow", null), { ...item("set", "king"), order_id: "waiting" }],
      expenses: [
        { amount: 10_000, expense_date: "2026-12-01", location_id: null, category: "Rent" }, { amount: 5_000, expense_date: "2026-12-26", location_id: "main", category: "Rent" },
        { amount: 800_000, expense_date: "2026-12-10", location_id: null, category: STOCK_PAYMENT },
        { amount: 99_000, expense_date: "2026-11-30", location_id: null, category: "Rent" },
      ],
    }, null, costs);
    expect(s).toMatchObject({ productCosts: 110_000, missingCosts: 1, grossProfit: 190_000, expenses: 15_000, stockPayments: 800_000, netProfit: 175_000, itemCount: 3 });
  });

  it("keeps the cost a sale had when the cost price changes later", () => {
    const item = { order_id: "o", product_id: "set", variant_id: null, quantity: 2, total: 100_000 };
    const s = summary({ orders: [order("o", { total: 200_000 })], items: [{ ...item, unit_cost: 30_000 }, { ...item, unit_cost: null }] }, null, () => 45_000);
    expect(s.productCosts).toBe(150_000);
  });

  it("filters by branch", () => {
    const d = {
      orders: [order("a"), order("b", { location_id: "second", total: 40_000 })],
      eGiftCards: [{ amount: 75_000, payment_method: "cash", created_at: at(2), payment_approved_at: null }],
      expenses: [{ amount: 10_000, expense_date: "2026-12-05", location_id: null, category: "Rent" }, { amount: 3_000, expense_date: "2026-12-05", location_id: "second", category: "Rent" }],
    };
    expect(summary(d, "second")).toMatchObject({ salesTotal: 40_000, received: 40_000, expenses: 3_000, eGiftSold: 0 });
  });
});

describe("stock", () => {
  const product = (id: string, p = {}) => ({ id, name: id, price: 50_000, cost_price: 40_000, low_stock_threshold: 1, category_id: "c", is_active: true, category: "Bedding", ...p });
  const variant = (id: string, price: number | null, cost: number | null) => ({ id, product_id: "Set", variant_name: id, price_override: price, cost_price: cost, is_active: true });
  const catalog: Catalog = {
    products: [product("Set"), product("Lamp", { cost_price: 0 }), product("Old", { is_active: false, cost_price: 0 })],
    variants: [variant("Single", null, 30_000), variant("King", 110_000, 70_000)],
    productStock: [{ product_id: "Set", location_id: "main", quantity: 99 }, { product_id: "Lamp", location_id: "main", quantity: 2 }, { product_id: "Lamp", location_id: "closed", quantity: 5 }],
    variantStock: [{ variant_id: "Single", location_id: "main", quantity: 1 }, { variant_id: "King", location_id: "main", quantity: 10 }],
  };
  const rows = stockRows(catalog, new Set(["main"]));

  it("values every option at its own price and cost", () => {
    const set = stockByProduct(rows).find((p) => p.product.id === "Set");
    expect(set).toMatchObject({ quantity: 11, value: 1_150_000, cost: 730_000 });
  });

  it("finds options that run out soon, and products without a cost", () => {
    const sold = (variant_id: string | null, product_id: string, quantity: number) => ({ order_id: "o", product_id, variant_id, quantity, total: 0 });
    expect(runningOut(rows, [sold("Single", "Set", 6), sold("King", "Set", 6), sold(null, "Lamp", 2)]))
      .toEqual([{ name: "Set, Single", quantity: 1, sold: 6, daysLeft: 5 }]);
    expect(productsWithoutCost(catalog).map((p) => p.id)).toEqual(["Lamp"]);
  });
});

describe("report helpers", () => {
  it("keeps every column in the CSV", () => {
    expect(toCSV([{ section: "Trend", sales: 5 }, { section: "Payment", amount: 9000 }])).toBe("section,sales,amount\nTrend,5,\nPayment,,9000");
  });

  it("compares this month with the same days of last month", () => {
    const previous = comparisonRange("thisMonth", { from: new Date(2026, 11, 1), to: new Date(2026, 11, 26, 23, 59, 59, 999) });
    expect(previous).toEqual({ from: new Date(2026, 10, 1), to: new Date(2026, 10, 26, 23, 59, 59, 999) });
    const march = comparisonRange("thisMonth", { from: new Date(2026, 2, 1), to: new Date(2026, 2, 31, 23, 59, 59, 999) });
    expect(march.to).toEqual(new Date(2026, 1, 28, 23, 59, 59, 999));
    const week = { from: new Date(2026, 11, 20), to: new Date(2026, 11, 26, 23, 59, 59, 999) };
    expect(comparisonRange("last7", week)).toEqual(previousRange(week));
  });
});
