import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { checkReceipt } from "./receiptPhoto";

const check = (raw: Record<string, unknown>) => checkReceipt(raw, "2026-12-28", ["Transport", "Supplies"]);

describe("checkReceipt", () => {
  it("keeps clear answers", () => {
    expect(check({ amount: "18,500", currency: "RWF", date: "2026-12-27", shop: " Packaging  shop ", what: "Gift boxes", category: "supplies" }))
      .toEqual({ amount: 18500, date: "2026-12-27", shop: "Packaging shop", what: "Gift boxes", category: "Supplies" });
  });
  it("drops other currencies, impossible days and unknown categories", () => {
    expect(check({ amount: 20, currency: "USD", date: "2026-12-29", category: "Rent" }))
      .toEqual({ amount: null, date: null, shop: null, what: null, category: null });
    expect(check({ amount: null, date: "2026-02-31" })).toMatchObject({ amount: null, date: null });
    expect(check({ amount: -5, date: "2024-12-01" })).toMatchObject({ date: null });
  });
});
