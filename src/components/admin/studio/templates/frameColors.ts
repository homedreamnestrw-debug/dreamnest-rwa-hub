import { COLORS, type ColorKey, LUXURY_SHADES, type StyleVariant } from "./brandTokens";

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

/** Large letters stay easy to read from about this contrast. */
const READABLE = 2.9;

/** The colour a shade gives to a name that stands on the photo itself. */
const nameOnPhoto = (color: ColorKey) => (color === "champagne" ? "#E9CD94" : COLORS[color]);

export interface FrameColors {
  /** The photo fills the whole poster, so the text stands on it. */
  photoFills: boolean;
  ground: string;
  /** Colour of the product name and the tagline. */
  ink: string;
  /** What is behind the text is dark, or has to be made dark. */
  dark: boolean;
}

/** Colours of the frames that follow the colour shade (all but Emerald Silk and Espresso Gold). */
export function frameColors(style: StyleVariant, color: ColorKey): FrameColors {
  if (style === "editorial_soft" || style === "product_focus" || style === "image_only") {
    const ink = nameOnPhoto(color);
    return { photoFills: true, ground: COLORS.warmWhite, ink, dark: contrast(ink, "#000000") > contrast(ink, "#FFFFFF") };
  }
  const shade = LUXURY_SHADES[color];
  if (shade) return { photoFills: false, ground: shade.ground, ink: shade.ink, dark: shade.dark };
  // A classic shade colours the name. The ground turns light or dark when the name would not show on it.
  const ink = COLORS[color];
  const usual = style === "catalogue" ? COLORS.charcoal : COLORS.cream;
  const other = style === "catalogue" ? COLORS.cream : COLORS.charcoal;
  const ground = contrast(ink, usual) >= READABLE ? usual : other;
  return { photoFills: false, ground, ink, dark: ground === COLORS.charcoal };
}
