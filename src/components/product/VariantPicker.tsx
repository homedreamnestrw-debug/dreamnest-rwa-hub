import { cn } from "@/lib/utils";
import { formatPriceRange } from "@/lib/priceRange";

type Variant = {
  attributes?: Record<string, string> | null;
  stock_quantity?: number | null;
};

interface VariantPickerProps {
  optionNames: string[];
  optionsSchema: Record<string, string[]>;
  variants: Variant[];
  selectedOptions: Record<string, string>;
  onSelect: (option: string, value: string) => void;
}

/**
 * Multi-word colour names are checked first, so "army green" or "dusty rose"
 * get a fabric-like tone instead of a bright primary colour.
 */
const COLOR_PHRASES: Record<string, string> = {
  "army green": "#4b5320", "olive green": "#6b6e3a", "bottle green": "#1f4d3a",
  "forest green": "#2f4f3a", "sage green": "#9caf88", "mint green": "#b5d8c4",
  "dark blue": "#1f2f4f", "navy blue": "#1c2541", "sky blue": "#9cc3dc",
  "light blue": "#b7cfe0", "royal blue": "#2b4c9b", "baby blue": "#bcd4e6",
  "dusty rose": "#c9a0a0", "dusty pink": "#d4a5a5", "baby pink": "#f2c9cf",
  "hot pink": "#d6457a", "light pink": "#f0c8cc", "rose gold": "#c9a18a",
  "dark grey": "#4a4a4a", "dark gray": "#4a4a4a", "light grey": "#cfcfcf",
  "light gray": "#cfcfcf", "charcoal grey": "#36393d", "off white": "#f3eee4",
  "dark brown": "#4a3324", "light brown": "#a07c5b", "wine red": "#6e2233",
  "burnt orange": "#b8581f", "mustard yellow": "#c9a03a",
};

const COLOR_WORDS: Record<string, string> = {
  white: "#f7f5f0", milk: "#f5efe6", ivory: "#f8f3e3", cream: "#f1e6cf",
  black: "#1c1c1c", gray: "#9a9a9a", grey: "#9a9a9a", silver: "#c4c4c4",
  charcoal: "#36393d", taupe: "#8b7d70", mocha: "#7b5e4b",
  red: "#a83232", crimson: "#8f1d2c", maroon: "#6a1e28", burgundy: "#6d1f2f",
  wine: "#6e2233", pink: "#e3a6b4", rose: "#c98b94", blush: "#e8c4c0",
  coral: "#e58a74", salmon: "#e59a83", apricot: "#f2c29b", peach: "#f3c4a4",
  orange: "#d9792f", sun: "#e8b54a", amber: "#d39a2c", yellow: "#e2c04f",
  mustard: "#c9a03a", gold: "#c9a646",
  green: "#4f7a56", olive: "#6b6e3a", mint: "#b5d8c4", sage: "#9caf88",
  emerald: "#2e6b4f", teal: "#2f7c7a", cyan: "#5fb3c0", turquoise: "#4fb5ad",
  blue: "#3a5f9a", navy: "#1c2541", denim: "#4a6585", sky: "#9cc3dc",
  purple: "#6b4a87", violet: "#6a4c93", lavender: "#c3b5d9", lilac: "#c8a9d4",
  plum: "#5e3a55", mauve: "#a7868f",
  brown: "#6b4a33", coffee: "#4b2e1e", chocolate: "#3f2415", tan: "#c8a982",
  beige: "#e3d3b8", khaki: "#b5a67a", camel: "#c19a6b", sand: "#d9c4a0",
  stone: "#bfb5a5", linen: "#ece3d3",
};

/** Best-effort swatch colour for a free-text colour name. */
export function swatchColor(label: string): string | null {
  const text = label.toLowerCase();
  for (const [phrase, hex] of Object.entries(COLOR_PHRASES)) {
    if (text.includes(phrase)) return hex;
  }
  const tokens = text.split(/[\s/\-_,]+/).filter(Boolean);
  let chosen: string | null = null;
  for (const t of tokens) if (COLOR_WORDS[t]) chosen = COLOR_WORDS[t];
  return chosen;
}

const isColorOption = (name: string) => /colou?r/i.test(name);

