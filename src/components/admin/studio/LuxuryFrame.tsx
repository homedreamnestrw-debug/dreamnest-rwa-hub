import { useEffect, useState } from "react";
import { Group, Rect, Text, Image as KImage, Line, Shape } from "react-konva";
import Konva from "konva";
import emblemUrl from "@/assets/studio-nest-emblem.svg";
import { FONTS, BRAND_NAME, WHATSAPP_NUMBER, SITE_URL } from "./templates/brandTokens";
import { luxuryInks, luxuryPriceText, luxuryFrameLayout } from "./templates/luxuryFrameLayout";
import { GlobeIcon, PhoneIcon, PillarIcon, PinIcon } from "./FrameIcons";
import type { ProductData, RenderConfig } from "./templates/productCardRenderers";
import type { ElementPositions, ElementTexts } from "./BrandedEditor";

export interface LuxuryFrameProps {
  config: RenderConfig;
  product: ProductData | null;
  logo: HTMLImageElement | null;
  image?: HTMLImageElement;
  satellites?: (HTMLImageElement | undefined)[];
  w: number;
  h: number;
  texts?: ElementTexts;
  positions?: ElementPositions;
  editMode?: boolean;
  locked?: boolean;
  onPositionsChange?: (value: ElementPositions) => void;
  onEdit?: (key: string, text: string, rect: { x: number; y: number; w: number; h: number }) => void;
  onSwapImage?: (index: number) => void;
}

const WORDMARK_FONT = "Cormorant Garamond";
const DETAIL_FONT = "Montserrat";
const LOGO_FONT = "Jost";
const TAGLINE = "BEDDINGS · LITERIE · HOME DÉCOR";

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

function measureLine(text: string, font: string) {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return text.length * 10;
  ctx.font = font;
  return ctx.measureText(text).width;
}

