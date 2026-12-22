import { describe, expect, it } from "vitest";
import { luxuryFrameLayout, luxuryPriceText, parseCategoryStrip, posterAddress, restoreTemplatePositions } from "./luxuryFrameLayout";

describe("switching Creative Studio templates", () => {
  it("keeps edited product details when switching to a new template", () => {
    const history = { positions: { productName: { x: 50, y: 600 } },
      texts: { productName: "Egyptian Cotton", description: "King size, 400 thread count", featureBar_0: "100% Cotton" } };
    const next = restoreTemplatePositions(history, undefined);
    expect(next.texts).toEqual({ productName: "Egyptian Cotton", description: "King size, 400 thread count", featureBar_0: "100% Cotton" });
    expect(next.positions).toEqual({});
  });
  it("restores a template's saved positions without replacing shared text", () => {
    const history = { positions: {}, texts: { productName: "Premium Towels" } };
    const next = restoreTemplatePositions(history, { productName: { x: 55, y: 130 } });
    expect(next.positions).toEqual({ productName: { x: 55, y: 130 } });
    expect(next.texts.productName).toBe("Premium Towels");
  });
});

describe("luxury poster price", () => {
  it("shows the product amount without the RWF prefix", () => {
    expect(luxuryPriceText(10000, false, 0)).toBe("10,000");
  });
  it("keeps manually typed shorthand instead of converting it to a number", () => {
    expect(luxuryPriceText(10000, false, 0, "10k")).toBe("10k");
  });
  it("uses the sale amount until custom text is entered", () => {
    expect(luxuryPriceText(10000, true, 10)).toBe("9,000");
    expect(luxuryPriceText(10000, true, 10, "Special 8K")).toBe("Special 8K");
  });
  it("allows clearing the poster price", () => {
    expect(luxuryPriceText(10000, false, 0, "")).toBe("");
  });
});

describe("poster photo layout", () => {
  it.each([[1080, 1080], [1080, 1440], [1080, 1920], [800, 800], [1200, 630]])(
    "keeps the photo frame centred, above the gold wave and clear of the header at %sx%s", (w, h) => {
      for (const description of [true, false]) for (const features of [true, false]) {
        const layout = luxuryFrameLayout(w, h, description, features);
        expect(layout.frame.x * 2 + layout.frame.w).toBeCloseTo(w);
        expect(layout.frame.y).toBeGreaterThan(layout.titleY + layout.titleH - 0.001);
        expect(layout.frame.h).toBeGreaterThan(h * 0.3);
        expect(layout.featureY + layout.featureH).toBeLessThan(layout.waveY);
        expect(layout.bar.y + layout.bar.h).toBeLessThanOrEqual(h);
      }
    });
});

describe("poster address", () => {
  it("drops the city and country so posters show the street address", () => {
    expect(posterAddress("Kigali City Tower, KN 81 St, Kigali, Rwanda")).toBe("Kigali City Tower, KN 81 St");
    expect(posterAddress("Kigali City Tower, KN 81 St, Kigali")).toBe("Kigali City Tower, KN 81 St");
  });
  it("keeps an address that is already short", () => {
    expect(posterAddress("Kigali City Tower, KN 81 St")).toBe("Kigali City Tower, KN 81 St");
  });
});

describe("category strip", () => {
  it("reads the label before the colon and the items between bars", () => {
    expect(parseCategoryStrip("More Available: Duvet | Bedsheet |  Towels ")).toEqual({
      label: "More Available", items: ["Duvet", "Bedsheet", "Towels"] });
  });
  it("adds the More Available label to an older list without one", () => {
    expect(parseCategoryStrip("Duvet | Bedsheet")).toEqual({ label: "More Available", items: ["Duvet", "Bedsheet"] });
  });
});
