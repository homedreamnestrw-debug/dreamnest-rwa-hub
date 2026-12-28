import { describe, expect, it } from "vitest";
import { daySummary, lateCredit, lowStock, ordersToSend, paymentsToApprove, type OpenOrder } from "./dayBoard";
import { EMPTY_SALES, type SaleOrder, type StockRow } from "./salesReport";

const now = new Date(2026, 11, 26, 15);
const at = (day: number, hour = 12, month = 11) => new Date(2026, month, day, hour).toISOString();

const open = (id: string, o: Partial<OpenOrder> = {}): OpenOrder => ({
  id, order_number: 1, created_at: at(26), channel: "online", status: "processing", payment_status: "paid", payment_approved: true, payment_method: "mtn_momo",
  total: 50_000, location_id: "main", guest_name: null, guest_phone: null, shipping_city: null, shipping_address: null,
  delivery_method: "ship", credit_payments: [], ...o,
});
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe("open orders", () => {
  it("sends paid online orders only, oldest first, and never a credit sale from the counter", () => {
    const orders = [
      open("new"), open("old", { created_at: at(2, 12, 10) }),
      open("unpaid", { status: "pending", payment_status: "unpaid", payment_approved: false }),
      open("counter credit", { channel: "in_store", status: "pending", payment_status: "unpaid" }),
      open("cash on delivery", { payment_status: "unpaid", payment_method: "cash", created_at: at(25) }), open("sent", { status: "shipped" }), open("refunded", { payment_status: "refunded" }),
    ];
    expect(ids(ordersToSend(orders))).toEqual(["old", "cash on delivery", "new"]);
    expect(ids(paymentsToApprove(orders))).toEqual(["unpaid"]);
  });

  it("lists credit sales older than 30 days that still have money open", () => {
    const credit = { channel: "in_store", payment_status: "partial", created_at: at(1, 12, 10) };
    expect(ids(lateCredit([
      open("late", { ...credit, credit_payments: [{ amount: 20_000 }] }), open("settled", { ...credit, credit_payments: [{ amount: 50_000 }] }),
      open("recent", { ...credit, created_at: at(20) }),
      open("cash on its way", { status: "shipped", payment_status: "unpaid", payment_method: "cash", created_at: at(1, 12, 10) }),
    ], now))).toEqual(["late"]);
  });
});

it("finds a sold-out size although the product has plenty, using the product's own alert level", () => {
  const row = (variant: string, location_id: string, quantity: number) => ({
    product: { id: "sheet", name: "Sheet", low_stock_threshold: 3 }, variant: { id: variant, variant_name: variant }, location_id, quantity, value: 0, cost: 0,
  }) as StockRow;
  expect(lowStock([row("King", "a", 0), row("Queen", "a", 2), row("Queen", "b", 2), row("Twin", "a", 3), row("Double", "a", 40)]))
    .toEqual([{ name: "Sheet, King", quantity: 0 }, { name: "Sheet, Twin", quantity: 3 }]);
});

it("compares today with the same day last week up to the same time", () => {
  const sale = (id: string, created_at: string, total: number, o: Partial<SaleOrder> = {}): SaleOrder => ({
    id, created_at, channel: "in_store", status: "delivered", payment_status: "paid", payment_approved: false, payment_approved_at: null,
    payment_method: "cash", total, tax_amount: 0, location_id: "main", ...o,
  });
  const day = daySummary({ ...EMPTY_SALES, orders: [
    sale("today", at(26, 9), 100), sale("online today", at(26, 10), 40, { channel: "online" }),
    sale("last week", at(19, 9), 70), sale("last week, later", at(19, 18), 500), sale("yesterday", at(25, 23), 30),
  ] }, now, null);
  expect(day.today.salesTotal).toBe(140);
  expect(day.lastWeek.salesTotal).toBe(70);
  expect(day.days.map((d) => d.total)).toEqual([0, 0, 0, 0, 0, 30, 140]);
  expect(day.shops.get("main")).toEqual({ total: 100, count: 1 });
  expect(day.online).toEqual({ total: 40, count: 1 });
});
