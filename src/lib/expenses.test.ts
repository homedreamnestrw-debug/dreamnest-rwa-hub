import { describe, expect, it } from "vitest";
import { budgetRows, byCategory, isOneMonth, matches, STOCK_PAYMENT, total, type Expense } from "./expenses";

const expense = (e: Partial<Expense>): Expense => ({
  id: "1", category: "Transport", amount: 8000, description: "Moto delivery", expense_date: "2026-12-28", receipt_url: null, receipt_drive_file_id: null,
  created_by: null, location_id: null, payment_method: "cash", paid_to: "Rider", created_at: "", updated_at: "",
  currency: null, foreign_amount: null, own_rate: null, shipment_id: null, shipment_part: null, ...e,
});
const rows = [
  expense({}), expense({ category: "Rent", amount: 600_000 }), expense({ amount: 2000 }), expense({ category: STOCK_PAYMENT, amount: 812_000 }),
];

describe("expenses", () => {
  it("keeps stock payments out of the running costs", () => {
    expect(byCategory(rows)).toEqual([{ category: "Rent", amount: 600_000 }, { category: "Transport", amount: 10_000 }]);
    expect(total(rows)).toBe(1_422_000);
  });

  it("finds by words, person and amount", () => {
    const e = expense({});
    for (const text of ["moto", "RIDER", "transport", "8,000", ""]) expect(matches(e, "all", "all", text)).toBe(true);
    expect(matches(e, "all", "all", "rent")).toBe(false);
    expect(matches(e, "all", "Rent", "")).toBe(false);
  });

  it("filters by receipt, cash and stock", () => {
    const paid = expense({ receipt_url: "https://x", payment_method: null });
    expect([matches(paid, "no-receipt", "all", ""), matches(paid, "cash", "all", ""), matches(paid, "stock", "all", "")]).toEqual([false, false, false]);
    expect([matches(rows[0], "no-receipt", "all", ""), matches(rows[0], "cash", "all", ""), matches(rows[3], "stock", "all", "")]).toEqual([true, true, true]);
  });

  it("compares budgets only with one month from the 1st", () => {
    const end = (y: number, m: number, d: number) => new Date(y, m, d, 23, 59, 59, 999);
    expect(isOneMonth({ from: new Date(2026, 11, 1), to: end(2026, 11, 28) })).toBe(true);
    expect(isOneMonth({ from: new Date(2026, 10, 1), to: end(2026, 10, 30) })).toBe(true);
    expect(isOneMonth({ from: new Date(2026, 11, 22), to: end(2026, 11, 28) })).toBe(false);
    expect(isOneMonth({ from: new Date(2026, 0, 1), to: end(2026, 11, 28) })).toBe(false);
  });

  it("lists spending without a budget and budgets without spending", () => {
    expect(budgetRows([{ category: "Rent", amount: 5 }], { Marketing: 9 })).toEqual([
      { category: "Rent", spent: 5, budget: null }, { category: "Marketing", spent: 0, budget: 9 },
    ]);
  });
});
