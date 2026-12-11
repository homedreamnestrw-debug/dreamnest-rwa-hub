import { describe, it, expect, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { buildVariantRows, renameOptionInRows, renameValueInRows, type VariantRow } from "./VariantManager";

const locs = [{ id: "L1" }];
const row = (attrs: Record<string, string>, extra: Partial<VariantRow> = {}): VariantRow => ({
  variant_name: Object.values(attrs).join(" / "), attributes: attrs, sku: "", price_override: null,
  compare_at_price: null, cost_price: null, is_active: true, image_url: null, description: null,
  stock: { L1: 0 }, ...extra,
});
const names = (rows: VariantRow[]) => rows.map((r) => r.variant_name);

describe("buildVariantRows", () => {
  it("creates all combinations the first time", () => {
    const out = buildVariantRows({ Color: ["Beige", "Grey"], Size: ["Queen"] }, [], locs);
    expect(names(out)).toEqual(["Beige / Queen", "Grey / Queen"]);
  });

  it("adding a colour keeps existing variants and adds the new ones", () => {
    const rows = [row({ Color: "Beige", Size: "Queen" }, { id: "a", stock: { L1: 7 }, price_override: 18000 })];
    const out = buildVariantRows({ Color: ["Beige", "Grey"], Size: ["Queen"] }, rows, locs, { Color: ["Beige"], Size: ["Queen"] });
    expect(names(out)).toEqual(["Beige / Queen", "Grey / Queen"]);
    expect(out[0]).toMatchObject({ id: "a", stock: { L1: 7 }, price_override: 18000 });
    expect(out[1].id).toBeUndefined();
  });

  it("adding a Size to a colour-only product keeps each colour's variant", () => {
    const rows = [row({ Color: "Beige" }, { id: "a", stock: { L1: 5 } }), row({ Color: "Grey" }, { id: "b", stock: { L1: 2 } })];
    const step1 = buildVariantRows({ Color: ["Beige", "Grey"], Size: ["Queen"] }, rows, locs, { Color: ["Beige", "Grey"], Size: [] });
    expect(step1.map((r) => [r.id, r.variant_name, r.stock.L1])).toEqual([["a", "Beige / Queen", 5], ["b", "Grey / Queen", 2]]);
    const step2 = buildVariantRows({ Color: ["Beige", "Grey"], Size: ["Queen", "King"] }, step1, locs, { Color: ["Beige", "Grey"], Size: ["Queen"] });
    expect(step2.map((r) => [r.id, r.variant_name, r.stock.L1])).toEqual([
      ["a", "Beige / Queen", 5], [undefined, "Beige / King", 0], ["b", "Grey / Queen", 2], [undefined, "Grey / King", 0],
    ]);
  });

  it("does not bring back a combination deleted by hand", () => {
    const rows = [row({ Color: "Beige", Size: "Queen" }, { id: "a" })]; // Beige / King was deleted
    const out = buildVariantRows({ Color: ["Beige", "Grey"], Size: ["Queen", "King"] }, rows, locs, { Color: ["Beige"], Size: ["Queen", "King"] });
    expect(names(out)).toEqual(["Beige / Queen", "Grey / Queen", "Grey / King"]);
  });

  it("removing a value drops only its variants", () => {
    const rows = [row({ Color: "Beige" }, { id: "a" }), row({ Color: "Grey" }, { id: "b" })];
    expect(names(buildVariantRows({ Color: ["Grey"] }, rows, locs, { Color: ["Beige", "Grey"] }))).toEqual(["Grey"]);
  });

  it("removing a group merges rows and adds up stock", () => {
    const rows = [row({ Color: "Beige" }, { id: "a", stock: { L1: 3 } }), row({ Color: "Beige" }, { id: "b", stock: { L1: 4 } })];
    const out = buildVariantRows({ Color: ["Beige"] }, rows, locs, { Color: ["Beige"], Size: ["Queen", "King"] });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "a", stock: { L1: 7 } });
  });

  it("renaming an option keeps every variant's data", () => {
    const rows = [row({ "Option 1": "Queen", "Option 2": "Beige" }, { id: "a", sku: "X-QU-BE", stock: { L1: 4 }, price_override: 20000, image_url: "img.jpg" })];
    const out = renameOptionInRows(rows, "Option 1", "Size");
    expect(out[0]).toMatchObject({ id: "a", sku: "X-QU-BE", stock: { L1: 4 }, price_override: 20000, image_url: "img.jpg", attributes: { Size: "Queen", "Option 2": "Beige" } });
    // and a later options change still finds it
    const next = buildVariantRows({ Size: ["Queen"], "Option 2": ["Beige", "Grey"] }, out, locs, { Size: ["Queen"], "Option 2": ["Beige"] });
    expect(next[0]).toMatchObject({ id: "a", stock: { L1: 4 } });
  });

  it("renaming a value keeps every variant's data", () => {
    const rows = [row({ Color: "Gray", Size: "King" }, { id: "a", stock: { L1: 9 }, price_override: 15000 }), row({ Color: "Beige", Size: "King" }, { id: "b" })];
    const out = renameValueInRows(rows, "Color", "Gray", "Grey");
    expect(out[0]).toMatchObject({ id: "a", variant_name: "Grey / King", attributes: { Color: "Grey", Size: "King" }, stock: { L1: 9 }, price_override: 15000 });
    expect(out[1]).toBe(rows[1]);
  });
});
