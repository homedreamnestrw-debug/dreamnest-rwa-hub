import { CardPreview } from "./CardPreview";
import {
  ProductData,
  RenderConfig,
} from "./templates/productCardRenderers";
import { STYLE_VARIANTS, FORMATS } from "./templates/brandTokens";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface Props {
  baseConfig: RenderConfig;
  product: ProductData | null;
  logo: HTMLImageElement | null;
  selected: RenderConfig["style"];
  onSelect: (s: RenderConfig["style"]) => void;
  orientation?: "grid" | "row";
}

export function VariationGrid({
  baseConfig,
  product,
  logo,
  selected,
  onSelect,
  orientation = "grid",
}: Props) {
  const dim = FORMATS[baseConfig.format];
  const thumbW = orientation === "row" ? 92 : 160;
  const scale = thumbW / dim.w;

  return (
    <div
      className={cn(
        orientation === "row"
          ? "flex w-full max-w-full gap-2 overflow-x-auto overflow-y-hidden pb-2 [scrollbar-width:thin]"
          : "grid grid-cols-4 gap-2",
      )}
    >
      {STYLE_VARIANTS.map((s) => {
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
              orientation === "row" && "flex-shrink-0",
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
            <div className="mt-1 truncate text-center text-[10px] font-medium">
              {s.label}
            </div>
          </Button>
        );
      })}
    </div>
  );
}
