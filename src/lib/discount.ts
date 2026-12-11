/**
 * Discounts are stored as two prices: the selling price (products.price /
 * product_variants.price_override) and the price before discount
 * (compare_at_price). Admin edits them as "regular price" + "% off".
 */

/** Whole-number % off, or 0 when there is no discount. */
export function percentOff(price: number | null | undefined, compareAt: number | null | undefined): number {
  if (price == null || !compareAt || compareAt <= price) return 0;
  return Math.round(((compareAt - price) / compareAt) * 100);
}

/** Regular (pre-discount) price from stored values. */
export function regularPrice(price: number | null | undefined, compareAt: number | null | undefined): number | null {
  if (compareAt && price != null && compareAt > price) return compareAt;
  return price ?? null;
}

/** Stored values for a regular price and a % off. */
export function applyPercentOff(regular: number, pct: number): { price: number; compare_at_price: number | null } {
  const p = Math.min(Math.max(pct || 0, 0), 95);
  if (p <= 0) return { price: regular, compare_at_price: null };
  return { price: Math.round(regular * (1 - p / 100)), compare_at_price: regular };
}
