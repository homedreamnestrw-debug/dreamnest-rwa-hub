import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { coversSale, isOverLimit, percentBelow, type DiscountRequest } from "./discountLimit";

describe("discount limit", () => {
  it("allows a sale up to the limit, on the whole sale", () => {
    expect(isOverLimit(1000, 900, 10)).toBe(false);
    expect(isOverLimit(1000, 899, 10)).toBe(true);
    expect(isOverLimit(1000, 1, null)).toBe(false);
    expect(isOverLimit(1000, 1000, 0)).toBe(false);
    expect(isOverLimit(1000, 999, 0)).toBe(true);
  });

  it("does not refuse a rounded percent discount", () => {
    for (const total of [999, 1005, 12345]) expect(isOverLimit(total, total - Math.round(total * 0.1), 10)).toBe(false);
  });

  it("shows how far below the normal price a sale is", () => {
    expect([percentBelow(1000, 820), percentBelow(1000, 1200), percentBelow(0, 0)]).toEqual([18, 0, 0]);
  });

  it("matches an approval only to the same items, branch and amount", () => {
    const a = { product_id: "a", variant_id: null, quantity: 1 }, b = { product_id: "b", variant_id: "v", quantity: 2 };
    const request = { location_id: "main", net_total: 700, items: [a, b] } as DiscountRequest;
    expect(coversSale(request, "main", [b, a], 700)).toBe(true);
    expect(coversSale(request, "main", [b, a], 699)).toBe(false);
    expect(coversSale(request, "home", [b, a], 700)).toBe(false);
    expect(coversSale(request, "main", [{ ...a, quantity: 2 }, b], 700)).toBe(false);
  });
});
