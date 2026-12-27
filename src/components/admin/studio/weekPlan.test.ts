import { describe, expect, it } from "vitest";
import { specialDay, weekSlots } from "./weekPlan";

const days = (...args: Parameters<typeof weekSlots>) => weekSlots(...args).map((s) => s.day.slice(5) + (s.special ? ` ${s.special}` : ""));

describe("weekSlots", () => {
  it("spreads posts over the coming week", () => {
    expect(days("2027-01-10", 3, [])).toEqual(["01-11", "01-13", "01-15"]);
    expect(days("2027-01-10", 7, [])).toHaveLength(7);
  });

  it("keeps a special day and leaves days that already have a post", () => {
    expect(days("2026-12-27", 3, ["2026-12-28"])).toEqual(["12-29", "12-31", "01-01 new_year"]);
    expect(days("2026-12-27", 5, ["2027-01-01"])).not.toContain("01-01 new_year");
  });

  it("proposes no product posts in the week of mourning", () => {
    expect(days("2027-04-05", 5, [])).toEqual(["04-06", "04-07 memorial_day"]);
    expect(days("2027-04-08", 3, [])).toEqual(["04-14", "04-15"]);
  });
});

it("knows the days that move", () => {
  expect(specialDay("2027-05-09")).toBe("mothers_day");
  expect(specialDay("2027-05-16")).toBeNull();
  expect(specialDay("2027-06-20")).toBe("fathers_day");
  expect(specialDay("2027-08-06")).toBe("umuganura");
});
