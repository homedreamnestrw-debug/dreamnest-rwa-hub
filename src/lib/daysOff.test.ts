import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { alsoOff, datesText, dayCount, daysInYear, type DaysOff } from "./daysOff";

const off = (start_date: string, end_date: string, d: Partial<DaysOff> = {}): DaysOff => ({
  id: start_date, user_id: "a", person: "Staff A", start_date, end_date, note: null, status: "approved", created_at: "", ...d,
});

describe("days off", () => {
  it("counts the first and the last day", () => {
    expect(dayCount(off("2027-01-04", "2027-01-04"))).toBe(1);
    expect(dayCount(off("2027-01-04", "2027-01-08"))).toBe(5);
  });

  it("writes one day and a period", () => {
    expect(datesText(off("2027-01-04", "2027-01-04"))).toBe("Mon 4 Jan");
    expect(datesText(off("2027-01-04", "2027-01-08"))).toBe("Mon 4 Jan to Fri 8 Jan");
  });

  it("adds up only approved days inside the year", () => {
    const rows = [off("2026-12-30", "2027-01-02"), off("2027-03-01", "2027-03-01"), off("2027-04-01", "2027-04-09", { status: "pending" })];
    expect([daysInYear(rows, "2026"), daysInYear(rows, "2027"), daysInYear(rows, "2028")]).toEqual([2, 3, 0]);
  });

  it("names colleagues who are off in the same days", () => {
    const b = { user_id: "b", person: "Staff B" };
    const all = [off("2027-01-06", "2027-01-10", b), off("2027-01-08", "2027-01-08", b), off("2027-01-05", "2027-01-05", { ...b, person: "C", status: "refused" })];
    expect(alsoOff(off("2027-01-04", "2027-01-08", { status: "pending" }), all)).toEqual(["Staff B"]);
  });
});
