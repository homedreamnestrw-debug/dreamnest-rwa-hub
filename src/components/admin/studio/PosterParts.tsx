import { useEffect, useState } from "react";
import { Group, Rect, Text, Image as KImage, Shape } from "react-konva";
import Konva from "konva";
import emblemUrl from "@/assets/studio-nest-emblem.svg";
import { FONTS, BRAND_NAME } from "./templates/brandTokens";
import { luxuryInks, parseCategoryStrip } from "./templates/luxuryFrameLayout";
import { GlobeIcon, PhoneIcon, PinIcon } from "./FrameIcons";

// Shared pieces of the DreamNest poster look: the nest + DREAMNEST lockup, the gold
// wave, the price | address | contact footer and the "More Available" category strip.

export const WORDMARK_FONT = "Cormorant Garamond";
export const DETAIL_FONT = "Montserrat";
export const LOGO_FONT = "Jost";
const TAGLINE = "BEDDINGS · LITERIE · HOME DÉCOR";
const EMBLEM_RATIO = 160 / 118;

export type Inks = ReturnType<typeof luxuryInks>;
type TextHandlers = (key: string, value: string) => Record<string, unknown>;

// Same wordmark as the website header logo: Jost capitals, wide tracking,
// with the D and N about 22% taller than the other letters.
function measureWordmark(size: number) {
  const ctx = document.createElement("canvas").getContext("2d");
  const track = size * 0.42;
  let x = 0;
  const glyphs = BRAND_NAME.toUpperCase().split("").map((ch, index) => {
    const fontSize = index === 0 || index === 5 ? size * 1.22 : size;
    // Regular weight (the site uses Light): thin strokes go soft once posters are shared.
    const font = `400 ${fontSize}px "${LOGO_FONT}"`;
    if (ctx) ctx.font = font;
    const glyph = { ch, x, font };
    x += (ctx ? ctx.measureText(ch).width : fontSize * 0.62) + track;
    return glyph;
  });
  return { glyphs, width: x - track, tall: size * 1.22 };
}

export function measureLine(text: string, font: string) {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return text.length * 10;
  ctx.font = font;
  return ctx.measureText(text).width;
}

export function fitText(value: string, width: number, height: number, size: number, font: string,
  min: number, style = "normal") {
  const probe = new Konva.Text({ text: value, width, fontSize: size, fontFamily: font, fontStyle: style,
    lineHeight: 1.2, wrap: "word" });
  while (probe.height() > height && probe.fontSize() > min) probe.fontSize(probe.fontSize() - 1);
  const result = probe.fontSize();
  probe.destroy();
  return result;
}

// Single-line text: shrink until it fits the width as well as the height.
export function fitLine(value: string, width: number, height: number, size: number, font: string,
  min: number, style = "normal", spacing = 0) {
  const probe = new Konva.Text({ text: value, fontSize: Math.min(size, height), fontFamily: font, fontStyle: style,
    letterSpacing: spacing, wrap: "none" });
  while (probe.width() > width && probe.fontSize() > min) probe.fontSize(probe.fontSize() - 1);
  const result = probe.fontSize();
  probe.destroy();
  return result;
}

// Load the nest emblem and the poster fonts. Konva only re-measures text when its
// props change, so every time a web font finishes loading we bump `fontsVersion`;
// callers key their group on it to redraw with the real typefaces.
export function usePosterAssets() {
  const [emblem, setEmblem] = useState<HTMLImageElement | null>(null);
  const [fontsVersion, setFontsVersion] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.onload = () => { if (!cancelled) setEmblem(img); };
    img.src = emblemUrl;
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (!fonts) return () => { cancelled = true; };
    const bump = () => { if (!cancelled) setFontsVersion((v) => v + 1); };
    // Canvas text never asks the browser for a font, so request each one. If the
    // stylesheet that declares them is still loading, ask again once the page has loaded.
    const request = () => Promise.all([
      fonts.load(`600 40px "${WORDMARK_FONT}"`),
      fonts.load(`400 40px "${LOGO_FONT}"`),
      fonts.load(`500 20px "${LOGO_FONT}"`),
      fonts.load(`400 20px "${DETAIL_FONT}"`),
      fonts.load(`500 20px "${DETAIL_FONT}"`),
      fonts.load(`700 40px "${FONTS.serif}"`),
    ]).catch(() => undefined).finally(bump);
    fonts.addEventListener("loadingdone", bump);
    request();
    const onPageLoad = () => { request(); };
    if (document.readyState === "complete") fonts.ready.then(onPageLoad);
    else window.addEventListener("load", onPageLoad, { once: true });
    return () => {
      cancelled = true;
      fonts.removeEventListener("loadingdone", bump);
      window.removeEventListener("load", onPageLoad);
    };
  }, []);
  return { emblem, fontsVersion };
}

