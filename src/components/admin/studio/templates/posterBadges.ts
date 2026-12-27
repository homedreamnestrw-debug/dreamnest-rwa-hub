import { BADGE_WORDS, StudioLanguage } from "@/lib/studioLanguage";
import type { PosterPricing } from "./posterPrice";
import type { OverlayToggles, ProductData } from "./productCardRenderers";

export type BadgeKind = "new" | "restock" | "best" | "sale" | "low";

/** The badges a poster carries, in the order they are drawn. Shared by every frame. */
export function posterBadges(
  o: Pick<OverlayToggles, "showNewArrival" | "showBackInStock" | "showBestSeller" | "showSale" | "showLowStock">,
  product: Pick<ProductData, "stock"> | null,
  pricing: Pick<PosterPricing, "pct" | "upTo">,
  language: StudioLanguage = "en",
): { kind: BadgeKind; label: string }[] {
  const w = BADGE_WORDS[language];
  const stock = product?.stock ?? 0;
  const badges: { kind: BadgeKind; label: string }[] = [];
  if (o.showNewArrival) badges.push({ kind: "new", label: w.newArrival });
  if (o.showBackInStock) badges.push({ kind: "restock", label: w.backInStock });
  if (o.showBestSeller) badges.push({ kind: "best", label: w.bestSeller });
  if (o.showSale && pricing.pct > 0) badges.push({ kind: "sale", label: w.sale(pricing.pct, pricing.upTo) });
  if (o.showLowStock && stock > 0) badges.push({ kind: "low", label: w.onlyLeft(stock) });
  return badges;
}
