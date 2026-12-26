import { beforeEach, describe, expect, it } from "vitest";
import { cashSuggestions, kigaliDayStart, loadDraft, paymentsLabel, saveDraft, splitPayments, type PosDraft } from "./pos";

describe("pos helpers", () => {
  beforeEach(() => sessionStorage.clear());

  it("suggests round notes above the total", () => {
    expect(cashSuggestions(283000)).toEqual([285000, 290000, 300000]);
    expect(cashSuggestions(18500)).toEqual([19000, 20000, 50000]);
    expect(cashSuggestions(0)).toEqual([]);
  });

  it("adds up split payments and never puts a reference on cash", () => {
    expect(splitPayments({ cash: "300", mtn_momo: "500" }, 1000, " MP1 ")).toEqual({
      payments: [{ method: "cash", amount: 300, reference: null }, { method: "mtn_momo", amount: 500, reference: "MP1" }],
      remaining: 200,
    });
    expect(splitPayments({ cash: "1200" }, 1000, "").remaining).toBe(-200);
  });

  it("labels payments", () => {
    expect(paymentsLabel([{ method: "cash", amount: 5 }])).toBe("Cash");
    expect(paymentsLabel([{ method: "cash", amount: 3000 }, { method: "card", amount: 7000 }])).toBe("Cash 3,000 + Card 7,000");
  });

  it("starts the day at midnight in Kigali", () => {
    expect(kigaliDayStart(Date.parse("2026-12-26T22:30:00Z")).toISOString()).toBe("2026-12-26T22:00:00.000Z");
    expect(kigaliDayStart(Date.parse("2026-12-26T21:59:00Z")).toISOString()).toBe("2026-12-25T22:00:00.000Z");
  });

  it("keeps one open sale per seller and forgets an empty one", () => {
    const draft = { cart: [{ product_id: "p" }] } as unknown as PosDraft;
    saveDraft("a", draft);
    expect(loadDraft("a")?.cart).toHaveLength(1);
    expect(loadDraft("b")).toBeNull();
    saveDraft("a", { ...draft, cart: [] });
    expect(loadDraft("a")).toBeNull();
  });
});