function lockupMetrics(emblemH: number) {
  const emblemW = emblemH * EMBLEM_RATIO;
  const dividerX = emblemW + emblemH * 0.286;
  const brandX = dividerX + emblemH * 0.314;
  const wordmark = measureWordmark(emblemH * 0.443);
  const baseline = emblemH * 0.5;
  const tagSize = emblemH * 0.151;
  const tagFont = `500 ${tagSize}px "${LOGO_FONT}"`;
  // Spread the tagline so it lines up under the full width of the wordmark.
  const tagSpacing = Math.max(tagSize * 0.18,
    (wordmark.width - measureLine(TAGLINE, tagFont)) / Math.max(1, TAGLINE.length - 1));
  const tagW = measureLine(TAGLINE, tagFont) + tagSpacing * (TAGLINE.length - 1);
  const width = brandX + Math.max(wordmark.width, tagW);
  return { emblemW, dividerX, brandX, wordmark, baseline, tagSize, tagSpacing, width };
}

export function lockupWidth(emblemH: number) {
  return lockupMetrics(emblemH).width;
}

// Nest emblem | gold divider | DREAMNEST over the tagline. `tone` picks cream text for
// dark grounds and chocolate text for light ones. `ruleTo` draws the gold rule out to
// that x (relative to the lockup), as in the luxury frame header.
export function BrandLockup({ emblem, emblemH, inks, tone = "light", ruleTo, x = 0, y = 0, opacity = 1 }: {
  emblem: HTMLImageElement | null; emblemH: number; inks: Inks; tone?: "light" | "dark";
  ruleTo?: number; x?: number; y?: number; opacity?: number;
}) {
  const m = lockupMetrics(emblemH);
  const name = tone === "light" ? inks.cream : "#3A2216";
  const tag = tone === "light" ? inks.creamMuted : "#8B6A3E";
  const goldStops = [0, inks.goldLight, 0.45, inks.goldMid, 1, inks.goldDeep];
  const rule = Math.max(1, emblemH * 0.023);
  const ruleX = m.width + emblemH * 0.5;
  const ruleY = m.baseline - m.wordmark.tall * 0.36;
  return <Group x={x} y={y} opacity={opacity}>
    {emblem && <KImage image={emblem} x={0} y={0} width={m.emblemW} height={emblemH} />}
    <Rect x={m.dividerX} y={emblemH * 0.04} width={rule} height={emblemH * 0.92}
      fillLinearGradientStartPoint={{ x: 0, y: 0 }} fillLinearGradientEndPoint={{ x: 0, y: emblemH }}
      fillLinearGradientColorStops={goldStops} />
    <Shape x={m.brandX} y={0} width={m.wordmark.width} height={m.baseline}
      sceneFunc={(ctx) => {
        ctx.setAttr("textBaseline", "alphabetic");
        ctx.setAttr("fillStyle", name);
        for (const glyph of m.wordmark.glyphs) {
          ctx.setAttr("font", glyph.font);
          ctx.fillText(glyph.ch, glyph.x, m.baseline);
        }
      }}
      hitFunc={(ctx, shape) => {
        ctx.beginPath(); ctx.rect(0, m.baseline - m.wordmark.tall, m.wordmark.width, m.wordmark.tall); ctx.closePath();
        ctx.fillStrokeShape(shape);
      }} />
    <Text text={TAGLINE} x={m.brandX} y={m.baseline + emblemH * 0.17} fontFamily={LOGO_FONT} fontStyle="500"
      fontSize={m.tagSize} letterSpacing={m.tagSpacing} fill={tag} />
    {ruleTo !== undefined && ruleTo > ruleX && <Rect x={ruleX} y={ruleY} height={rule} width={ruleTo - ruleX}
      fillLinearGradientStartPoint={{ x: 0, y: 0 }} fillLinearGradientEndPoint={{ x: (ruleTo - ruleX) * 1.2, y: 0 }}
      fillLinearGradientColorStops={[0, inks.goldMid, 0.7, inks.goldLight, 1, "rgba(243,223,174,0)"]} />}
  </Group>;
}

