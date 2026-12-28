import { describe, expect, it } from "vitest";
import { customerKey } from "./credit";
import { coversCredit, EVERYONE, limitFor, needsAdmin, whyAsk, type CreditRequest } from "./creditLimit";

describe("credit limits", () => {
  it("uses the customer's own limit before the usual one", () => {
    const limits = new Map([[EVERYONE, 100], ["a", 0]]);
    expect([limitFor(limits, "a"), limitFor(limits, "b"), limitFor(new Map(), "b")]).toEqual([0, 100, null]);
  });

  it("asks an admin when late or over the limit, never for a sale that is paid at once", () => {
    const c = { owed: 150_000, days_late: 0, max_owed: 200_000 };
    expect(needsAdmin(c, 50_000)).toBe(false);
    expect(needsAdmin(c, 50_001)).toBe(true);
    expect(needsAdmin({ ...c, max_owed: null }, 9e9)).toBe(false);
    expect(needsAdmin({ ...c, max_owed: null, days_late: 1 }, 1)).toBe(true);
    expect(needsAdmin({ ...c, days_late: 1 }, 0)).toBe(false);
    expect(whyAsk({ ...c, days_late: 18 }, 85_000)).toBe("35,000 over the limit, and 18 days late");
    expect(whyAsk({ ...c, max_owed: null, days_late: 1 }, 1)).toBe("1 day late");
  });

  it("lets an approval count only for what was asked", () => {
    const r = { customer_key: "k", location_id: "l", amount: 500, due: "2027-01-10" } as CreditRequest;
    expect(coversCredit(r, "k", "l", 400, "2027-01-10")).toBe(true);
    expect(coversCredit(r, "k", "l", 501, "2027-01-10")).toBe(false);
    expect(coversCredit(r, "k", "l", 400, "2027-02-10")).toBe(false);
    expect(coversCredit({ ...r, decided_at: new Date(Date.now() - 3600_000).toISOString() }, "k", "l", 400, "2027-01-10")).toBe(true);
    expect(coversCredit({ ...r, decided_at: new Date(Date.now() - 25 * 3600_000).toISOString() }, "k", "l", 400, "2027-01-10")).toBe(false);
    expect(coversCredit(r, "x", "l", 400, "2027-01-10")).toBe(false);
  });

  it("knows a customer by phone first", () => {
    expect(customerKey("id", "078 000 0001", null)).toBe("250780000001");
    expect(customerKey("id", null, "+250780000001")).toBe("250780000001");
    expect(customerKey("id", "12")).toBe("id");
    expect(customerKey(null, "12")).toBe("12");
    expect(customerKey(null, null)).toBeNull();
  });
});
