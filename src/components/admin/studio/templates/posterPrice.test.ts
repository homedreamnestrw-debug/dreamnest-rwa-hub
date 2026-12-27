import { describe, expect, it } from "vitest";
import { posterPricing } from "./posterPrice";

describe("price of a post", () => {
  it("is the website price, with RWF only in the caption", () => {
    expect(posterPricing([{ price: 25000 }])).toMatchObject({ poster: "25,000", caption: "RWF 25,000", was: null, pct: 0 });
  });

  it("starts from the cheapest option and never shows an option priced 0", () => {
    const p = posterPricing([{ price: 0 }, { price: 89000 }, { price: 65000 }]);
    expect(p).toMatchObject({ poster: "From 65,000", caption: "From RWF 65,000", now: 65000 });
    expect(posterPricing([{ price: 65000 }, { price: 89000 }], { language: "fr" }).poster).toBe("Dès 65,000");
  });

  it("has no price at all when nothing is priced", () => {
    expect(posterPricing([{ price: 0 }])).toMatchObject({ poster: "", caption: "" });
    expect(posterPricing([])).toMatchObject({ poster: "", caption: "" });
  });

  it("lets typed text win on the poster and in the caption", () => {
    expect(posterPricing([{ price: 18000 }], { typed: "15k" })).toMatchObject({ poster: "15k", caption: "RWF 15k" });
    expect(posterPricing([{ price: 18000 }], { typed: "Special 15K" }).caption).toBe("Special 15K");
    expect(posterPricing([{ price: 18000 }], { typed: "" })).toMatchObject({ poster: "", caption: "" });
  });

  it("uses the website's own discount for a sale, not a second one on top", () => {
    const p = posterPricing([{ price: 18000, compareAt: 22000 }], { sale: true, studioPct: 10 });
    expect(p).toMatchObject({ now: 18000, was: 22000, pct: 18, upTo: false });
    expect(posterPricing([{ price: 18000, compareAt: 22000 }])).toMatchObject({ was: null, pct: 0, websitePct: 18 });
  });

  it("falls back to the discount typed in the Studio", () => {
    expect(posterPricing([{ price: 10000 }], { sale: true, studioPct: 10 })).toMatchObject({
      poster: "9,000", was: 10000, pct: 10, websitePct: 0,
    });
  });

  it("says up to, without an old price, when options have different discounts", () => {
    const p = posterPricing([{ price: 8000, compareAt: 10000 }, { price: 20000 }], { sale: true });
    expect(p).toMatchObject({ poster: "From 8,000", pct: 20, upTo: true, was: null });
  });
});
