import type { StyleVariant } from "./brandTokens";

export function isLuxuryFrame(style: StyleVariant) {
  return style === "emerald_silk" || style === "espresso_frame";
}

export function luxuryFrameLayout(w: number, h: number, description: boolean, features: boolean) {
  const unit = Math.min(w, h);
  const pad = w * 0.055;
  const headerH = h * 0.095;
  const titleY = headerH;
  const titleH = h * 0.065;
  const frameY = titleY + titleH + h * 0.015;
  const footerY = h * 0.87;
  const featureH = features ? h * 0.095 : 0;
  const descriptionH = description ? h * 0.09 : 0;
  const frameBottom = footerY - featureH - descriptionH - h * 0.025;
  const side = Math.min(w - pad * 2, frameBottom - frameY);
  return {
    unit, pad, headerH, titleY, titleH, footerY,
    frame: { x: (w - side) / 2, y: frameY, w: side, h: side },
    descriptionY: frameY + side + h * 0.012,
    descriptionH,
    featureY: footerY - featureH - h * 0.005,
    featureH,
  };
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
  };
}