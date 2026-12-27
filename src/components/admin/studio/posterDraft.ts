import type { StudioLanguage } from "@/lib/studioLanguage";
import type { ElementPositions, ElementTexts } from "./BrandedEditor";
import type { PostPurpose } from "./postPurpose";
import type { StyleControlsValue } from "./StyleControls";
import type { PlatformFormat, StyleVariant } from "./templates/brandTokens";
import { DEFAULT_OVERLAYS, type OverlayToggles } from "./templates/productCardRenderers";

export type EditedCaptions = Partial<Record<StudioLanguage, string>>;

/** Everything needed to open a poster again exactly as it was. */
export interface PosterDraft {
  productId: string | null;
  /** Started from the user's own photo, without a product. */
  ownPhoto: boolean;
  mainImageUrl: string | null;
  polishedUrl: string | null;
  uploads: string[];
  purpose: PostPurpose;
  style: StyleVariant;
  format: PlatformFormat;
  styleValue: StyleControlsValue;
  overlays: OverlayToggles;
  positions: ElementPositions;
  texts: ElementTexts;
  fullCaption: boolean;
  captions: EditedCaptions;
  /** Price the edited captions were written with. */
  captionPrice: string;
}

export const emptyDraft = (): PosterDraft => ({
  productId: null,
  ownPhoto: false,
  mainImageUrl: null,
  polishedUrl: null,
  uploads: [],
  purpose: "show",
  style: "emerald_silk",
  format: "ig_post",
  styleValue: { font: "maison", color: "terracotta", logoPosition: "top-left", textPosition: "bottom" },
  overlays: { ...DEFAULT_OVERLAYS },
  positions: {},
  texts: {},
  fullCaption: false,
  captions: {},
  captionPrice: "",
});

const key = (userId: string) => `dn_studio_draft:${userId}`;

/** The poster being made survives a refresh. Fields added later get their default. */
export function loadDraft(userId: string): PosterDraft {
  const empty = emptyDraft();
  try {
    const saved = JSON.parse(localStorage.getItem(key(userId)) ?? "null") as Partial<PosterDraft> | null;
    if (!saved) return empty;
    return { ...empty, ...saved, overlays: { ...empty.overlays, ...saved.overlays } };
  } catch {
    return empty;
  }
}

export function saveDraft(userId: string, draft: PosterDraft) {
  try {
    localStorage.setItem(key(userId), JSON.stringify(draft));
  } catch {
    // Storage is full or blocked: the poster still works, it just won't survive a refresh.
  }
}