// Gold ribbon from the original poster: thick at the sides, a fine line across the middle.
// `y` is the ribbon's centre line. Instagram's profile grid shows a square post as a centred
// 3:4 crop (12.5% cut from each side), so the ribbon is a flat band from each edge to that crop
// line and only waves between them. Its height, thickness and colour are then the same at both
// post edges (carousel swipes) and at both crop lines (profile grid), and the pieces join up.
export const WAVE_GRID_CROP = 0.125;
const WAVE_EDGE_TOP = -0.012;
const WAVE_EDGE_BOTTOM = 0.011;
export function GoldWave({ w, h, y, inks }: { w: number; h: number; y: number; inks: Inks }) {
  const c = WAVE_GRID_CROP;
  return <Shape fillLinearGradientStartPoint={{ x: 0, y: 0 }} fillLinearGradientEndPoint={{ x: w, y: 0 }}
    fillLinearGradientColorStops={[0, inks.goldMid, c, inks.goldMid, 0.33, inks.goldLight, 0.55, inks.goldMid,
      0.75, inks.goldLight, 1 - c, inks.goldMid, 1, inks.goldMid]}
    sceneFunc={(ctx, shape) => {
      const at = (f: number) => y + h * f;
      const T = WAVE_EDGE_TOP;
      const B = WAVE_EDGE_BOTTOM;
      ctx.beginPath(); ctx.moveTo(-10, at(T)); ctx.lineTo(w * c, at(T));
      ctx.bezierCurveTo(w * 0.3, at(T), w * 0.36, at(0.009), w * 0.5, at(0.0175));
      ctx.bezierCurveTo(w * 0.64, at(0.026), w * 0.7, at(T), w * (1 - c), at(T));
      ctx.lineTo(w + 10, at(T)); ctx.lineTo(w + 10, at(B)); ctx.lineTo(w * (1 - c), at(B));
      ctx.bezierCurveTo(w * 0.7, at(B), w * 0.64, at(0.0285), w * 0.5, at(0.021));
      ctx.bezierCurveTo(w * 0.36, at(0.0135), w * 0.3, at(B), w * c, at(B));
      ctx.lineTo(-10, at(B));
      ctx.closePath(); ctx.fillStrokeShape(shape);
    }} />;
}

export interface FooterBar { h: number; priceW: number; addressW: number; contactW: number }

// Price | pin + address | phone and website, with gold dividers and cream text.
export function PosterFooter({ bar, unit, inks, ground, price, address, phone, web,
  showPrice, showAddress, showPhone, showWeb, priceSize, textHandlers }: {
  bar: FooterBar; unit: number; inks: Inks; ground: string;
  price: string; address: string; phone: string; web: string;
  showPrice: boolean; showAddress: boolean; showPhone: boolean; showWeb: boolean;
  priceSize: number; textHandlers: TextHandlers;
}) {
  const min = unit * 0.012;
  const icon = unit * 0.03;
  const detail = unit * 0.021;
  const columns = [bar.priceW, bar.addressW, bar.contactW];
  const colX = (index: number) => columns.slice(0, index).reduce((sum, value) => sum + value, 0);
  // Break after the building name ("Kigali City Tower,\nKN 81 St") unless the text already has line breaks.
  const addressLines = address.includes("\n") ? address : address.replace(", ", ",\n");
  const spacing = unit * 0.0008;
  return <>
    {showPrice && <Text text={price} width={bar.priceW - unit * 0.02} height={bar.h} verticalAlign="middle"
      wrap="none" fontFamily={FONTS.serif} fontStyle="700" fill={inks.cream}
      fontSize={fitLine(price, bar.priceW - unit * 0.03, bar.h * 0.7, priceSize, FONTS.serif, min, "700")}
      {...textHandlers("price", price)} />}
    {[1, 2].filter((index) => colX(index) > 0).map((index) => <Rect key={index} x={colX(index)} y={bar.h * 0.15} width={Math.max(1, unit * 0.0016)}
      height={bar.h * 0.7} fill={inks.goldDeep} />)}
    {showAddress && <Group x={colX(1) + unit * 0.04} y={0}>
      <Group y={(bar.h - icon) / 2}><PinIcon size={icon} color={inks.cream} hole={ground} /></Group>
      <Text text={addressLines} x={icon + unit * 0.014} width={bar.addressW - icon - unit * 0.1} height={bar.h}
        verticalAlign="middle" fontFamily={DETAIL_FONT} lineHeight={1.25} fill={inks.cream}
        fontSize={fitText(addressLines, bar.addressW - icon - unit * 0.1, bar.h * 0.9, detail, DETAIL_FONT, min)}
        {...textHandlers("address", address)} />
    </Group>}
    <Group x={colX(2) + unit * 0.045} y={0}>
      {showPhone && <Group y={showWeb ? bar.h * 0.08 : (bar.h - icon) / 2}>
        <PhoneIcon size={icon * 0.9} color={inks.cream} />
        <Text text={phone} x={icon + unit * 0.014} width={bar.contactW - icon - unit * 0.06} height={icon * 0.9}
          verticalAlign="middle" wrap="none" fontFamily={DETAIL_FONT} letterSpacing={spacing} fill={inks.cream}
          fontSize={fitLine(phone, bar.contactW - icon - unit * 0.07, icon * 0.9, detail, DETAIL_FONT, min, "normal", spacing)}
          {...textHandlers("actionPhone", phone)} />
      </Group>}
      {showWeb && <Group y={showPhone ? bar.h * 0.08 + icon * 1.35 : (bar.h - icon) / 2}>
        <GlobeIcon size={icon * 0.9} color={inks.cream} />
        <Text text={web} x={icon + unit * 0.014} width={bar.contactW - icon - unit * 0.06} height={icon * 0.9}
          verticalAlign="middle" wrap="none" fontFamily={DETAIL_FONT} letterSpacing={spacing} fill={inks.cream}
          fontSize={fitLine(web, bar.contactW - icon - unit * 0.07, icon * 0.9, detail, DETAIL_FONT, min, "normal", spacing)}
          {...textHandlers("actionWeb", web)} />
      </Group>}
    </Group>
  </>;
}

