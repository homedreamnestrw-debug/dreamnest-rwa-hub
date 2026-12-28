import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { buildStockGroups, filterGroups, formStockChanges, groupSummary, moveLabel, moveNote, statusCount, type StockData } from "./stock";
import { countResult, linesToCount } from "./stockCounts";
import { blankCells, importedStock, stockByPlace } from "./stockFiles";

const product = (id: string, extra = {}) => ({ id, name: id, sku: null, is_active: true, low_stock_threshold: 5, created_at: "2026-01-01", images: null, ...extra });
const sale = (product_id: string, variant_id: string | null, quantity: number, movement_type = "sale") => ({
  product_id, variant_id, location_id: "shop", movement_type, quantity, created_at: "2026-12-20",
  previous_stock: 10, new_stock: movement_type === "sale" ? 10 - quantity : 10 + quantity,
});
const data: StockData = {
  products: [product("Sheets"), product("Towel"), product("Box"), product("Old", { is_active: false }), product("New", { created_at: "2026-12-18" })],
  options: [["queen", "White / Queen"], ["king", "White / King"], ["grey", "Grey / King"]].map(([id, variant_name]) => ({ id, product_id: "Sheets", variant_name, sku: null })),
  branches: [{ id: "shop", name: "Showroom" }, { id: "store", name: "Store room" }],
  productStock: [["Sheets", "shop", 99], ["Towel", "store", 12], ["Towel", "closed", 50], ["Box", "shop", 14], ["New", "shop", 20]].map(([product_id, location_id, quantity]) => ({ product_id, location_id, quantity }) as any),
  optionStock: [["queen", "shop", 25], ["king", "shop", 1]].map(([variant_id, location_id, quantity]) => ({ variant_id, location_id, quantity }) as any),
  moves: [sale("Sheets", "queen", 16), sale("Sheets", "queen", 1, "return"), sale("New", null, 5)],
};
const now = new Date("2026-12-28").getTime();
const groups = buildStockGroups(data, "shop", now);
const line = (key: string) => groups.flatMap((g) => g.lines).find((l) => l.key === key)!;

describe("the stock list", () => {
  it("labels each option on its own and leaves closed branches out", () => {
    expect(["queen", "king", "grey", "Towel", "Box", "Old", "New"].map((k) => line(k).status)).toEqual(["good", "low", "sold_out", "empty_main", "not_selling", "inactive", "good"]);
    expect(line("Towel").total).toBe(12);
    expect(groups[0].total).toBe(26);
    expect(groupSummary(groups[0])).toBe("3 options, 1 sold out, 1 low");
    expect(statusCount(groups, "low")).toBe(1);
  });
  it("counts returns against sales and a new product over its own days", () => {
    expect(line("queen")).toMatchObject({ sold30: 15, daysLeft: 50 });
    expect(line("New").daysLeft).toBe(40);
  });
  it("finds an option by words from both names", () => {
    const found = filterGroups(groups, "sheets king", new Set(["sold_out", "low"] as const));
    expect(found.map((g) => g.lines.map((l) => l.key))).toEqual([["king", "grey"]]);
  });
});

describe("saving stock from the product form", () => {
  it("sends only the difference, so a sale made meanwhile is kept", () => {
    expect(formStockChanges({ a: 15, b: 3, c: 2 }, { a: 10, b: 3 })).toEqual([{ locationId: "a", change: 5 }, { locationId: "c", change: 2 }]);
  });
  it("counts the number as it is for an option that comes back", () => expect(formStockChanges({ a: 4 })).toEqual([{ locationId: "a", counted: 4 }]));
});

describe("history words", () => {
  const m = { quantity: 2, previous_stock: 10, new_stock: 8 };
  it("names old and new lines", () => {
    expect(moveLabel({ ...m, movement_type: "sale", reason: "Order item created" })).toBe("Sale");
    expect(moveNote({ ...m, movement_type: "sale", reason: "Order item created" })).toBeNull();
    expect(moveLabel({ ...m, movement_type: "sale", reason: "Sale, order #12" })).toBe("Sale, order #12");
    expect(moveLabel({ ...m, movement_type: "transfer", reason: "Transfer out" })).toBe("Moved to another branch");
    expect(moveLabel({ ...m, movement_type: "adjustment", reason: "torn", cause: "damaged" })).toBe("Damaged");
    expect(moveNote({ ...m, movement_type: "adjustment", reason: "torn", cause: "damaged" })).toBe("torn");
  });
});

