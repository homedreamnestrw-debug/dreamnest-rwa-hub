import { describe, expect, it } from "vitest";
import { COLOR_OPTIONS, STYLE_VARIANTS } from "./brandTokens";
import { contrast, frameColors } from "./frameColors";
import { isLuxuryFrame } from "./luxuryFrameLayout";

const frames = STYLE_VARIANTS.map((s) => s.key).filter((key) => !isLuxuryFrame(key));

describe("colour shade", () => {
  it.each(frames)("changes how %s looks with every shade", (style) => {
    const looks = COLOR_OPTIONS.map(({ key }) => {
      const { ink, ground } = frameColors(style, key);
      return `${ink} on ${ground}`;
    });
    expect(new Set(looks).size).toBe(COLOR_OPTIONS.length);
  });

  it.each(frames)("keeps the name readable on %s", (style) => {
    for (const { key } of COLOR_OPTIONS) {
      const { photoFills, ink, ground, dark } = frameColors(style, key);
      expect(contrast(ink, photoFills ? (dark ? "#000000" : "#FFFFFF") : ground), key).toBeGreaterThan(2.9);
    }
  });
});
