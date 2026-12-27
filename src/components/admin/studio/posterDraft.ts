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
  /** Its row in My posts, once it is saved there. */
  postId: string | null;
  /** posterContent() when it was opened or last saved, to know whether anything changed since. */
  savedAs: string;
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
  postId: null,
  savedAs: "",
});

/** The poster itself, without where it is saved. */
export const posterContent = ({ postId, savedAs, ...content }: PosterDraft) => content;

export const hasUnsavedWork = (draft: PosterDraft) =>
  Boolean(draft.productId || draft.ownPhoto) && JSON.stringify(posterContent(draft)) !== draft.savedAs;

/** Fields added since the poster was saved get their default. */
export function restoreDraft(saved: Partial<PosterDraft>): PosterDraft {
  const empty = emptyDraft();
  const known = Object.fromEntries(Object.entries(saved).filter(([field]) => field in empty));
  return { ...empty, ...known, overlays: { ...empty.overlays, ...saved.overlays } };
}

/** A poster to open, with nothing to lose yet. */
export const startFrom = (draft: PosterDraft, postId: string | null = null): PosterDraft => ({
  ...draft,
  postId,
  savedAs: JSON.stringify(posterContent(draft)),
});

const key = (userId: string) => `dn_studio_draft:${userId}`;

/** The poster being made survives a refresh. */
export function loadDraft(userId: string): PosterDraft {
  try {
    const saved = JSON.parse(localStorage.getItem(key(userId)) ?? "null") as Partial<PosterDraft> | null;
    return saved ? restoreDraft(saved) : emptyDraft();
  } catch {
    return emptyDraft();
  }
}

export function saveDraft(userId: string, draft: PosterDraft) {
  try {
    localStorage.setItem(key(userId), JSON.stringify(draft));
  } catch {
    // Storage is full or blocked: the poster still works, it just won't survive a refresh.
  }
}
