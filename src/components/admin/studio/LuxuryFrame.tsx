import { Group, Rect, Text, Line } from "react-konva";
import Konva from "konva";
import { FONTS, WHATSAPP_NUMBER, SITE_URL } from "./templates/brandTokens";
import { DEFAULT_PRICE_SIZE, luxuryGround, luxuryInks, luxuryFrameLayout } from "./templates/luxuryFrameLayout";
import { PillarIcon } from "./FrameIcons";
import { BrandLockup, CoverPhoto, DETAIL_FONT, GoldBadge, GoldRing, GoldWave, LuxuryGround, PosterFooter, WORDMARK_FONT,
  fitText as fitTextAt, usePosterAssets } from "./PosterParts";
import { pricingFor, type ProductData, type RenderConfig } from "./templates/productCardRenderers";
import { posterBadges } from "./templates/posterBadges";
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

// Emerald Silk (green) and Espresso Gold (chocolate) share this poster layout;
// only the background inks differ.
export function LuxuryFrame({ config, product, image, satellites = [], w, h,
  texts = {}, positions = {}, editMode = false, locked = true,
  onPositionsChange, onEdit, onSwapImage }: LuxuryFrameProps) {
  const { emblem, fontsVersion } = usePosterAssets();
  const inks = luxuryInks();
  const { ground, groundDeep } = luxuryGround(config.style, inks);
  const o = config.overlays;
  const L = luxuryFrameLayout(w, h, o.showDescription, o.showFeatureBar);
  const { unit, frame, bar } = L;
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
  const fitText = (value: string, width: number, height: number, size: number, font: string, style = "normal") =>
    fitTextAt(value, width, height, size, font, unit * 0.012, style);
  const textSize = (size: number) => size * unit / 1080;

  const title = t("productName", product?.name ?? "");
  const description = t("description", product?.description ?? "");
  const pricing = pricingFor(product, o, texts.price, config.language);
  const price = pricing.poster;
  const badges = posterBadges(o, product, pricing, config.language);
  const address = t("address", o.addressText);
  const phone = t("actionPhone", o.phoneText ?? WHATSAPP_NUMBER);
  const web = t("actionWeb", SITE_URL);
  const showAddress = o.luxuryShowAddress ?? true;
  const gallery = o.galleryView ? satellites.slice(0, o.gallerySatCount) : [];
  const radius = unit * 0.045;
  const inset = unit * 0.012;
  const galleryH = gallery.length ? frame.h * 0.2 : 0;
  const photo = { x: inset, y: inset, w: frame.w - inset * 2, h: frame.h - inset * 2 - galleryH };

  // Remount once the fonts arrive: Konva only measures and draws text when its props change.
  return <Group key={`fonts-${fontsVersion}`}>
    <LuxuryGround w={w} h={h} ground={ground} groundDeep={groundDeep} />

    {/* Brand header: nest emblem | gold divider | DreamNest + tagline, then a gold rule to the edge. */}
    {o.showLogo && <Group {...position("logo", 0, L.headerY)} {...drag("logo")}>
      <BrandLockup emblem={emblem} emblemH={L.emblemH} inks={inks} x={L.emblemX} ruleTo={w - L.emblemX * 2}
        opacity={o.logoOpacity / 100} />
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
      <GoldRing w={frame.w} h={frame.h} radius={radius} unit={unit} inks={inks} />
    </Group>

    {/* Gold badges on the photo, one under the other. */}
    {badges.length > 0 && <Group {...position("badges", frame.x + unit * 0.035, frame.y + unit * 0.035)} {...drag("badges")}>
      {badges.map((badge, index) => (
        <GoldBadge key={badge.kind} label={badge.label} y={index * unit * 0.0576} unit={unit} inks={inks} color={groundDeep} />
      ))}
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

    <GoldWave w={w} h={h} y={L.waveY} inks={inks} />

    {/* Bottom bar: price | address | phone and website. */}
    <Group {...position("actionBar", bar.x, bar.y)} {...drag("actionBar")}>
      <PosterFooter bar={bar} unit={unit} inks={inks} ground={ground} price={price} address={address} phone={phone}
        web={web} showPrice={o.showPrice} showAddress={showAddress} showPhone={o.showActionPhone}
        showWeb={o.showActionWeb} priceSize={textSize((o.luxuryPriceSize ?? DEFAULT_PRICE_SIZE) * 1.45)} textHandlers={textHandlers} />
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
