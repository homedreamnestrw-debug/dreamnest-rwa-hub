import type { CaptionType } from "./templates/captionTemplates";
import type { OverlayToggles } from "./templates/productCardRenderers";

/** What a post is about. It decides the badge, the price shown and the caption together. */
export type PostPurpose = "show" | "new" | "restock" | "sale";

export const PURPOSES: { key: PostPurpose; label: string; caption: Exclude<CaptionType, "full"> }[] = [
  { key: "show", label: "Just show it", caption: "general" },
  { key: "new", label: "New arrival", caption: "launch" },
  { key: "restock", label: "Back in stock", caption: "restock" },
  { key: "sale", label: "Sale", caption: "sale" },
];

export const captionTypeFor = (purpose: PostPurpose) => PURPOSES.find((p) => p.key === purpose)!.caption;

export const withPurpose = (overlays: OverlayToggles, purpose: PostPurpose): OverlayToggles => ({
  ...overlays,
  showNewArrival: purpose === "new",
  showBackInStock: purpose === "restock",
  showSale: purpose === "sale",
});
