import { useEffect, useMemo, useRef, useState } from "react";
import type Konva from "konva";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { BrandedEditor, type ElementTexts } from "./BrandedEditor";
import { posterThumbnail } from "./exportPoster";
import { usePosterAssets } from "./PosterParts";
import { loadPhoto } from "./usePhoto";
import { FORMATS, STYLE_VARIANTS, type StyleVariant } from "./templates/brandTokens";
import type { ProductData, RenderConfig } from "./templates/productCardRenderers";

interface Props {
  config: RenderConfig;
  product: ProductData | null;
  photoUrl: string | null;
  texts: ElementTexts;
  selected: StyleVariant;
  onSelect: (s: StyleVariant) => void;
}

const THUMB_WIDTH = 78;
const nothing = () => undefined;
const inPlace = {};

/** A small copy of the photo: drawing the full one in every frame is what made a phone slow. */
function useSmallPhoto(url: string | null) {
  const [small, setSmall] = useState<{ of: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    let current = true;
    loadPhoto(url).then(
      (image) => {
        if (!current) return;
        const scale = Math.min(1, 320 / Math.min(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
        setSmall({ of: url, url: canvas.toDataURL() });
      },
      () => current && setSmall({ of: url, url: null }),
    );
    return () => {
      current = false;
    };
  }, [url]);
  if (!url) return { ready: true, url: null };
  return small?.of === url ? { ready: true, url: small.url } : { ready: false, url: null };
}

/**
 * The frames to choose from, as still pictures of this very post. They are drawn one after the other on a
 * single hidden poster, once the user pauses, so that choosing a frame only has to draw the big poster.
 */
export function VariationGrid({ config, product, photoUrl, texts, selected, onSelect }: Props) {
  const { format, font, color, logoPosition, textPosition, overlays, language } = config;
  const look = useMemo(
    () => ({ format, font, color, logoPosition, textPosition, overlays, language }),
    [format, font, color, logoPosition, textPosition, overlays, language],
  );
  const photo = useSmallPhoto(photoUrl);
  const { fontsVersion } = usePosterAssets();
  const [pictures, setPictures] = useState<Partial<Record<StyleVariant, string>>>({});
  /** Which frame is being drawn; past the last one, nothing is. */
  const [at, setAt] = useState(STYLE_VARIANTS.length);
  const [loaded, setLoaded] = useState(false);
  const stage = useRef<Konva.Stage>(null);
  const drawing = STYLE_VARIANTS[at]?.key;

  useEffect(() => {
    setAt(STYLE_VARIANTS.length);
    if (!photo.ready) return;
    const timer = setTimeout(() => {
      setLoaded(false);
      setAt(0);
    }, 400);
    return () => clearTimeout(timer);
  }, [look, product, texts, photo.ready, photo.url, fontsVersion]);

  useEffect(() => {
    if (!drawing || !loaded) return;
    // A short pause between two frames keeps the page answering to taps.
    const timer = setTimeout(() => {
      const picture = stage.current && posterThumbnail(stage.current, THUMB_WIDTH * 3);
      if (picture) setPictures((prev) => ({ ...prev, [drawing]: picture }));
      setAt((n) => n + 1);
    }, 30);
    return () => clearTimeout(timer);
  }, [drawing, loaded]);

  const { w, h } = FORMATS[format];

  return (
    <div className="flex flex-wrap gap-2">
      {STYLE_VARIANTS.map((s) => {
        const isSel = s.key === selected;
        const picture = pictures[s.key];
        return (
          <Button
            key={s.key}
            variant="ghost"
            aria-label={s.label}
            aria-pressed={isSel}
            onClick={() => onSelect(s.key)}
            className={cn(
              "group h-auto flex flex-col items-stretch gap-0 overflow-hidden rounded-md border bg-card p-1 text-left transition-colors hover:border-primary",
              isSel && "border-primary ring-2 ring-primary/40",
            )}
          >
            <div className="overflow-hidden rounded-sm bg-muted" style={{ width: THUMB_WIDTH, height: (THUMB_WIDTH * h) / w }}>
              {picture && <img src={picture} alt="" className="h-full w-full object-cover" />}
            </div>
            <div className="mt-1 truncate text-center text-[11px] font-medium" style={{ width: THUMB_WIDTH }}>
              {s.label}
            </div>
          </Button>
        );
      })}
      {drawing && (
        <div aria-hidden className="hidden">
          <BrandedEditor
            ref={stage}
            config={{ ...look, style: drawing }}
            product={product}
            logo={null}
            scale={(THUMB_WIDTH * 2) / w}
            mainImageUrl={photo.url}
            positions={inPlace}
            onPositionsChange={nothing}
            texts={texts}
            onTextsChange={nothing}
            editMode={false}
            locked
            onEditElement={nothing}
            onPhotoStatus={(status) => setLoaded(status !== "loading")}
          />
        </div>
      )}
    </div>
  );
}
