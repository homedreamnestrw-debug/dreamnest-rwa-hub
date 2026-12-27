import { describe, expect, it } from "vitest";
import type { StudioProduct } from "@/hooks/useStudioProducts";
import { postIdeas, type ProductActivity } from "./postIdeas";

const now = new Date("2027-01-20T10:00:00Z");
const product = (id: string, more: Partial<StudioProduct> = {}) =>
  ({ id, name: id, price: 1000, prices: [{ price: 1000 }], stock: 20, images: [], imageUrl: "", categoryId: null, ...more }) as StudioProduct;
const activity = (product_id: string, more: Partial<ProductActivity> = {}): ProductActivity => ({
  product_id, created_at: "2026-01-01T00:00:00Z", last_post: null, planned: false, restocked_at: null, slow: false, ...more,
});
const reasons = (p: Partial<StudioProduct>, a: Partial<ProductActivity>) =>
  postIdeas([product("a", p)], [activity("a", a)], { now }).map((i) => [i.purpose, i.reason]);
const sale = { prices: [{ price: 900, compareAt: 1000 }] };

describe("postIdeas", () => {
  it("says why a product is worth a post", () => {
    expect(reasons({}, { restocked_at: "2027-01-15T22:30:00Z" })).toEqual([["restock", "Back in stock since Sat 16 Jan"]]);
    expect(reasons({}, { created_at: "2027-01-10T00:00:00Z" })).toEqual([["new", "New and never posted"]]);
    expect(reasons(sale, {})).toEqual([["sale", "10% off on the website, never posted"]]);
    expect(reasons({}, { slow: true, last_post: "2026-12-11T10:00:00Z" })).toEqual([["show", "Plenty of stock, few sales, no post for 40 days"]]);
  });

  it("treats the first delivery of a new product as new", () => {
    expect(reasons({}, { created_at: "2027-01-10T00:00:00Z", restocked_at: "2027-01-11T00:00:00Z" })[0][0]).toBe("new");
  });

  it("leaves out what cannot be sold, is planned, or was posted lately", () => {
    expect(reasons({ ...sale, stock: 0 }, {})).toEqual([]);
    expect(reasons({ prices: [{ price: 0 }] }, { slow: true })).toEqual([]);
    expect(reasons(sale, { planned: true })).toEqual([]);
    expect(reasons(sale, { last_post: "2027-01-10T00:00:00Z" })).toEqual([]);
    expect(reasons({}, { restocked_at: "2027-01-15T00:00:00Z", last_post: "2027-01-16T00:00:00Z" })).toEqual([]);
    expect(postIdeas([product("offline", sale)], [], { now })).toEqual([]);
  });

  it("mixes reasons and starts with the longest without a post", () => {
    const sales = ["s1", "s2", "s3", "s4"].map((id) => product(id, sale));
    const ideas = postIdeas(
      [...sales, product("slow")],
      [
        activity("s1", { last_post: "2026-12-20T00:00:00Z" }), activity("s2"), activity("s3", { last_post: "2026-11-20T00:00:00Z" }),
        activity("s4", { last_post: "2026-12-25T00:00:00Z" }), activity("slow", { slow: true }),
      ],
      { now },
    );
    expect(ideas.map((i) => i.product.id)).toEqual(["s2", "s3", "slow", "s1", "s4"]);
  });

  it("offers other products only when asked to fill a week", () => {
    const products = [product("plain"), product("recent"), product("s", sale)];
    const known = [activity("plain"), activity("recent", { last_post: "2027-01-15T00:00:00Z" }), activity("s")];
    expect(postIdeas(products, known, { now }).map((i) => i.product.id)).toEqual(["s"]);
    expect(postIdeas(products, known, { now, max: 7, fill: true }).map((i) => [i.product.id, i.reason])).toEqual([
      ["s", "10% off on the website, never posted"],
      ["plain", "Never posted"],
    ]);
  });
});
