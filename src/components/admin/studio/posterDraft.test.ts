import { describe, expect, it } from "vitest";
import { planFields, planMoment } from "./postDates";
import { emptyDraft, hasUnsavedWork, restoreDraft } from "./posterDraft";
import { startFrom } from "./savedDraft";

describe("saved posters", () => {
  const poster = { ...emptyDraft(), productId: "p1" };

  it("knows when there is something to lose", () => {
    expect(hasUnsavedWork(emptyDraft())).toBe(false);
    expect(hasUnsavedWork(poster)).toBe(true);
    const opened = startFrom(poster, "post-1");
    expect(hasUnsavedWork(opened)).toBe(false);
    expect(hasUnsavedWork({ ...opened, purpose: "sale" })).toBe(true);
    expect(hasUnsavedWork({ ...opened, language: "rw" })).toBe(true);
    // The same after a refresh.
    expect(hasUnsavedWork(restoreDraft(JSON.parse(JSON.stringify(opened))))).toBe(false);
  });

  it("gives an older poster the newer settings and drops what is not part of it", () => {
    const { overlays } = emptyDraft();
    const back = restoreDraft({ productId: "p1", overlays: { showSale: true }, language: "fr", old: 1 } as never);
    expect(back.overlays).toEqual({ ...overlays, showSale: true });
    expect(back.language).toBe("fr");
    expect(back).not.toHaveProperty("old");
  });

  it("opens a poster made with a removed frame in the standard frame", () => {
    const positions = { logo: { x: 5, y: 5 } };
    const back = restoreDraft({ ...poster, style: "bold_banner", positions, texts: { price: "5,000" } } as never);
    expect(back).toMatchObject({ productId: "p1", style: "emerald_silk", positions: {}, texts: { price: "5,000" } });
    expect(restoreDraft({ ...poster, style: "catalogue", positions })).toMatchObject({ style: "catalogue", positions });
  });
});

it("plans in Kigali time", () => {
  expect(planMoment("2027-01-05", "18:00").toISOString()).toBe("2027-01-05T16:00:00.000Z");
  expect(planFields("2027-01-05T22:30:00Z")).toEqual({ day: "2027-01-06", time: "00:30" });
});
