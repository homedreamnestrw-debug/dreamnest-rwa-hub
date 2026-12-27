import { percentOff } from "@/lib/discount";
import type { StudioLanguage } from "@/lib/studioLanguage";
import { PRICE_WORDS } from "@/lib/studioLanguage";

/** One way to buy the product: the product itself, or one of its options. */
export interface SellingPrice {
  price: number;
  compareAt?: number | null;
}

export interface PosterPricing {
  /** Price on the poster, without "RWF": "18,000", "From 65,000" or the text typed in the Studio. */
  poster: string;
  /** The same price for the caption: "RWF 18,000", "From RWF 65,000". */
  caption: string;
  now: number;
  /** Price before the discount, only when every option has the same prices. */
  was: number | null;
  /** Discount shown on the poster, 0 when this is not a sale post. */
  pct: number;
  /** Options have different discounts, so the poster must say "up to". */
  upTo: boolean;
  /** The discount customers get on the website today, whether or not this is a sale post. */
  websitePct: number;
}

const money = (n: number) => Math.round(n).toLocaleString("en-US");

/**
 * The one place that decides which price a post shows, so the poster and its
 * caption can never disagree. `price` is what the website charges now; a sale
 * post uses the website's own discount and falls back to `studioPct` only when
 * the website has none. Text typed in the Studio always wins.
 */
export function posterPricing(
  prices: SellingPrice[],
  opts: { sale?: boolean; studioPct?: number; typed?: string; language?: StudioLanguage } = {},
): PosterPricing {
  const words = PRICE_WORDS[opts.language ?? "en"];
  // Products priced only by their options keep 0 as their own price.
  const real = prices.filter((p) => p.price > 0).sort((a, b) => a.price - b.price);
  const cheapest = real[0];
  const discounts = real.map((p) => percentOff(p.price, p.compareAt));
  const websitePct = Math.max(0, ...discounts);
  const usesStudioPct = Boolean(opts.sale) && websitePct === 0;
  const cut = (n: number) => (usesStudioPct ? Math.round(n * (1 - (opts.studioPct ?? 0) / 100)) : n);

  const now = cheapest ? cut(cheapest.price) : 0;
  const varies = real.length > 1 && real[real.length - 1].price > cheapest.price;
  const sameDiscount = discounts.every((d) => d === discounts[0]);
  const before = usesStudioPct ? cheapest?.price : cheapest?.compareAt;
  const amount = (n: number, prefix = "") => (varies ? `${words.from} ${prefix}${money(n)}` : `${prefix}${money(n)}`);

  const typed = opts.typed;
  return {
    poster: typed ?? (cheapest ? amount(now) : ""),
    caption: typed === undefined ? (cheapest ? amount(now, "RWF ") : "") : /^\s*\d/.test(typed) ? `RWF ${typed.trim()}` : typed.trim(),
    now,
    was: opts.sale && before && sameDiscount && !varies && before > now ? before : null,
    pct: !opts.sale ? 0 : usesStudioPct ? (opts.studioPct ?? 0) : websitePct,
    upTo: Boolean(opts.sale) && !usesStudioPct && !sameDiscount,
    websitePct,
  };
}
