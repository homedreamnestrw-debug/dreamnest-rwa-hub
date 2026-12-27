import { CardPreview } from "./CardPreview";
import {
  ProductData,
  RenderConfig,
} from "./templates/productCardRenderers";
import { useState } from "react";
import { STYLE_VARIANTS, FORMATS } from "./templates/brandTokens";
import { isLuxuryFrame } from "./templates/luxuryFrameLayout";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface Props {
  baseConfig: RenderConfig;
  product: ProductData | null;
  logo: HTMLImageElement | null;
  selected: RenderConfig["style"];
  onSelect: (s: RenderConfig["style"]) => void;
}

export function VariationGrid({
  baseConfig,
  product,
  logo,
  selected,
  onSelect,
}: Props) {
  const dim = FORMATS[baseConfig.format];
  const thumbW = 78;
  // Every thumbnail is a live drawing, so the other frames are drawn only when asked for.
  const [showAll, setShowAll] = useState(false);
  const frames = STYLE_VARIANTS.filter((s) => showAll || isLuxuryFrame(s.key) || s.key === selected);
  const hidden = STYLE_VARIANTS.length - frames.length;
  const scale = thumbW / dim.w;

  return (
    <div className="flex flex-wrap gap-2">
      {frames.map((s) => {
        const isSel = s.key === selected;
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
            <div
              className="overflow-hidden rounded-sm bg-muted"
              style={{ width: thumbW, height: thumbW * (dim.h / dim.w) }}
            >
              <CardPreview
                config={{ ...baseConfig, style: s.key }}
                product={product}
                logo={logo}
                scale={scale}
              />
            </div>
            <div className="mt-1 truncate text-center text-[11px] font-medium" style={{ width: thumbW }}>
              {s.label}
            </div>
          </Button>
        );
      })}
      {(hidden > 0 || showAll) && (
        <Button variant="link" className="h-auto self-center px-2" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show fewer" : `${hidden} more`}
        </Button>
      )}
    </div>
  );
}
