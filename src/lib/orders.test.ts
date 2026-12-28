import { describe, expect, it } from "vitest";
import { customerName, customerPhone } from "./orderCustomer";
import { paymentText, stageOf, type ActiveOrder } from "./orders";

const order = (o: Partial<ActiveOrder>): ActiveOrder => ({
  id: "o", order_number: 1, channel: "online", status: "processing", payment_status: "paid", payment_approved: true, payment_method: "mtn_momo",
  delivery_method: "ship", total: 100, guest_name: null, guest_phone: null, credit_payments: [], ...o,
});
const cash = { payment_method: "cash", payment_status: "unpaid" };

describe("orders", () => {
  it("puts each order at the step somebody has to do next", () => {
    const stages = (rows: Partial<ActiveOrder>[]) => rows.map((o) => stageOf(order(o)));
    expect(stages([{ status: "pending", payment_approved: false, payment_status: "unpaid" }, { ...cash, status: "shipped", payment_approved: false }])).toEqual(["check", "check"]);
    expect(stages([{}, cash, { status: "shipped" }, { ...cash, status: "delivered" }])).toEqual(["send", "send", "way", "way"]);
    expect(stages([{ status: "delivered" }, { status: "cancelled" }, { payment_status: "refunded" }, { channel: "in_store", status: "pending", payment_status: "unpaid" }]))
      .toEqual(["done", "cancelled", "cancelled", "shop"]);
  });

  it("says how the money stands", () => {
    expect([{}, cash, { ...cash, status: "delivered" }, { payment_approved: false, payment_status: "unpaid" }, { channel: "in_store", payment_status: "unpaid", payment_method: null }]
      .map((o) => paymentText(order(o)).text)).toEqual(["Paid", "Cash on delivery", "Delivered, not paid", "MTN MoMo, not checked", "On credit"]);
  });

  it("uses what was typed for the order before the account", () => {
    const account = { full_name: "Account", phone: "1" };
    expect([customerName(order({ guest_name: "Friend", account })), customerPhone(order({ account }))]).toEqual(["Friend", "1"]);
  });
});
