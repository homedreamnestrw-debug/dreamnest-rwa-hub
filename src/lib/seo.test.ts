import { describe, expect, it } from "vitest";
import { canonicalUrl } from "./seo";
import { buildSitemap } from "../../api/sitemap";

describe("canonicalUrl", () => {
  it("drops tracking codes and trailing slashes", () => {
    expect(canonicalUrl("/product/towel/", "?fbclid=abc&utm_source=ig")).toBe("https://www.dreamnestrw.com/product/towel");
    expect(canonicalUrl("/", "?utm_source=ig")).toBe("https://www.dreamnestrw.com/");
  });
  it("keeps the shop category only", () => {
    expect(canonicalUrl("/shop", "?category=bedding&search=x")).toBe("https://www.dreamnestrw.com/shop?category=bedding");
    expect(canonicalUrl("/shop", "?search=x")).toBe("https://www.dreamnestrw.com/shop");
  });
  it("points the old gift voucher address to /egift", () => {
    expect(canonicalUrl("/gift-vouchers")).toBe("https://www.dreamnestrw.com/egift");
  });
});

describe("buildSitemap", () => {
  const xml = buildSitemap([
    { slug: "Egyptian Cotton Set 1", updated_at: "2026-06-10T08:00:00Z", categories: { slug: "bedding", is_active: false } },
    { slug: "towel", updated_at: null, categories: { slug: "bath-body", is_active: true } },
    { slug: "robe", updated_at: null, categories: { slug: "bath-body", is_active: true } },
    { slug: "tray", updated_at: null, categories: null },
  ]);
  it("lists pages, categories and products with valid addresses", () => {
    expect(xml).toContain("<loc>https://www.dreamnestrw.com/shop</loc>");
    expect(xml).toContain("<loc>https://www.dreamnestrw.com/shop?category=bath-body</loc>");
    expect(xml).toContain("<loc>https://www.dreamnestrw.com/product/Egyptian%20Cotton%20Set%201</loc><lastmod>2026-06-10</lastmod>");
    expect(xml).toContain("<loc>https://www.dreamnestrw.com/product/towel</loc></url>");
  });
  it("lists each active category with online products once", () => {
    expect(xml.match(/category=/g)).toHaveLength(1);
  });
  it("leaves out pages robots.txt blocks", () => {
    expect(xml).not.toMatch(/\/(cart|auth|checkout|account|admin)/);
  });
});
