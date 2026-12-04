import { describe, expect, it } from "vitest";
import { restoreTemplatePositions } from "./luxuryFrameLayout";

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