// Chocolate band across the very top of the poster with gold hairlines: a gold
// "MORE AVAILABLE:" label, cream category names and gold separators, shrunk to fit the width.
export function CategoryStrip({ text, w, height, unit, inks, baseSize, onDblClick }: {
  text: string; w: number; height: number; unit: number; inks: Inks; baseSize: number;
  onDblClick?: (event: Konva.KonvaEventObject<MouseEvent>) => void;
}) {
  const { label, items } = parseCategoryStrip(text);
  const sep = "   |   ";
  const labelText = `${label.toUpperCase()}:  `;
  const measure = (size: number) => {
    const labelFont = `500 ${size}px "${LOGO_FONT}"`;
    const itemFont = `400 ${size}px "${DETAIL_FONT}"`;
    const spacing = size * 0.12;
    const labelW = measureLine(labelText, labelFont) + spacing * labelText.length;
    const parts = items.map((item) => measureLine(item, itemFont));
    const sepW = measureLine(sep, itemFont);
    const total = labelW + parts.reduce((a, b) => a + b, 0) + sepW * Math.max(0, items.length - 1);
    return { labelW, parts, sepW, total, spacing };
  };
  let size = Math.min(baseSize, height * 0.42);
  let m = measure(size);
  const maxW = w * 0.94;
  if (m.total > maxW) { size = Math.max(unit * 0.01, size * maxW / m.total); m = measure(size); }
  let x = (w - m.total) / 2;
  const nodes: JSX.Element[] = [];
  nodes.push(<Text key="label" text={labelText} x={x} width={m.labelW + 2} height={height} verticalAlign="middle"
    fontFamily={LOGO_FONT} fontStyle="500" fontSize={size} letterSpacing={m.spacing} fill={inks.goldLight} wrap="none" />);
  x += m.labelW;
  items.forEach((item, index) => {
    if (index > 0) {
      nodes.push(<Text key={`s${index}`} text={sep} x={x} height={height} verticalAlign="middle" wrap="none"
        fontFamily={DETAIL_FONT} fontSize={size} fill={inks.goldMid} />);
      x += m.sepW;
    }
    nodes.push(<Text key={`i${index}`} text={item} x={x} height={height} verticalAlign="middle" wrap="none"
      fontFamily={DETAIL_FONT} fontSize={size} fill={inks.cream} />);
    x += m.parts[index];
  });
  const line = Math.max(1, unit * 0.0016);
  return <Group onDblClick={onDblClick} onDblTap={onDblClick}>
    <Rect width={w} height={height} fillLinearGradientStartPoint={{ x: 0, y: 0 }}
      fillLinearGradientEndPoint={{ x: w, y: 0 }}
      fillLinearGradientColorStops={[0, inks.chocolateDeep, 0.5, inks.chocolate, 1, inks.chocolateDeep]} />
    <Rect y={height - line * 2} width={w} height={line * 2} fillLinearGradientStartPoint={{ x: 0, y: 0 }}
      fillLinearGradientEndPoint={{ x: w, y: 0 }}
      fillLinearGradientColorStops={[0, inks.goldDeep, 0.5, inks.goldLight, 1, inks.goldDeep]} />
    {nodes}
  </Group>;
}

