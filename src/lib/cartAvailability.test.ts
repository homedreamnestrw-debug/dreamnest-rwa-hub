import { describe, expect, it } from "vitest";
import type { CartItemData } from "@/hooks/useCart";
import { cartSubtotal, checkCartLine, hasProblem, mustRemove, type LiveProduct, type ShopSnapshot } from "./cartAvailability";

const item = (over: Partial<CartItemData> = {}): CartItemData => ({
  id: "line",
  product_id: "p1",
  variant_id: null,
  quantity: 1,
  product: { id: "p1", name: "Towel", price: 25000, slug: "towel", images: null, stock_quantity: 5 },
  variant: null,
  unit_price: 25000,
  ...over,
});

const shop = (product: Partial<LiveProduct> | null, variants: ShopSnapshot["variants"] = {}): ShopSnapshot => ({
  checkedProductIds: ["p1"],
  products: product
    ? { p1: { id: "p1", price: 25000, stock_quantity: 5, is_active: true, is_online: true, hasVariants: false, ...product } }
    : {},
  variants,
});

describe("checkCartLine", () => {
  it("accepts a product that is online and in stock", () => {
    expect(checkCartLine(item(), shop({})).status).toBe("ok");
  });

  it.each([
    ["taken off the online shop", shop({ is_online: false })],
    ["deactivated", shop({ is_active: false })],
    ["deleted or hidden from shoppers", shop(null)],
  ])("refuses a product that was %s", (_, snapshot) => {
    const line = checkCartLine(item(), snapshot);
    expect(line.status).toBe("unavailable");
    expect(mustRemove(line)).toBe(true);
  });

  it("refuses a cart line whose product no longer loads at all", () => {
    expect(checkCartLine(item({ product: null }), shop(null)).status).toBe("unavailable");
  });

  it("uses the option's own stock and price", () => {
    const line = checkCartLine(
      item({ variant_id: "v1", quantity: 2 }),
      shop({ price: 0, stock_quantity: 0, hasVariants: true }, { v1: { id: "v1", price_override: 11400, stock_quantity: 3 } }),
    );
    expect(line).toMatchObject({ status: "ok", maxStock: 3, unitPrice: 11400 });
  });

  it("refuses an option that was removed, and a missing option", () => {
    expect(checkCartLine(item({ variant_id: "v1" }), shop({ hasVariants: true })).status).toBe("unavailable");
    expect(checkCartLine(item(), shop({ hasVariants: true })).status).toBe("needs_option");
  });

  it("flags stock problems", () => {
    expect(checkCartLine(item(), shop({ stock_quantity: 0 })).status).toBe("out_of_stock");
    const tooMany = checkCartLine(item({ quantity: 6 }), shop({}));
    expect(tooMany).toMatchObject({ status: "too_many", maxStock: 5 });
    expect(hasProblem(tooMany)).toBe(true);
    expect(mustRemove(tooMany)).toBe(false);
  });

  it("does not call a product unavailable before it was checked", () => {
    expect(checkCartLine(item(), null).status).toBe("unchecked");
    expect(checkCartLine(item(), { checkedProductIds: ["other"], products: {}, variants: {} }).status).toBe("unchecked");
  });
});

describe("cartSubtotal", () => {
  it("uses today's price and leaves out what can't be ordered", () => {
    const lines = [
      checkCartLine(item({ quantity: 2 }), shop({ price: 20000 })),
      checkCartLine(item(), shop({ is_online: false })),
    ];
    expect(cartSubtotal(lines)).toBe(40000);
  });
});
