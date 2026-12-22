import { formatRwfPrice } from "@/lib/money";

/** The parts of a variant that decide its price. */
export interface PricedVariant {
  price_override: number | null;
  is_active?: boolean | null;
}

export interface PriceRange {
  min: number;
  max: number;
}

/**
 * Lowest and highest selling price across a product's active variants. A
 * variant without its own price sells at the product price. Prices left at 0
 * are skipped when others are set: a product whose prices are all on its
 * variants often has 0 as its own price.
 */
export function priceRange(basePrice: number, variants?: PricedVariant[] | null): PriceRange {
  const prices = (variants ?? [])
    .filter((v) => v.is_active !== false)
    .map((v) => Number(v.price_override ?? basePrice ?? 0));
  const set = prices.filter((p) => p > 0);
  if (set.length === 0) return { min: basePrice ?? 0, max: basePrice ?? 0 };
  return { min: Math.min(...set), max: Math.max(...set) };
}

/** "Rwf 10,000 – 25,000", or a single price when both ends are equal. */
export function formatPriceRange({ min, max }: PriceRange): string {
  if (min === max) return formatRwfPrice(min);
  return `${formatRwfPrice(min)} – ${Math.round(max).toLocaleString("en-US")}`;
}

/** Variants that fit the options picked so far; all of them when nothing is picked. */
export function variantsMatching<T extends { attributes?: unknown }>(variants: T[], picked: Record<string, string>): T[] {
  const picks = Object.entries(picked).filter(([, val]) => !!val);
  return variants.filter((v) => {
    const attrs = (v.attributes ?? {}) as Record<string, string>;
    return picks.every(([name, val]) => attrs[name] === val);
  });
}