/** A photo that fills its box, cut off at the sides or at the top and bottom. */
export function CoverPhoto({ image, w, h, zoom, offsetX, offsetY }: {
  image?: HTMLImageElement; w: number; h: number; zoom: number; offsetX: number; offsetY: number;
}) {
  if (!image) return null;
  const fit = Math.max(w / image.width, h / image.height) * zoom;
  const iw = image.width * fit;
  const ih = image.height * fit;
  const x = (w - iw) / 2 + w * offsetX / 100;
  const y = (h - ih) / 2 + h * offsetY / 100;
  // Draw with high-quality resampling: the browser default ("low") makes large
  // product photos look soft and grainy once they are scaled into the frame.
  return <Shape x={x} y={y} width={iw} height={ih}
    sceneFunc={(ctx) => {
      ctx.setAttr("imageSmoothingEnabled", true);
      ctx.setAttr("imageSmoothingQuality", "high");
      ctx.drawImage(image, 0, 0, iw, ih);
    }}
    hitFunc={(ctx, shape) => { ctx.beginPath(); ctx.rect(0, 0, iw, ih); ctx.closePath(); ctx.fillStrokeShape(shape); }} />;
}

const goldStops = (inks: Inks) => [0, inks.goldLight, 0.45, inks.goldMid, 1, inks.goldDeep];

/** Green or chocolate, darker towards the edges. */
export function LuxuryGround({ w, h, ground, groundDeep }: { w: number; h: number; ground: string; groundDeep: string }) {
  return <Rect width={w} height={h} fillRadialGradientStartPoint={{ x: w / 2, y: h * 0.42 }}
    fillRadialGradientEndPoint={{ x: w / 2, y: h * 0.42 }} fillRadialGradientStartRadius={0}
    fillRadialGradientEndRadius={Math.max(w, h) * 0.75}
    fillRadialGradientColorStops={[0, ground, 1, groundDeep]} />;
}

/** Thick gold outer ring and fine cream inner line of the rounded frame. */
export function GoldRing({ w, h, radius, unit, inks }: { w: number; h: number; radius: number; unit: number; inks: Inks }) {
  const inset = unit * 0.0066;
  return <>
    <Rect width={w} height={h} cornerRadius={radius} strokeWidth={unit * 0.0075}
      strokeLinearGradientStartPoint={{ x: 0, y: 0 }} strokeLinearGradientEndPoint={{ x: w, y: h }}
      strokeLinearGradientColorStops={goldStops(inks)} />
    <Rect x={inset} y={inset} width={w - inset * 2} height={h - inset * 2}
      cornerRadius={radius - inset} stroke={inks.cream} strokeWidth={unit * 0.0022} opacity={0.9} />
  </>;
}

const badgeLook = (label: string, unit: number) => {
  const size = unit * 0.022;
  const spacing = size * 0.06;
  return { size, spacing, h: unit * 0.048,
    w: measureLine(label, `500 ${size}px "${DETAIL_FONT}"`) + spacing * label.length + unit * 0.044 };
};

export const goldBadgeWidth = (label: string, unit: number) => badgeLook(label, unit).w;

export function GoldBadge({ label, x = 0, y = 0, unit, inks, color }: {
  label: string; x?: number; y?: number; unit: number; inks: Inks; color: string;
}) {
  const badge = badgeLook(label, unit);
  return <Group x={x} y={y}>
    <Rect width={badge.w} height={badge.h} cornerRadius={badge.h / 2}
      fillLinearGradientStartPoint={{ x: 0, y: 0 }} fillLinearGradientEndPoint={{ x: badge.w, y: badge.h }}
      fillLinearGradientColorStops={goldStops(inks)} />
    <Text text={label} width={badge.w} height={badge.h} align="center" verticalAlign="middle" wrap="none"
      fontSize={badge.size} letterSpacing={badge.spacing} fontFamily={DETAIL_FONT} fontStyle="500" fill={color} />
  </Group>;
}
