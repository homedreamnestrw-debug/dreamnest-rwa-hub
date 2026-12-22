export const COLORS = {
  warmWhite: "#FAFAF8",
  cream: "#F5F0E8",
  terracotta: "#C17A5A",
  taupe: "#8B7355",
  charcoal: "#2C2C2A",
  dustyRose: "#D4A5A0",
  forest: "#4A6B52",
  midnight: "#1F2A44",
  teal: "#1F8A93",
  // Luxury shades (value = the frame's ground colour; see LUXURY_SHADES)
  espresso: "#3A2216",
  champagne: "#EFE3CB",
  ivoryGold: "#F7F1E6",
  emeraldGold: "#173B2C",
  noirGold: "#161311",
} as const;

export type ColorKey = keyof typeof COLORS;

/** Luxury shades recolour the whole frame: ground, text, gold accent and the secondary panel. */
export interface LuxuryShade { ground: string; ink: string; accent: string; panel: string; dark: boolean }
export const LUXURY_SHADES: Partial<Record<ColorKey, LuxuryShade>> = {
  espresso: { ground: "#3A2216", ink: "#F7F1E6", accent: "#C9A061", panel: "#F3E8D6", dark: true },
  champagne: { ground: "#EFE3CB", ink: "#3A2216", accent: "#B8893F", panel: "#F9F3E8", dark: false },
  ivoryGold: { ground: "#F7F1E6", ink: "#2B1A10", accent: "#B8893F", panel: "#EBDDC2", dark: false },
  emeraldGold: { ground: "#173B2C", ink: "#F3E6CC", accent: "#C9A061", panel: "#F3E8D6", dark: true },
  noirGold: { ground: "#161311", ink: "#F3E6CC", accent: "#C9A061", panel: "#F3E8D6", dark: true },
};

export const COLOR_OPTIONS: { key: ColorKey; label: string; group?: "luxury" }[] = [
  { key: "espresso", label: "Espresso & Gold", group: "luxury" },
  { key: "champagne", label: "Champagne Gold", group: "luxury" },
  { key: "ivoryGold", label: "Ivory & Gold", group: "luxury" },
  { key: "emeraldGold", label: "Emerald & Gold", group: "luxury" },
  { key: "noirGold", label: "Noir & Gold", group: "luxury" },
  { key: "terracotta", label: "Warm Terracotta" },
  { key: "charcoal", label: "Deep Charcoal" },
  { key: "cream", label: "Soft Cream" },
  { key: "dustyRose", label: "Dusty Rose" },
  { key: "forest", label: "Forest Green" },
  { key: "midnight", label: "Midnight Blue" },
];

export const FONTS = {
  serif: "Playfair Display",
  sans: "Inter",
  display: "Inter",
  script: "Dancing Script",
  editorial: "Playfair Display",
  maison: "Jost",
  luxurySerif: "Cormorant Garamond",
} as const;

export type FontKey = keyof typeof FONTS;

export const FONT_OPTIONS: { key: FontKey; label: string; weight: number; group?: "luxury" }[] = [
  { key: "maison", label: "DreamNest Logo (Maison caps)", weight: 400, group: "luxury" },
  { key: "luxurySerif", label: "Luxury Serif (Cormorant)", weight: 600, group: "luxury" },
  { key: "serif", label: "Elegant Serif", weight: 600 },
  { key: "sans", label: "Modern Sans-serif", weight: 500 },
  { key: "display", label: "Bold Display", weight: 900 },
  { key: "script", label: "Soft Script", weight: 700 },
  { key: "editorial", label: "Editorial Minimal", weight: 400 },
];

export type PlatformFormat = "ig_grid" | "ig_post" | "ig_story" | "whatsapp" | "fb_post";

export const FORMATS: Record<
  PlatformFormat,
  { w: number; h: number; label: string; short: string }
> = {
  // 3:4 is the shape of Instagram's profile grid tiles, so the whole poster shows there and in the feed.
  ig_grid: { w: 1080, h: 1440, label: "Instagram Post 3:4 (full in profile grid)", short: "IG 3:4" },
  ig_post: { w: 1080, h: 1080, label: "Instagram Square (grid crops the sides)", short: "IG Square" },
  ig_story: { w: 1080, h: 1920, label: "IG Story / TikTok", short: "Story" },
  whatsapp: { w: 800, h: 800, label: "WhatsApp Catalogue", short: "WhatsApp" },
  fb_post: { w: 1200, h: 630, label: "Facebook Post", short: "Facebook" },
};

export type StyleVariant =
  | "editorial"
  | "editorial_soft"
  | "magazine"
  | "bold_banner"
  | "catalogue"
  | "ribbon"
  | "minimal_poster"
  | "split_dark"
  | "invitation"
  | "product_focus"
  | "mirror_reflection"
  | "emerald_silk"
  | "espresso_frame"
  | "image_only";

export const STYLE_VARIANTS: { key: StyleVariant; label: string }[] = [
  { key: "emerald_silk", label: "Emerald Silk" },
  { key: "espresso_frame", label: "Espresso Gold" },
  { key: "editorial", label: "Editorial Frame" },
  { key: "editorial_soft", label: "Editorial Soft" },
  { key: "magazine", label: "Magazine Stack" },
  { key: "bold_banner", label: "Bold Banner" },
  { key: "catalogue", label: "Catalogue Hero" },
  { key: "ribbon", label: "Image Ribbon" },
  { key: "minimal_poster", label: "Minimal Poster" },
  { key: "split_dark", label: "Split Dark" },
  { key: "invitation", label: "Invitation Frame" },
  { key: "product_focus", label: "Product Focus" },
  { key: "mirror_reflection", label: "Mirror Reflection" },
  { key: "image_only", label: "Pure Product" },
];

export const SOFT_GOLD = "#D4A24A";

export type LogoPosition =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"
  | "center";

export type TextPosition = "top" | "center" | "bottom";

export const TAGLINE = "Sweet dreams start with the perfect bedding...";
export const SITE_URL = "dreamnestrw.com";
export const WHATSAPP_NUMBER = "0788 742 122";
export const BRAND_NAME = "DreamNest";
