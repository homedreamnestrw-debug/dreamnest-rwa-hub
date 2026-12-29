import type { StudioLanguage } from "@/lib/studioLanguage";
import type { ElementPositions, ElementTexts } from "./BrandedEditor";
import type { PostPurpose } from "./postPurpose";
import { isChanged, readDraft, type SavedDraft, writeDraft } from "./savedDraft";
import type { StyleControlsValue } from "./StyleControls";
import { type PlatformFormat, STYLE_VARIANTS, type StyleVariant } from "./templates/brandTokens";
import { DEFAULT_OVERLAYS, type OverlayToggles } from "./templates/productCardRenderers";

export type EditedCaptions = Partial<Record<StudioLanguage, string>>;

/** Everything needed to open a poster again exactly as it was. */
export interface PosterDraft extends SavedDraft {
  productId: string | null;
  /** Started from the user's own photo, without a product. */
  ownPhoto: boolean;
  mainImageUrl: string | null;
  polishedUrl: string | null;
  uploads: string[];
  purpose: PostPurpose;
  /** Language of the badges and the caption. */
  language: StudioLanguage;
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
  language: "en",
  style: "emerald_silk",
  format: "ig_post",
  styleValue: { font: "maison", color: "terracotta", logoPosition: "top-left", textPosition: "bottom" },
  overlays: { ...DEFAULT_OVERLAYS },
  positions: {},
  texts: {},
  fullCaption: false,
  captions: {},
  captionPrice: "",
  postId: null,
  savedAs: "",
});

export const hasUnsavedWork = (draft: PosterDraft) => Boolean(draft.productId || draft.ownPhoto) && isChanged(draft);

/** Fields added since the poster was saved get their default, and so does a frame that no longer exists. */
export function restoreDraft(saved: Partial<PosterDraft>): PosterDraft {
  const empty = emptyDraft();
  const known = Object.fromEntries(Object.entries(saved).filter(([field]) => field in empty));
  const draft: PosterDraft = { ...empty, ...known, overlays: { ...empty.overlays, ...saved.overlays } };
  if (STYLE_VARIANTS.some((s) => s.key === draft.style)) return draft;
  // What was moved by hand belongs to the old frame.
  return { ...draft, style: empty.style, positions: {} };
}

const key = (userId: string) => `dn_studio_draft:${userId}`;

export const loadDraft = (userId: string) => restoreDraft(readDraft<PosterDraft>(key(userId)) ?? {});

export const saveDraft = (userId: string, draft: PosterDraft) => writeDraft(key(userId), draft);
