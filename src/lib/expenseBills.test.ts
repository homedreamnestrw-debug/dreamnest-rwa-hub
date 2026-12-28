import { describe, expect, it } from "vitest";
import { firstDue, paymentName } from "./expenseBills";

describe("regular bills", () => {
  it("names a payment after its due day", () => {
    expect(paymentName({ name: "Shop rent", repeats: "monthly" }, "2027-01-05")).toBe("Shop rent, January 2027");
    expect(paymentName({ name: "Cleaner", repeats: "weekly" }, "2027-01-05")).toBe("Cleaner, 5 January 2027");
    expect(paymentName({ name: "Licence", repeats: "yearly" }, "2027-01-31")).toBe("Licence, 2027");
  });

  it("keeps the 31st after a short month, until the day or rhythm is changed", () => {
    const bill = { first_due: "2027-01-31", next_due: "2027-02-28", repeats: "monthly" } as const;
    expect(firstDue(bill, "2027-02-28", "monthly")).toBe("2027-01-31");
    expect(firstDue(bill, "2027-02-27", "monthly")).toBe("2027-02-27");
    expect(firstDue(bill, "2027-02-28", "quarterly")).toBe("2027-02-28");
    expect(firstDue(null, "2027-02-28", "monthly")).toBe("2027-02-28");
  });
});