describe("import", () => {
  it("keeps what an empty cell does not mention", () => {
    expect(blankCells({ name: "x", price: "100", stock_quantity: "" }, { supplier_invoice: "INV-1" })).toEqual(
      ["cost_price", "low_stock_threshold", "category_id", "is_active", "featured", "tax_enabled", "description", "country_of_origin"]);
  });
  it("does not pour the total of all branches into one", () => {
    const two = ["shop", "store"];
    expect(importedStock("", undefined, two, 30)).toBeNull();
    expect(importedStock("30", undefined, two, 30)).toBeNull();
    expect(() => importedStock("31", undefined, two, 30)).toThrow("location_name");
    expect(importedStock("31", "store", two, 30)).toEqual({ locationId: "store", counted: 31 });
    expect(importedStock("5", undefined, two, null)).toEqual({ locationId: "shop", counted: 5 });
    expect(importedStock("31", undefined, ["shop"], 30)).toEqual({ locationId: "shop", counted: 31 });
    expect(() => importedStock("2.5", "store", two, 0)).toThrow("whole number");
  });
  it("reports options, not the empty row of their product", () => {
    const rows = stockByPlace({
      products: [{ ...product("Sheets"), price: 100, cost_price: 40, category_id: null }], productStock: data.productStock.slice(0, 1),
      options: [{ id: "king", product_id: "Sheets", variant_name: "King", sku: null, price_override: 120, cost_price: null }],
      optionStock: data.optionStock, branches: [{ id: "shop", name: "Showroom", is_active: true }],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ quantity: 1, price: 120, cost: 40, branch: "Showroom" });
  });

  it("lists a product or option without any stock row as zero", () => {
    const rows = stockByPlace({
      products: ["Sheets", "Towel"].map((id) => ({ ...product(id), price: 100, cost_price: 40, category_id: null })),
      options: ["king", "grey"].map((id) => ({ id, product_id: "Sheets", variant_name: id, sku: null, price_override: null, cost_price: null })),
      productStock: [{ product_id: "Towel", location_id: "closed", quantity: 50 }], optionStock: data.optionStock,
      branches: [{ id: "closed", name: "Old", is_active: false }, { id: "shop", name: "Showroom", is_active: true }],
    });
    expect(rows.map((r) => [r.option?.id ?? r.product.id, r.quantity])).toEqual([["grey", 0], ["king", 1], ["Towel", 0]]);
  });
});

describe("counts and moves", () => {
  it("counts the active products of the category, and what still has stock on the shelf", () => {
    const some = buildStockGroups({
      ...data, products: [product("Sheets", { category_id: "bed" }), product("Towel", { category_id: "bath" }), product("Old", { category_id: "bed", is_active: false }), product("Gone", { category_id: "bed", is_active: false })],
      productStock: [{ product_id: "Old", location_id: "shop", quantity: 2 }],
    }, null, now);
    const keys = (category_id: string | null, title: string) => linesToCount(some, { location_id: "shop", category_id, title }).map((l) => l.key);
    expect(keys("bed", "Bedding")).toEqual(["queen", "king", "grey", "Old"]);
    expect(keys(null, "Everything")).toEqual(["queen", "king", "grey", "Towel", "Old"]);
    expect(keys(null, "Deleted category")).toEqual([]);
  });
  it("adds up a count", () => {
    expect(countResult([{ counted: 7, system_quantity: 8 }, { counted: 0, system_quantity: 0 }])).toEqual({ counted: 2, matching: 1, differences: 1 });
  });
  it("shows what is between two branches, and says it in the history", () => {
    const transfer = { id: "t", from_location_id: "shop", to_location_id: "store", sent_by: null, sent_at: "2026-12-28", stock_transfer_lines: [{ id: "l", product_id: "Sheets", variant_id: "king", quantity: 3, products: null, product_variants: null }] };
    expect(buildStockGroups({ ...data, transfers: [transfer] }, "shop", now)[0].lines.map((l) => l.moving)).toEqual([0, 3, 0]);
    const move = { movement_type: "transfer", quantity: -3, previous_stock: 3, new_stock: 0 };
    expect(moveLabel({ ...move, reason: "Sent to Store room" } as any)).toBe("Sent to Store room");
    expect(moveLabel({ ...move, reason: "Transfer out" } as any)).toBe("Moved to another branch");
  });
});
