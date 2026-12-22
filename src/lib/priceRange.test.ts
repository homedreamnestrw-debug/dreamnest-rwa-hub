import { describe, it, expect } from "vitest";
import { formatPriceRange, priceRange, variantsMatching } from "./priceRange";

const v = (Size: string, price_override: number | null, is_active = true) => ({
  attributes: { Size, Color: "Grey" }, price_override, is_active,
});

describe("priceRange", () => {
  it("covers the variant prices when the product's own price is 0", () => {
    const r = priceRange(0, [v("Large", 25000), v("Medium", 18000), v("Small", 10000)]);
    expect(r).toEqual({ min: 10000, max: 25000 });
    expect(formatPriceRange(r)).toBe("Rwf 10,000 – 25,000");
  });
  it("uses the product price for variants without their own", () => {
    expect(priceRange(12000, [v("Large", 25000), v("Small", null)])).toEqual({ min: 12000, max: 25000 });
  });
  it("skips unpriced and inactive variants", () => {
    expect(priceRange(0, [v("Large", 25000), v("Medium", null), v("Small", 5000, false)])).toEqual({ min: 25000, max: 25000 });
  });
  it("falls back to the product price without variants", () => {
    expect(formatPriceRange(priceRange(8000, []))).toBe("Rwf 8,000");
    expect(formatPriceRange(priceRange(8000, undefined))).toBe("Rwf 8,000");
  });
});

describe("variantsMatching", () => {
  const all = [v("Large", 25000), v("Medium", 18000)];
  it("narrows by the options picked so far", () => {
    expect(priceRange(0, variantsMatching(all, { Size: "Medium" }))).toEqual({ min: 18000, max: 18000 });
    expect(variantsMatching(all, {})).toHaveLength(2);
  });
});
