import { describe, expect, it } from "vitest";
import { canReturn, returnText, returnValue, splitReturn, type ReturnOrder } from "./returns";

const order = (o: Partial<ReturnOrder> = {}): ReturnOrder => ({
  id: "o", order_number: 1, channel: "online", status: "delivered", payment_status: "paid", payment_approved: true, payment_method: "mtn_momo",
  delivery_method: "ship", total: 113_000, delivery_fee: 5_000, guest_name: null, guest_phone: null, credit_payments: [], ...o,
});
const items = [{ id: "set", name: "Set", quantity: 2, total: 100_000 }, { id: "pillow", name: "Pillow", quantity: 2, total: 20_000 }];

describe("returns", () => {
  it("shares a discount over the goods, and adds delivery only when everything is back", () => {
    expect(returnValue(order(), 0, items, { set: 1 })).toEqual({ value: 45_000, max: 45_000 });
    expect(returnValue(order(), 0, items, { set: 2, pillow: 2 })).toEqual({ value: 108_000, max: 113_000 });
    expect(returnValue(order(), 0, items, {})).toEqual({ value: 0, max: 0 });
  });

  it("takes off the debt first, then money, then the eGift Card", () => {
    const credit = order({ payment_status: "partial", total: 100_000, credit_payments: [{ amount: 30_000 }] });
    expect(splitReturn(credit, 50_000)).toEqual({ debt: 50_000, money: 0, card: 0 });
    expect(splitReturn(credit, 100_000)).toEqual({ debt: 70_000, money: 30_000, card: 0 });
    expect(splitReturn(order({ total: 35_000 }), 50_000)).toEqual({ debt: 0, money: 35_000, card: 15_000 });
  });

  it("is only for goods that left the shop", () => {
    expect([{}, { status: "processing" }, { status: "cancelled" }, { payment_status: "refunded" }, { channel: "in_store", status: "pending" }].map((o) => canReturn(order(o))))
      .toEqual([true, false, false, false, true]);
  });

  it("tells the customer what they got", () => {
    expect(returnText(items, { set: 1 }, { debt: 0, money: 45_000, card: 0 }, "cash")).toBe("1 × Set\n\nGiven back: Rwf 45,000 (Cash)");
  });
});