// Load the nest emblem and the poster fonts. Konva only re-measures text when its
// props change, so every time a web font finishes loading we bump `fontsVersion`
// and remount the poster with the real typefaces (preview and downloaded image).
function usePosterAssets() {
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

function CoverPhoto({ image, w, h, zoom, offsetX, offsetY }: {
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

// Emerald Silk (green) and Espresso Gold (chocolate) share this poster layout;
// only the background inks differ.
export function LuxuryFrame({ config, product, image, satellites = [], w, h,
  texts = {}, positions = {}, editMode = false, locked = true,
  onPositionsChange, onEdit, onSwapImage }: LuxuryFrameProps) {
  const { emblem, fontsVersion } = usePosterAssets();
  const inks = luxuryInks();
  const emerald = config.style === "emerald_silk";
  const ground = emerald ? inks.emeraldWave : inks.chocolate;
  const groundDeep = emerald ? inks.emeraldDeep : inks.chocolateDeep;
  const o = config.overlays;
  const L = luxuryFrameLayout(w, h, o.showDescription, o.showFeatureBar);
  const { unit, frame, bar } = L;
  const goldStops = [0, inks.goldLight, 0.45, inks.goldMid, 1, inks.goldDeep];
  const t = (key: string, fallback: string) => texts[key] ?? fallback;
  const drag = (key: string) => ({
    draggable: !locked && Boolean(onPositionsChange),
    onDragEnd: (event: Konva.KonvaEventObject<DragEvent>) => onPositionsChange?.({
      ...positions, [key]: { x: event.target.x(), y: event.target.y() },
    }),
  });
  const position = (key: string, x: number, y: number) => positions[key] ?? { x, y };
  const edit = (key: string, value: string) => (event: Konva.KonvaEventObject<MouseEvent>) => {
    if (!editMode || !onEdit) return;
    const stage = event.target.getStage();
    if (!stage) return;
    const rect = event.target.getClientRect();
    const origin = stage.container().getBoundingClientRect();
    onEdit(key, value, { x: origin.left + rect.x, y: origin.top + rect.y,
      w: Math.max(rect.width, 120), h: Math.max(rect.height, 24) });
  };
  const textHandlers = (key: string, value: string) => ({ onDblClick: edit(key, value), onDblTap: edit(key, value) });
  const fitText = (value: string, width: number, height: number, size: number, font: string, style = "normal") => {
    const probe = new Konva.Text({ text: value, width, fontSize: size, fontFamily: font, fontStyle: style,
      lineHeight: 1.2, wrap: "word" });
    while (probe.height() > height && probe.fontSize() > unit * 0.012) probe.fontSize(probe.fontSize() - 1);
    const result = probe.fontSize();
    probe.destroy();
    return result;
  };
  // Single-line text: shrink until it fits the width as well as the height.
  const fitLine = (value: string, width: number, height: number, size: number, font: string, style = "normal", spacing = 0) => {
    const probe = new Konva.Text({ text: value, fontSize: Math.min(size, height), fontFamily: font, fontStyle: style,
      letterSpacing: spacing, wrap: "none" });
    while (probe.width() > width && probe.fontSize() > unit * 0.012) probe.fontSize(probe.fontSize() - 1);
    const result = probe.fontSize();
    probe.destroy();
    return result;
  };
  const textSize = (size: number) => size * unit / 1080;

  const title = t("productName", product?.name ?? "");
  const description = t("description", product?.description ?? "");
  const price = product ? luxuryPriceText(product.price, o.showSale, o.salePct, texts.price) : t("price", "");
  const address = t("address", o.addressText);
  // Break after the building name ("Kigali City Tower,\nKN 81 St") unless the text already has line breaks.
  const addressLines = address.includes("\n") ? address : address.replace(", ", ",\n");
  const phone = t("actionPhone", o.phoneText ?? WHATSAPP_NUMBER);
  const web = t("actionWeb", SITE_URL);
  const showAddress = o.luxuryShowAddress ?? true;
  const gallery = o.galleryView ? satellites.slice(0, o.gallerySatCount) : [];
  const radius = unit * 0.045;
  const inset = unit * 0.012;
  const galleryH = gallery.length ? frame.h * 0.2 : 0;
  const photo = { x: inset, y: inset, w: frame.w - inset * 2, h: frame.h - inset * 2 - galleryH };

  const wordmark = measureWordmark(unit * 0.036);
  const baseline = L.emblemH * 0.5;
  const tagSize = unit * 0.0122;
  const tagFont = `500 ${tagSize}px "${LOGO_FONT}"`;
  // Spread the tagline so it lines up under the full width of the wordmark.
  const tagSpacing = Math.max(tagSize * 0.18,
    (wordmark.width - measureLine(TAGLINE, tagFont)) / Math.max(1, TAGLINE.length - 1));
  const tagW = measureLine(TAGLINE, tagFont) + tagSpacing * (TAGLINE.length - 1);
  const ruleX = L.brandX + Math.max(wordmark.width, tagW) + unit * 0.035;
  const ruleY = baseline - wordmark.tall * 0.36;

  const icon = unit * 0.03;
  const detail = unit * 0.021;
  const columns = [bar.priceW, bar.addressW, bar.contactW];
  const colX = (index: number) => columns.slice(0, index).reduce((sum, value) => sum + value, 0);

  // Remount once the fonts arrive: Konva only measures and draws text when its props change.
  return <Group key={`fonts-${fontsVersion}`}>
    <Rect width={w} height={h} fillRadialGradientStartPoint={{ x: w / 2, y: h * 0.42 }}
      fillRadialGradientEndPoint={{ x: w / 2, y: h * 0.42 }} fillRadialGradientStartRadius={0}
      fillRadialGradientEndRadius={Math.max(w, h) * 0.75}
      fillRadialGradientColorStops={[0, ground, 1, groundDeep]} />

    {/* Brand header: nest emblem | gold divider | DreamNest + tagline, then a gold rule to the edge. */}
    {o.showLogo && <Group {...position("logo", 0, L.headerY)} {...drag("logo")} opacity={o.logoOpacity / 100}>
      {emblem && <KImage image={emblem} x={L.emblemX} y={0} width={L.emblemW} height={L.emblemH} />}
      <Rect x={L.dividerX} y={L.emblemH * 0.04} width={Math.max(1, unit * 0.0016)} height={L.emblemH * 0.92}
        fillLinearGradientStartPoint={{ x: 0, y: 0 }} fillLinearGradientEndPoint={{ x: 0, y: L.emblemH }}
        fillLinearGradientColorStops={goldStops} />
      <Shape x={L.brandX} y={0} width={wordmark.width} height={baseline}
        sceneFunc={(ctx) => {
          ctx.setAttr("textBaseline", "alphabetic");
          ctx.setAttr("fillStyle", inks.cream);
          for (const glyph of wordmark.glyphs) {
            ctx.setAttr("font", glyph.font);
            ctx.fillText(glyph.ch, glyph.x, baseline);
          }
        }}
        hitFunc={(ctx, shape) => {
          ctx.beginPath(); ctx.rect(0, baseline - wordmark.tall, wordmark.width, wordmark.tall); ctx.closePath();
          ctx.fillStrokeShape(shape);
        }} />
      <Text text={TAGLINE} x={L.brandX} y={baseline + L.emblemH * 0.17} fontFamily={LOGO_FONT} fontStyle="500"
        fontSize={tagSize} letterSpacing={tagSpacing} fill={inks.creamMuted} />
      <Rect x={ruleX} y={ruleY} height={Math.max(1, unit * 0.0016)}
        width={Math.max(0, w - L.emblemX - ruleX)}
        fillLinearGradientStartPoint={{ x: 0, y: 0 }} fillLinearGradientEndPoint={{ x: w * 0.6, y: 0 }}
        fillLinearGradientColorStops={[0, inks.goldMid, 0.7, inks.goldLight, 1, "rgba(243,223,174,0)"]} />
    </Group>}

    {o.showName && <Group {...position("productName", L.titleX, L.titleY)} {...drag("productName")}>
      <Text text={title} width={w - L.titleX - L.pad} height={L.titleH} verticalAlign="middle" wrap="none"
        ellipsis fontFamily={WORDMARK_FONT} fontStyle="600" fill={inks.cream}
        shadowColor="black" shadowOpacity={0.35} shadowBlur={unit * 0.006} shadowOffsetY={unit * 0.002}
        fontSize={fitText(title, w - L.titleX - L.pad, L.titleH, textSize((o.luxuryTitleSize ?? 34) * 1.25), WORDMARK_FONT, "600")}
        {...textHandlers("productName", title)} />
    </Group>}

    {/* Rounded photo frame: thick gold outer ring, fine cream inner line. */}
    <Group {...position("productImage", frame.x, frame.y)} {...drag("productImage")}>
      <Rect width={frame.w} height={frame.h} cornerRadius={radius} fill={groundDeep}
        shadowColor="black" shadowOpacity={0.45} shadowBlur={unit * 0.03} shadowOffsetY={unit * 0.008} />
      <Group x={photo.x} y={photo.y} clipFunc={(ctx) => {
        ctx.beginPath(); ctx.roundRect(0, 0, photo.w, photo.h, radius - inset); ctx.closePath();
      }}>
        <Rect width={photo.w} height={photo.h} fill={inks.paper} />
        <CoverPhoto image={image} w={photo.w} h={photo.h} zoom={o.mainImageZoom}
          offsetX={o.mainImageOffsetX} offsetY={o.mainImageOffsetY} />
      </Group>
      {gallery.map((img, index) => {
        const cellW = photo.w / gallery.length;
        return <Group key={index} x={photo.x + index * cellW} y={photo.y + photo.h + inset * 0.5}
          clipFunc={(ctx) => { ctx.rect(inset * 0.25, 0, cellW - inset * 0.5, galleryH - inset); }}
          onClick={() => onSwapImage?.(index)} onTap={() => onSwapImage?.(index)}>
          <CoverPhoto image={img} w={cellW} h={galleryH - inset} zoom={1} offsetX={0} offsetY={0} />
        </Group>;
      })}
      <Rect width={frame.w} height={frame.h} cornerRadius={radius} strokeWidth={unit * 0.0075}
        strokeLinearGradientStartPoint={{ x: 0, y: 0 }} strokeLinearGradientEndPoint={{ x: frame.w, y: frame.h }}
        strokeLinearGradientColorStops={goldStops} />
      <Rect x={inset * 0.55} y={inset * 0.55} width={frame.w - inset * 1.1} height={frame.h - inset * 1.1}
        cornerRadius={radius - inset * 0.55} stroke={inks.cream} strokeWidth={unit * 0.0022} opacity={0.9} />
    </Group>

    {o.showSale && <Group x={frame.x + unit * 0.035} y={frame.y + unit * 0.035}>
      <Rect width={unit * 0.15} height={unit * 0.048} cornerRadius={unit * 0.024}
        fillLinearGradientStartPoint={{ x: 0, y: 0 }} fillLinearGradientEndPoint={{ x: unit * 0.15, y: unit * 0.048 }}
        fillLinearGradientColorStops={goldStops} />
      <Text text={`${o.salePct}% OFF`} width={unit * 0.15} height={unit * 0.048} align="center" verticalAlign="middle"
        fontSize={unit * 0.022} fontFamily={DETAIL_FONT} fontStyle="500" fill={groundDeep} />
    </Group>}

    {o.showDescription && <Group {...position("description", L.pad, L.descriptionY)} {...drag("description")}>
      <Text text={description} width={w - L.pad * 2} height={L.descriptionH} align="center" verticalAlign="middle"
        fontFamily={WORDMARK_FONT} fontStyle="italic" lineHeight={1.2} fill={inks.cream}
        fontSize={fitText(description, w - L.pad * 2, L.descriptionH, textSize(o.luxuryDescriptionSize ?? 22), WORDMARK_FONT)}
        {...textHandlers("description", description)} />
    </Group>}

    {o.showFeatureBar && <Group {...position("featureBar", L.pad, L.featureY)} {...drag("featureBar")}>
      {o.featureBarItems.map((label, index) => {
        const col = (w - L.pad * 2) / Math.max(1, o.featureBarItems.length);
        const key = `featureBar_${index}`;
        const value = t(key, label);
        const iconSize = Math.min(unit * 0.036, col * 0.18);
        const textH = L.featureH - iconSize - h * 0.01;
        return <Group key={key} x={index * col}>
          <Group x={(col - iconSize) / 2}><PillarIcon index={index} size={iconSize} color={inks.goldMid} /></Group>
          <Text text={value} y={iconSize + h * 0.006} x={col * 0.04} width={col * 0.92} height={textH}
            align="center" fontFamily={DETAIL_FONT} letterSpacing={unit * 0.0015} fill={inks.cream}
            fontSize={fitText(value, col * 0.92, textH, unit * 0.017, DETAIL_FONT)} {...textHandlers(key, value)} />
          {index > 0 && <Line points={[0, 0, 0, L.featureH * 0.75]} stroke={inks.goldDeep} strokeWidth={1} />}
        </Group>;
      })}
    </Group>}

    {/* Gold wave: a ribbon that is thick on the left and tapers off to the right. */}
    <Shape fill={groundDeep} opacity={0.6} sceneFunc={(ctx, shape) => {
      ctx.beginPath(); ctx.moveTo(-10, L.waveY + h * 0.02);
      ctx.bezierCurveTo(w * 0.25, L.waveY - h * 0.005, w * 0.55, L.waveY + h * 0.042, w + 10, L.waveY + h * 0.004);
      ctx.lineTo(w + 10, h + 10); ctx.lineTo(-10, h + 10); ctx.closePath(); ctx.fillStrokeShape(shape);
    }} />
    <Shape fillLinearGradientStartPoint={{ x: 0, y: 0 }} fillLinearGradientEndPoint={{ x: w, y: 0 }}
      fillLinearGradientColorStops={[0, inks.goldDeep, 0.25, inks.goldMid, 0.55, inks.goldLight, 1, inks.goldMid]}
      sceneFunc={(ctx, shape) => {
        ctx.beginPath(); ctx.moveTo(-10, L.waveY - h * 0.004);
        ctx.bezierCurveTo(w * 0.25, L.waveY - h * 0.03, w * 0.55, L.waveY + h * 0.034, w + 10, L.waveY);
        ctx.lineTo(w + 10, L.waveY + h * 0.004);
        ctx.bezierCurveTo(w * 0.55, L.waveY + h * 0.042, w * 0.25, L.waveY - h * 0.005, -10, L.waveY + h * 0.02);
        ctx.closePath(); ctx.fillStrokeShape(shape);
      }} />
    <Shape stroke={inks.goldDeep} strokeWidth={Math.max(1, unit * 0.0015)} opacity={0.8} sceneFunc={(ctx, shape) => {
      ctx.beginPath(); ctx.moveTo(-10, L.waveY + h * 0.032);
      ctx.bezierCurveTo(w * 0.3, L.waveY + h * 0.012, w * 0.6, L.waveY + h * 0.052, w + 10, L.waveY + h * 0.016);
      ctx.strokeShape(shape);
    }} />

    {/* Bottom bar: price | address | phone and website. */}
    <Group {...position("actionBar", bar.x, bar.y)} {...drag("actionBar")}>
      {o.showPrice && <Text text={price} width={bar.priceW - unit * 0.02} height={bar.h} verticalAlign="middle"
        wrap="none" fontFamily={FONTS.serif} fontStyle="700" fill={inks.cream}
        fontSize={fitLine(price, bar.priceW - unit * 0.03, bar.h * 0.7, textSize((o.luxuryPriceSize ?? 30) * 1.45), FONTS.serif, "700")}
        {...textHandlers("price", price)} />}
      {[1, 2].map((index) => <Rect key={index} x={colX(index)} y={bar.h * 0.15} width={Math.max(1, unit * 0.0016)}
        height={bar.h * 0.7} fill={inks.goldDeep} />)}
      {showAddress && <Group x={colX(1) + unit * 0.04} y={0}>
        <Group y={(bar.h - icon) / 2}><PinIcon size={icon} color={inks.goldMid} hole={groundDeep} /></Group>
        <Text text={addressLines} x={icon + unit * 0.014} width={bar.addressW - icon - unit * 0.1} height={bar.h}
          verticalAlign="middle" fontFamily={DETAIL_FONT} lineHeight={1.25} fill={inks.cream}
          fontSize={fitText(addressLines, bar.addressW - icon - unit * 0.1, bar.h * 0.9, detail, DETAIL_FONT)}
          {...textHandlers("address", address)} />
      </Group>}
      <Group x={colX(2) + unit * 0.045} y={0}>
        {o.showActionPhone && <Group y={o.showActionWeb ? bar.h * 0.08 : (bar.h - icon) / 2}>
          <PhoneIcon size={icon * 0.9} color={inks.goldMid} />
          <Text text={phone} x={icon + unit * 0.014} width={bar.contactW - icon - unit * 0.06} height={icon * 0.9}
            verticalAlign="middle" wrap="none" fontFamily={DETAIL_FONT} letterSpacing={unit * 0.0008} fill={inks.cream}
            fontSize={fitLine(phone, bar.contactW - icon - unit * 0.07, icon * 0.9, detail, DETAIL_FONT, "normal", unit * 0.0008)}
            {...textHandlers("actionPhone", phone)} />
        </Group>}
        {o.showActionWeb && <Group y={o.showActionPhone ? bar.h * 0.08 + icon * 1.35 : (bar.h - icon) / 2}>
          <GlobeIcon size={icon * 0.9} color={inks.goldMid} />
          <Text text={web} x={icon + unit * 0.014} width={bar.contactW - icon - unit * 0.06} height={icon * 0.9}
            verticalAlign="middle" wrap="none" fontFamily={DETAIL_FONT} letterSpacing={unit * 0.0008} fill={inks.cream}
            fontSize={fitLine(web, bar.contactW - icon - unit * 0.07, icon * 0.9, detail, DETAIL_FONT, "normal", unit * 0.0008)}
            {...textHandlers("actionWeb", web)} />
        </Group>}
      </Group>
    </Group>

    {(o.customTexts ?? []).map((ct, index) => {
      const key = `customText_${ct.id}`;
      const value = t(key, ct.text);
      const bw = w * ct.boxWidth / 100;
      const bh = h * ct.boxHeight / 100;
      const p = ct.bgPadding * w / 1080;
      return <Group key={key} {...position(key, L.pad, h * 0.3 + index * unit * 0.05)} {...drag(key)}>
        {ct.bgColor && <Rect width={bw} height={bh} fill={ct.bgColor} opacity={ct.bgOpacity / 100} />}
        <Text text={value} x={p} y={p} width={Math.max(10, bw - p * 2)} height={Math.max(10, bh - p * 2)}
          fontFamily={FONTS[ct.fontFamily]} fontSize={ct.fontSize * w / 1080} fill={ct.color} align={ct.align}
          fontStyle={[ct.bold ? "bold" : "", ct.italic ? "italic" : ""].join(" ").trim() || "normal"}
          textDecoration={ct.underline ? "underline" : ""} wrap={ct.autoWrap ? "word" : "none"}
          {...textHandlers(key, value)} />
      </Group>;
    })}
  </Group>;
}
