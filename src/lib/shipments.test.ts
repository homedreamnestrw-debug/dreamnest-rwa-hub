import { describe, expect, it } from "vitest";
import type { SupplierOrder } from "./purchasing";
import { costRate, isLate, nextStep, orderAmount, parseDecimal, reached, supplierBalance, type Shipment, type StepKey } from "./shipments";

const ship = (...steps: StepKey[]) => ({ expected_arrival: "2027-01-10", shipment_steps: steps.map((step) => ({ step, happened_on: "2027-01-01" })) }) as Pick<Shipment, "shipment_steps" | "expected_arrival">;
const order = (currency: string, price: number, quantity: number, tax = 0) =>
  ({ currency, tax, total: 1000, status: "sent", purchase_order_items: [{ quantity, unit_price: currency === "RWF" ? null : price }] }) as unknown as SupplierOrder;

describe("shipments", () => {
  it("reads prices the way people type them", () => {
    expect(["12,560", "12 560.50", "12,5", "1,234,567.8", "28.5", ".5", "7."].map(parseDecimal)).toEqual([12560, 12560.5, 12.5, 1234567.8, 28.5, 0.5, 7]);
    expect(["", "abc", "1.2.3", "1,2,3", "-4"].map(parseDecimal)).toEqual([null, null, null, null, null]);
  });
  it("goes on from the furthest status, also when one was skipped", () => {
    expect(reached(ship())).toBe(-1);
    expect(nextStep(ship())?.key).toBe("ordered");
    expect(nextStep(ship("ordered", "loaded"))?.key).toBe("departed");
    expect(nextStep(ship("in_stock"))).toBeNull();
  });
  it("is late only until it arrives", () => {
    expect(isLate(ship("departed"), "2027-01-11")).toBe(true);
    expect(isLate(ship("departed"), "2027-01-10")).toBe(false);
    expect(isLate(ship("arrived"), "2027-02-01")).toBe(false);
  });
  it("adds up what is ordered and paid in each currency", () => {
    expect(orderAmount(order("CNY", 28.5, 100))).toBe(2850);
    expect(orderAmount(order("USD", 10, 10, 1))).toBe(118);
    const paid = (currency: "RWF" | "CNY", amount: number, foreign_amount: number | null, shipment_part = "supplier") => ({ currency, amount, foreign_amount, shipment_part }) as never;
    expect(supplierBalance([order("CNY", 28.5, 100), order("RWF", 0, 1)], [paid("CNY", 400000, 2000), paid("CNY", 1, 99, "source")])).toEqual([
      { currency: "RWF", ordered: 1000, paid: 0 }, { currency: "CNY", ordered: 2850, paid: 2000 }]);
  });
  it("works out the real rate from both amounts", () => {
    expect(costRate({ amount: 2600000, foreign_amount: 12500 })).toBe(208);
    expect(costRate({ amount: 5, foreign_amount: null })).toBeNull();
  });
});
