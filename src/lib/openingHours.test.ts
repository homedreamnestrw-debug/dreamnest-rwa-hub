import { describe, expect, it } from "vitest";
import { deliveryFeeFor, leftForFreeDelivery } from "./delivery";
import { closedSoon, hoursLines, hoursProblem, isOpen, USUAL_HOURS, type OpeningHours } from "./openingHours";
import { payDetails } from "./payment";

const hours: OpeningHours = { ...USUAL_HOURS, closed: [{ date: "2027-01-01", note: "New Year" }] };

describe("opening hours", () => {
  it("joins days with the same hours", () => {
    expect(hoursLines(hours)).toEqual([{ days: "Monday to Saturday", hours: "9:00 to 19:00" }, { days: "Sunday", hours: "Closed" }]);
    expect(hoursLines({ week: Array(7).fill(["08:30", "20:00"]), closed: [] })).toEqual([{ days: "Every day", hours: "8:30 to 20:00" }]);
  });
  it("knows whether the shop is open in Kigali, two hours ahead of UTC", () => {
    expect(isOpen(hours, new Date("2026-12-28T07:00:00Z"))).toBe(true);
    expect(isOpen(hours, new Date("2026-12-28T06:59:00Z"))).toBe(false);
    expect(isOpen(hours, new Date("2026-12-28T17:00:00Z"))).toBe(false);
    expect(isOpen(hours, new Date("2026-12-27T10:00:00Z"))).toBe(false);
    expect(isOpen(hours, new Date("2027-01-01T10:00:00Z"))).toBe(false);
  });
  it("warns about closed days for two weeks before, until the day itself", () => {
    expect(closedSoon(hours, new Date("2026-12-28T10:00:00Z"))).toEqual([expect.stringMatching(/^Closed on Friday,? 1 January \(New Year\)$/)]);
    expect(closedSoon(hours, new Date("2026-12-10T10:00:00Z"))).toEqual([]);
    expect(closedSoon(hours, new Date("2027-01-02T10:00:00Z"))).toEqual([]);
  });
  it("finds mistakes", () => {
    expect(hoursProblem(hours)).toBeNull();
    expect(hoursProblem({ week: [["19:00", "09:00"], null, null, null, null, null, null], closed: [] })).toContain("Monday");
    expect(hoursProblem({ week: Array(7).fill(null), closed: [] })).toContain("at least one day");
    expect(hoursProblem({ ...hours, closed: [{ date: "", note: "" }] })).toContain("date");
  });
});

describe("delivery", () => {
  const s = { delivery_fee: 2000, free_delivery_from: 50000 };
  it("is free from the chosen amount", () => {
    expect([49999, 50000].map((n) => deliveryFeeFor(n, s))).toEqual([2000, 0]);
    expect(deliveryFeeFor(90000, { delivery_fee: 2000, free_delivery_from: null })).toBe(2000);
    expect([leftForFreeDelivery(48000, s), leftForFreeDelivery(50000, s), leftForFreeDelivery(1000, { delivery_fee: 0, free_delivery_from: 50000 })]).toEqual([2000, null, null]);
  });
});

it("pay code from the settings, or the first one before the database update", () => {
  expect(payDetails({}).ussd).toBe("*182*8*1*23001518#");
  expect(payDetails({ pay_code: "999888", pay_code_name: "Shop" })).toEqual({ ussd: "*182*8*1*999888#", name: "Shop" });
});
