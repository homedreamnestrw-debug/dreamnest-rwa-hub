import type { CartItemData } from "@/hooks/useCart";

/** What the shop currently says about one product. */
export interface LiveProduct {
  id: string;
  price: number;
  stock_quantity: number;
  is_active: boolean;
  is_online: boolean;
  /** The product has options, so a line without one cannot be ordered. */
  hasVariants: boolean;
}

export interface LiveVariant {
  id: string;
  price_override: number | null;
  stock_quantity: number;
}

/** A fresh look at the shop for the products that were in the cart when it was taken. */
export interface ShopSnapshot {
  checkedProductIds: string[];
  products: Record<string, LiveProduct>;
  /** Active variants of the products whose cart line has one. */
  variants: Record<string, LiveVariant>;
}

export type LineStatus =
  | "ok"
  /** Taken off the online shop, deactivated or deleted (or its option was). */
  | "unavailable"
  | "needs_option"
  | "out_of_stock"
  | "too_many"
  /** Not compared with the shop yet, or the shop could not be reached. */
  | "unchecked";

export interface CartLine {
  item: CartItemData;
  status: LineStatus;
  maxStock: number;
  unitPrice: number;
}

export const productIdOf = (item: CartItemData) => item.product?.id ?? item.product_id;

/**
 * Compares a cart line with the shop as it is now. A saved cart keeps the name,
 * price and stock from the day the item was added, so it can't be trusted alone.
 * The rules match place_online_order, which has the final say.
 */
export function checkCartLine(item: CartItemData, shop?: ShopSnapshot | null): CartLine {
  const savedPrice = item.unit_price ?? item.product?.price ?? 0;
  const id = productIdOf(item);
  if (!shop || !shop.checkedProductIds.includes(id)) {
    return { item, status: "unchecked", maxStock: item.product?.stock_quantity ?? 0, unitPrice: savedPrice };
  }

  const gone: CartLine = { item, status: "unavailable", maxStock: 0, unitPrice: savedPrice };
  const product = shop.products[id];
  if (!product || !product.is_active || !product.is_online) return gone;

  let maxStock = product.stock_quantity;
  let unitPrice = product.price;
  if (item.variant_id) {
    const variant = shop.variants[item.variant_id];
    if (!variant) return gone;
    maxStock = variant.stock_quantity;
    unitPrice = variant.price_override ?? product.price;
  } else if (product.hasVariants) {
    return { item, status: "needs_option", maxStock: 0, unitPrice: savedPrice };
  }

  const status: LineStatus = maxStock <= 0 ? "out_of_stock" : item.quantity > maxStock ? "too_many" : "ok";
  return { item, status, maxStock: Math.max(maxStock, 0), unitPrice };
}

/** The line can't be ordered at any quantity; it has to leave the cart. */
export const mustRemove = (line: CartLine) =>
  line.status === "unavailable" || line.status === "needs_option" || line.status === "out_of_stock";

export const hasProblem = (line: CartLine) => mustRemove(line) || line.status === "too_many";

/** Total of the lines that can still be ordered. */
export const cartSubtotal = (lines: CartLine[]) =>
  lines.reduce((sum, l) => (mustRemove(l) ? sum : sum + l.unitPrice * l.item.quantity), 0);

export function lineProblem(line: CartLine): string | null {
  switch (line.status) {
    case "unavailable":
      return "No longer available in our online shop";
    case "needs_option":
      return "Please choose a size or colour on the product page";
    case "out_of_stock":
      return "Out of stock";
    case "too_many":
      return `Only ${line.maxStock} available`;
    default:
      return null;
  }
}
