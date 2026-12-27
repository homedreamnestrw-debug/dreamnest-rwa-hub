import { forwardRef } from "react";
import type Konva from "konva";
import type { PosterSlot } from "./AllSizes";
import { BrandedEditor, type ElementPositions } from "./BrandedEditor";
import type { PosterDraft } from "./posterDraft";
import type { PlatformFormat } from "./templates/brandTokens";
import type { ProductData } from "./templates/productCardRenderers";
import type { StudioLanguage } from "@/lib/studioLanguage";

interface Props extends Pick<PosterSlot, "scale" | "onStatus"> {
  draft: PosterDraft;
  product: ProductData | null;
  language: StudioLanguage;
  satelliteUrls?: string[];
  /** Another size than the one chosen in the draft, with the places that belong to it. */
  format?: PlatformFormat;
  positions?: ElementPositions;
}

const nothing = () => undefined;

/** A product poster to look at, not to edit. */
export const DraftPoster = forwardRef<Konva.Stage, Props>(
  ({ draft, product, language, satelliteUrls, scale, onStatus, format = draft.format, positions = draft.positions }, ref) => (
    <BrandedEditor
      ref={ref}
      config={{ style: draft.style, format, ...draft.styleValue, overlays: draft.overlays, language }}
      product={product}
      logo={null}
      scale={scale}
      mainImageUrl={draft.polishedUrl ?? draft.mainImageUrl}
      satelliteUrls={satelliteUrls}
      positions={positions}
      onPositionsChange={nothing}
      texts={draft.texts}
      onTextsChange={nothing}
      editMode={false}
      locked
      onEditElement={nothing}
      onPhotoStatus={onStatus}
    />
  ),
);
DraftPoster.displayName = "DraftPoster";
