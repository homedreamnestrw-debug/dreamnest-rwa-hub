import type { StyleVariant } from "./brandTokens";

/** Default footer price size (1080-base px); the user can change it per poster. */
export const DEFAULT_PRICE_SIZE = 22;

export function isLuxuryFrame(style: StyleVariant) {
  return style === "emerald_silk" || style === "espresso_frame";
}

// Emerald Silk and Espresso Gold share one poster layout: left-aligned brand header, wide rounded photo frame,
// gold wave and a price | address | contact bar along the bottom.
export function luxuryFrameLayout(w: number, h: number, description: boolean, features: boolean) {
  const unit = Math.min(w, h);
  const pad = w * 0.09;
  const headerY = h * 0.03;
  const emblemH = unit * 0.07;
  const emblemW = emblemH * 160 / 118;
  const emblemX = w * 0.045;
  const dividerX = emblemX + emblemW + unit * 0.02;
  const brandX = dividerX + unit * 0.022;
  const titleY = headerY + emblemH + h * 0.01;
  const titleH = h * 0.058;
  const frameY = titleY + titleH + h * 0.01;
  // Footer pieces keep their square-post size on a 3:4 post (no bigger footer); stories keep scaling with height.
  const footUnit = h > w * 1.5 ? h : unit;
  const waveY = h - footUnit * 0.128;
  const featureH = features ? h * 0.085 : 0;
  const descriptionH = description ? h * 0.06 : 0;
  const frameBottom = waveY - h * 0.028 - featureH - descriptionH;
  const barY = h - footUnit * 0.095;
  const barH = footUnit * 0.08;
  const barW = w - pad * 2;
  return {
    unit, pad, headerY, emblemX, emblemW, emblemH, dividerX, brandX,
    titleX: pad + unit * 0.06, titleY, titleH, waveY, footUnit,
    frame: { x: pad, y: frameY, w: w - pad * 2, h: frameBottom - frameY },
    descriptionY: frameBottom + h * 0.004, descriptionH,
    featureY: frameBottom + descriptionH + h * 0.006, featureH,
    bar: { x: pad * 0.75, y: barY, h: barH, w: w - pad * 1.5,
      priceW: barW * 0.25, addressW: barW * 0.4, contactW: barW * 0.35 },
  };
}

// Posters show the street address only: drop a trailing ", Kigali, Rwanda" (or ", Kigali").
export function posterAddress(address: string) {
  return address.replace(/,\s*Kigali(\s*,\s*Rwanda)?\s*$/i, "").trim();
}

// "More Available: Duvet | Bedsheet | …": label before the colon, items split on "|".
export function parseCategoryStrip(text: string) {
  const colon = text.indexOf(":");
  const label = colon >= 0 ? text.slice(0, colon).trim() : "More Available";
  const items = (colon >= 0 ? text.slice(colon + 1) : text).split("|").map((item) => item.trim()).filter(Boolean);
  return { label: label || "More Available", items };
}

// Poster text is presentation-only; never change the catalogue selling price.
export function luxuryPriceText(price: number, showSale: boolean, salePct: number, override?: string) {
  return override ?? Math.round(showSale ? price * (1 - salePct / 100) : price).toLocaleString("en-US");
}

export function restoreTemplatePositions<T extends { positions: Record<string, { x: number; y: number }> }>(
  history: T,
  saved: T["positions"] | undefined,
): T {
  return { ...history, positions: saved ?? {} };
}

// Canvas pixels cannot resolve CSS variables; keep ink definitions in global CSS.
export function luxuryInks() {
  const css = getComputedStyle(document.documentElement);
  const ink = (name: string) => `hsl(${css.getPropertyValue(`--studio-${name}`).trim()})`;
  return {
    paper: ink("paper"), emerald: ink("emerald"), emeraldWave: ink("emerald-wave"),
    espresso: ink("espresso"), espressoWave: ink("espresso-wave"), gold: ink("gold"),
    text: ink("ink"), transparent: css.getPropertyValue("--studio-transparent").trim(),
    chocolate: ink("chocolate"), chocolateDeep: ink("chocolate-deep"), cream: ink("cream"),
    emeraldDeep: ink("emerald-deep"), creamMuted: ink("cream-muted"), goldLight: ink("gold-light"), goldMid: ink("gold-mid"), goldDeep: ink("gold-deep"),
  };
}