export function VariantPicker({ optionNames, optionsSchema, variants, selectedOptions, onSelect }: VariantPickerProps) {
  return (
    <div className="space-y-5">
      {optionNames.map((opt) => {
        const isColor = isColorOption(opt);
        // Sold-out values go last; otherwise keep the order set in admin.
        const valueInStock = (val: string) =>
          variants.some((v) => (v.attributes ?? {})[opt] === val && (v.stock_quantity ?? 0) > 0);
        const values = [...(optionsSchema[opt] ?? [])].sort(
          (a, b) => Number(valueInStock(b)) - Number(valueInStock(a)),
        );
        const selected = selectedOptions[opt];

        return (
          <fieldset key={opt} className="space-y-2.5">
            <legend className="flex items-baseline gap-2 text-xs uppercase tracking-[0.15em] text-muted-foreground mb-2.5">
              <span>{opt}</span>
              {selected && (
                <span className="normal-case tracking-normal text-sm text-foreground">{selected}</span>
              )}
            </legend>

            <div className={cn("flex flex-wrap", isColor ? "gap-2.5" : "gap-2")}>
              {values.map((val) => {
                const withVal = variants.filter((v) => (v.attributes ?? {})[opt] === val);
                const compatible = withVal.filter((v) =>
                  optionNames.every((n) => n === opt || !selectedOptions[n] || (v.attributes ?? {})[n] === selectedOptions[n])
                );
                const inStock = withVal.some((v) => (v.stock_quantity ?? 0) > 0);
                const compatibleInStock = compatible.some((v) => (v.stock_quantity ?? 0) > 0);
                const isSelected = selected === val;
                // Unavailable: no stock at all, or none for the other options already chosen.
                // Values stay clickable so the customer can always change their mind.
                const unavailable = !inStock || !compatibleInStock;
                const label = `${val}${!inStock ? " (out of stock)" : ""}`;

                if (isColor) {
                  const hex = swatchColor(val);
                  return (
                    <button
                      key={val}
                      type="button"
                      title={label}
                      aria-label={label}
                      aria-pressed={isSelected}
                      onClick={() => onSelect(opt, val)}
                      className={cn(
                        "relative h-9 w-9 rounded-full p-[3px] transition-all",
                        "ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        isSelected ? "ring-[1.5px] ring-foreground" : "ring-1 ring-transparent hover:ring-border",
                      )}
                    >
                      <span
                        className={cn(
                          "block h-full w-full rounded-full border border-black/10 overflow-hidden",
                          unavailable && "opacity-40",
                        )}
                        style={{ backgroundColor: hex ?? "hsl(var(--muted))" }}
                      >
                        {!hex && (
                          <span className="flex h-full w-full items-center justify-center text-[10px] font-medium text-muted-foreground">
                            {val.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                      </span>
                      {!inStock && (
                        <span
                          aria-hidden
                          className="pointer-events-none absolute left-1/2 top-1/2 h-px w-[115%] -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-foreground/60"
                        />
                      )}
                    </button>
                  );
                }

                return (
                  <button
                    key={val}
                    type="button"
                    title={label}
                    aria-pressed={isSelected}
                    onClick={() => onSelect(opt, val)}
                    className={cn(
                      "h-9 min-w-[2.75rem] rounded-md border px-3.5 text-sm transition-colors",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isSelected
                        ? "border-foreground bg-foreground text-background"
                        : "border-border bg-background text-foreground hover:border-foreground",
                      !isSelected && unavailable && "text-muted-foreground/70",
                      !isSelected && !inStock && "line-through decoration-muted-foreground/60",
                    )}
                  >
                    {val}
                    {!inStock && <span className="sr-only"> (out of stock)</span>}
                  </button>
                );
              })}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

/** Whole-number discount percentage, or 0 when there is no real discount. */
export function discountPercent(price: number, compareAtPrice?: number | null): number {
  if (!compareAtPrice || compareAtPrice <= price) return 0;
  return Math.round(((compareAtPrice - price) / compareAtPrice) * 100);
}

interface PriceTagProps {
  price: number;
  /** Highest price, when the options still open have different prices. Shows a range. */
  maxPrice?: number;
  /** Price before discount. The discount badge only shows when this is higher than price. */
  compareAtPrice?: number | null;
  format: (n: number) => string;
  /** "lg" on the product page, "sm" on product cards. */
  size?: "lg" | "sm";
  className?: string;
}

export function PriceTag({ price, maxPrice, compareAtPrice, format, size = "lg", className }: PriceTagProps) {
  const isRange = maxPrice != null && maxPrice > price;
  const pct = isRange ? 0 : discountPercent(price, compareAtPrice);
  const lg = size === "lg";

  return (
    <div className={cn("flex flex-wrap items-baseline", lg ? "gap-x-3 gap-y-1" : "gap-x-2", className)}>
      <p className={cn("font-brand font-medium", lg ? "text-3xl" : "text-lg")}>{isRange ? formatPriceRange({ min: price, max: maxPrice }) : format(price)}</p>
      {pct > 0 && (
        <>
          <p className={cn("text-muted-foreground line-through", lg ? "text-lg" : "text-xs")}>{format(compareAtPrice!)}</p>
          <span
            className={cn(
              "self-center rounded-sm bg-foreground font-medium tracking-wide text-background",
              lg ? "px-2 py-0.5 text-xs" : "px-1.5 py-px text-[10px]",
            )}
          >
            -{pct}%
          </span>
        </>
      )}
    </div>
  );
}
