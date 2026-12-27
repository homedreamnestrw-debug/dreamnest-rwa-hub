import { forwardRef, useEffect, useMemo, useState } from "react";
import {
  Stage,
  Layer,
  Rect,
  Image as KImage,
  Text,
  Group,
  Line,
  Circle,
} from "react-konva";
import useImage from "use-image";
import Konva from "konva";
import {
  COLORS,
  FONTS,
  FONT_OPTIONS,
  FORMATS,
  LUXURY_SHADES,
  SOFT_GOLD,
} from "./templates/brandTokens";
import {
  pricingFor,
  ProductData,
  RenderConfig,
  URL as SITE,
  PHONE,
} from "./templates/productCardRenderers";
import { POSTER_TAGLINE } from "@/lib/studioLanguage";
import { posterBadges } from "./templates/posterBadges";
import { LuxuryFrame } from "./LuxuryFrame";
import { DEFAULT_PRICE_SIZE, isLuxuryFrame, luxuryInks } from "./templates/luxuryFrameLayout";
import { BrandLockup, CategoryStrip, GoldWave, PosterFooter, lockupWidth, usePosterAssets } from "./PosterParts";

export interface ElementPositions {
  [key: string]: { x: number; y: number };
}

export interface ElementTexts {
  [key: string]: string;
}

interface BrandedEditorProps {
  config: RenderConfig;
  product: ProductData | null;
  logo: HTMLImageElement | null;
  scale?: number;
  mainImageUrl?: string | null;
  satelliteUrls?: string[];
  positions: ElementPositions;
  onPositionsChange: (p: ElementPositions) => void;
  texts: ElementTexts;
  onTextsChange: (t: ElementTexts) => void;
  editMode: boolean;
  locked: boolean;
  onEditElement: (key: string, currentText: string, screenRect: { x: number; y: number; w: number; h: number }) => void;
  onSwapMainImage?: (newMain: string) => void;
  /** Tells the page whether the main photo is ready to be exported. */
  onPhotoStatus?: (status: "loading" | "loaded" | "failed") => void;
}

/** Dashed boxes and snap lines carry this name, so downloads can leave them out. */
export const EDIT_GUIDE = "edit-guide";

function coverRect(img: HTMLImageElement, w: number, h: number) {
  const ir = img.width / img.height;
  const cr = w / h;
  if (ir > cr) {
    const nh = h;
    const nw = nh * ir;
    return { x: (w - nw) / 2, y: 0, width: nw, height: nh };
  }
  const nw = w;
  const nh = nw / ir;
  return { x: 0, y: (h - nh) / 2, width: nw, height: nh };
}

function CoverImage({
  img,
  w,
  h,
  cornerRadius = 0,
  zoom = 1,
  offsetXPct = 0,
  offsetYPct = 0,
}: {
  img: HTMLImageElement | undefined;
  w: number;
  h: number;
  cornerRadius?: number;
  zoom?: number;
  offsetXPct?: number;
  offsetYPct?: number;
}) {
  if (!img) {
    return (
      <Group>
        <Rect width={w} height={h} fill="#E8E2D8" cornerRadius={cornerRadius} />
        <Text
          text="Image"
          width={w}
          height={h}
          align="center"
          verticalAlign="middle"
          fontFamily={FONTS.sans}
          fontSize={Math.round(Math.min(w, h) * 0.1)}
          fill="#A89E8E"
        />
      </Group>
    );
  }
  const r = coverRect(img, w, h);
  const z = Math.max(0.1, zoom);
  const scaledW = r.width * z;
  const scaledH = r.height * z;
  const baseX = w / 2 - scaledW / 2;
  const baseY = h / 2 - scaledH / 2;
  const dx = (offsetXPct / 100) * w;
  const dy = (offsetYPct / 100) * h;
  return (
    <Group
      clipFunc={(ctx) => {
        const radius = cornerRadius;
        ctx.beginPath();
        if (radius > 0) {
          ctx.moveTo(radius, 0);
          ctx.lineTo(w - radius, 0);
          ctx.quadraticCurveTo(w, 0, w, radius);
          ctx.lineTo(w, h - radius);
          ctx.quadraticCurveTo(w, h, w - radius, h);
          ctx.lineTo(radius, h);
          ctx.quadraticCurveTo(0, h, 0, h - radius);
          ctx.lineTo(0, radius);
          ctx.quadraticCurveTo(0, 0, radius, 0);
          ctx.closePath();
        } else {
          ctx.rect(0, 0, w, h);
        }
      }}
    >
      <KImage
        image={img}
        x={baseX + dx}
        y={baseY + dy}
        width={scaledW}
        height={scaledH}
      />
    </Group>
  );
}

function logoSizePx(key: "sm" | "md" | "lg", w: number) {
  // Scale base sizes proportionally to canvas width (1080-base)
  const base = key === "sm" ? 130 : key === "lg" ? 280 : 200;
  return Math.round(base * (w / 1080));
}

export const BrandedEditor = forwardRef<Konva.Stage, BrandedEditorProps>(
  (
    {
      config,
      product,
      logo,
      scale = 0.5,
      mainImageUrl,
      satelliteUrls = [],
      positions,
      onPositionsChange,
      texts,
      onTextsChange,
      editMode,
      locked,
      onEditElement,
      onSwapMainImage,
      onPhotoStatus,
    },
    ref,
  ) => {
    const TAG = POSTER_TAGLINE[config.language ?? "en"];
    const dim = FORMATS[config.format];
    const w = dim.w;
    const h = dim.h;
    // A luxury shade recolours the whole frame; the classic shades only tint accents.
    const shade = LUXURY_SHADES[config.color];
    const shadeGround = shade && !["product_focus", "image_only", "editorial_soft"].includes(config.style) ? shade : undefined;
    const accent = shade?.accent ?? COLORS[config.color] ?? COLORS.terracotta;
    const fontOption = FONT_OPTIONS.find((f) => f.key === config.font);
    const isMaison = config.font === "maison";
    const pricing = pricingFor(product, config.overlays, texts.price, config.language);

    const [mainImg, mainStatus] = useImage(mainImageUrl ?? "", "anonymous");
    // Nest emblem + poster fonts shared with the luxury frames (logo lockup, strip, footer).
    const { emblem, fontsVersion } = usePosterAssets();
    const [sat0, status0] = useImage(satelliteUrls[0] ?? "", "anonymous");
    const [sat1, status1] = useImage(satelliteUrls[1] ?? "", "anonymous");
    const [sat2, status2] = useImage(satelliteUrls[2] ?? "", "anonymous");
    const [sat3, status3] = useImage(satelliteUrls[3] ?? "", "anonymous");
    const [sat4, status4] = useImage(satelliteUrls[4] ?? "", "anonymous");
    const [sat5, status5] = useImage(satelliteUrls[5] ?? "", "anonymous");
    const sats = [sat0, sat1, sat2, sat3, sat4, sat5];
    // The small photos only have to be there when the poster shows them. One that fails is left out.
    const satsLoading = config.overlays.galleryView && [status0, status1, status2, status3, status4, status5]
      .some((status, i) => satelliteUrls[i] && status === "loading");
    const photoStatus = mainImageUrl && mainStatus !== "loaded" ? mainStatus : emblem && !satsLoading ? "loaded" : "loading";
    useEffect(() => {
      onPhotoStatus?.(photoStatus);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [photoStatus]);

    // Element selection — selected element is movable/editable even if globally locked
    const [selectedKey, setSelectedKey] = useState<string | null>(null);

    // Snap guides
    const [guides, setGuides] = useState<{ x?: number; y?: number }>({});

    const SNAP = 12; // px
    function snapPos(x: number, y: number) {
      const xs = [0, w / 3, w / 2, (2 * w) / 3, w];
      const ys = [0, h / 3, h / 2, (2 * h) / 3, h];
      let snappedX = x;
      let snappedY = y;
      let gx: number | undefined;
      let gy: number | undefined;
      for (const v of xs) {
        if (Math.abs(x - v) < SNAP) {
          snappedX = v;
          gx = v;
          break;
        }
      }
      for (const v of ys) {
        if (Math.abs(y - v) < SNAP) {
          snappedY = v;
          gy = v;
          break;
        }
      }
      return { x: snappedX, y: snappedY, gx, gy };
    }

    

    function makeDragHandlers(key: string) {
      const isSelected = selectedKey === key;
      return {
        draggable: !locked || isSelected,
        onMouseDown: () => setSelectedKey(key),
        onTouchStart: () => setSelectedKey(key),
        onDragMove: (e: Konva.KonvaEventObject<DragEvent>) => {
          const node = e.target;
          const { x, y, gx, gy } = snapPos(node.x(), node.y());
          node.x(x);
          node.y(y);
          setGuides({ x: gx, y: gy });
        },
        onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => {
          const node = e.target;
          onPositionsChange({
            ...positions,
            [key]: { x: node.x(), y: node.y() },
          });
          setGuides({});
        },
      };
    }

    function handleDblClick(key: string, currentText: string) {
      return (e: Konva.KonvaEventObject<MouseEvent>) => {
        if (!editMode) return;
        const node = e.target as Konva.Node;
        const stage = node.getStage();
        if (!stage) return;
        const box = node.getClientRect();
        const stageBox = stage.container().getBoundingClientRect();
        onEditElement(key, currentText, {
          x: stageBox.left + box.x,
          y: stageBox.top + box.y,
          w: Math.max(box.width, 120),
          h: Math.max(box.height, 24),
        });
      };
    }

    // Defaults — positions are stored as absolute pixel coords on the unscaled canvas
    const pad = Math.round(w * 0.05);
    const logoPx = Math.round(logoSizePx(config.overlays.logoSize, w) * ((config.overlays.logoScale ?? 100) / 100));
    // The logo is the nest + DREAMNEST lockup from the luxury frames; logo size sets its height.
    const unit = Math.min(w, h);
    const emblemH = Math.round(logoPx * 0.36);
    const lockW = Math.round(lockupWidth(emblemH));
    const logoPadX = config.overlays.logoBg !== "none" ? Math.round(w * 0.025) : 0;
    const logoPadY = config.overlays.logoBg !== "none" ? Math.round(w * 0.014) : 0;
    // Category strip always sits across the very top of the frame.
    const stripOn = config.overlays.showCategoryStrip;
    const stripH = Math.round(unit * (config.overlays.categoryStripFontSize === "md" ? 0.06 : 0.052));
    // Luxury footer band: price | address | phone and website.
    const footerH = Math.round(unit * 0.12);

    // Per-style image rect to mirror the thumbnail layouts in CardPreview.tsx
    const isVerticalLayout = h > w;
    // Inset photos start below the strip + top logo so the lockup never sits on the photo.
    const logoOnTop = config.logoPosition === "top-left" || config.logoPosition === "top-right";
    const headerClear = (stripOn ? stripH : 0) + Math.round(w * 0.04) + emblemH
      + (config.overlays.logoBg !== "none" ? Math.round(w * 0.014) * 2 : 0) + Math.round(unit * 0.03);
    const nameSize = Math.round(w * (isMaison ? 0.05 : config.font === "luxurySerif" ? 0.07 : 0.062));
    const taglineSize = Math.round(unit * 0.026);
    // Inset photos (not touching the frame edges) keep the title and tagline below them, off the photo.
    const textBelowImage = config.textPosition === "bottom" && config.overlays.showName && Boolean(product);
    const textReserve = textBelowImage
      ? Math.round(nameSize * 1.3 + (config.overlays.showWatermarkUrl ? taglineSize * 1.8 : 0) + unit * 0.04) : 0;
    const styleImgRect = useMemo(() => {
      const r = baseImgRect();
      // Full-bleed and side-panel layouts (x or y = 0) keep the logo and text over the frame by design.
      if (r.y === 0 || r.x === 0) return r;
      const top = logoOnTop && config.overlays.showLogo ? Math.max(r.y, headerClear) : r.y;
      const maxBottom = h - footerH - Math.round(unit * 0.03) - textReserve;
      const nh = Math.min(r.h, maxBottom - top);
      // Shrink proportionally and keep the photo centred where it was.
      const nw = Math.round(r.w * nh / r.h);
      return { x: Math.round(r.x + (r.w - nw) / 2), y: top, w: nw, h: nh };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [config.style, w, h, pad, isVerticalLayout, logoOnTop, config.overlays.showLogo, headerClear, footerH, unit, textReserve]);
    const imageInset = styleImgRect.x > 0 && styleImgRect.y > 0;
    // Side-panel layouts put the text in the free column beside the photo.
    const sideText = (config.style === "catalogue" || config.style === "split_dark") && !isVerticalLayout;
    const textX = sideText ? styleImgRect.w + pad : pad;
    const textW = w - textX - pad;
    function baseImgRect() {
      const s = config.style;
      const p6 = Math.round(w * 0.06);
      const p5 = Math.round(w * 0.05);
      switch (s) {
        case "editorial":
          return { x: p6, y: Math.round(h * 0.13), w: w - p6 * 2, h: isVerticalLayout ? Math.round(h * 0.55) : Math.round(h * 0.62) };
        case "editorial_soft":
          return { x: 0, y: 0, w, h };
        case "magazine":
          return { x: p6, y: Math.round(h * 0.32), w: w - p6 * 2, h: Math.round(h * 0.5) };
        case "bold_banner":
          return { x: p5, y: Math.round(h * 0.22), w: Math.round(w * 0.5), h: Math.round(h * 0.55) };
        case "catalogue":
          return { x: 0, y: 0, w: Math.round(w * 0.58), h };
        case "ribbon": {
          const cardSize = Math.round(Math.min(w, h) * 0.55);
          return { x: Math.round((w - cardSize) / 2), y: Math.round(h * 0.22), w: cardSize, h: cardSize };
        }
        case "minimal_poster": {
          const imgSize = Math.round(Math.min(w, h) * 0.42);
          return { x: Math.round((w - imgSize) / 2), y: Math.round(h * 0.35), w: imgSize, h: imgSize };
        }
        case "split_dark":
          return isVerticalLayout
            ? { x: 0, y: 0, w, h: Math.round(h * 0.55) }
            : { x: 0, y: 0, w: Math.round(w * 0.55), h };
        case "invitation":
          return { x: Math.round(w * 0.12), y: Math.round(h * 0.2), w: Math.round(w * 0.45), h: Math.round(h * 0.55) };
        case "product_focus":
          return { x: 0, y: 0, w, h };
        case "image_only":
          return { x: 0, y: 0, w, h };
        case "mirror_reflection": {
          const cw = Math.round(w * 0.74);
          const ch = isVerticalLayout ? Math.round(h * 0.5) : Math.round(h * 0.62);
          return { x: Math.round((w - cw) / 2), y: Math.round(h * 0.18), w: cw, h: ch };
        }
        default:
          return { x: pad, y: Math.round(h * 0.18), w: w - pad * 2, h: isVerticalLayout ? Math.round(h * 0.42) : Math.round(h * 0.5) };
      }
    }

    const defaultPositions = useMemo<ElementPositions>(() => {
      const def: ElementPositions = {};
      // Logo position from style controls
      const lp = config.logoPosition;
      const m = Math.round(w * 0.04);
      const logoBgW = lockW + logoPadX * 2;
      const logoBgH = emblemH + logoPadY * 2;
      const top = m + (stripOn ? stripH : 0);
      const bottom = h - logoBgH - m - footerH;
      let lx = m, ly = top;
      switch (lp) {
        case "top-left": lx = m; ly = top; break;
        case "top-right": lx = w - logoBgW - m; ly = top; break;
        case "bottom-left": lx = m; ly = bottom; break;
        case "bottom-right": lx = w - logoBgW - m; ly = bottom; break;
        case "center": lx = (w - logoBgW) / 2; ly = (h - logoBgH) / 2; break;
      }
      def.logo = { x: lx, y: ly };
      // Main content area
      const tp = config.textPosition;
      const ty = tp === "top" ? Math.round(h * 0.12) : tp === "center" ? Math.round(h * 0.42) : Math.round(h * 0.62);
      def.productImage = { x: styleImgRect.x, y: styleImgRect.y };
      const nameY = imageInset && textBelowImage
        ? styleImgRect.y + styleImgRect.h + Math.round(unit * 0.025) : ty;
      def.productName = { x: textX, y: nameY };
      def.price = { x: pad, y: ty + Math.round(w * 0.1) };
      def.tagline = imageInset && textBelowImage
        ? { x: textX, y: nameY + Math.round(nameSize * 1.25) }
        : { x: textX, y: sideText ? nameY + Math.round(nameSize * 2.6) : h - Math.round(w * 0.22) };
      def.address = { x: pad, y: h - Math.round(w * 0.16) };
      def.actionBar = { x: 0, y: h - footerH };
      def.badges = { x: pad, y: ty - Math.round(w * 0.07) };
      return def;
    }, [w, h, pad, lockW, emblemH, logoPadX, logoPadY, stripOn, stripH, footerH, config.logoPosition,
      config.textPosition, styleImgRect, imageInset, textBelowImage, textX, nameSize, sideText, unit]);


    const P = (key: string) => positions[key] ?? defaultPositions[key] ?? { x: 0, y: 0 };

    // Texts with fallbacks
    const T = (key: string, fallback: string) => texts[key] ?? fallback;

    // Edit-mode dashed border helper
    const editStroke = editMode ? { name: EDIT_GUIDE, listening: false, stroke: accent, strokeWidth: 1, dash: [6, 4] } : {};

    // Image area dimensions
    const galleryView = config.overlays.galleryView;
    const galleryPosition = config.overlays.galleryPosition ?? "right";
    const gallerySatCount = Math.max(1, Math.min(6, config.overlays.gallerySatCount ?? 4));
    const gallerySatSize = Math.max(50, Math.min(150, config.overlays.gallerySatSize ?? 100)) / 100;
    const gallerySatShape = config.overlays.gallerySatShape ?? "square";
    const isVertical = isVerticalLayout;
    const imgAreaW = styleImgRect.w;
    const imgAreaH = styleImgRect.h;
    // Gallery gap is user-configurable (px at 1080-base, scaled to canvas width)
    const gallerySatGap = Math.max(0, Math.min(60, config.overlays.gallerySatGap ?? 16));
    const gap = Math.max(2, Math.round((gallerySatGap / 1080) * w));

    // Layout: side (left/right) puts satellites in a column-grid beside main; below puts them in a row beneath main
    const sideMode = galleryView && (galleryPosition === "right" || galleryPosition === "left");
    const belowMode = galleryView && galleryPosition === "below";

    const mainImgW = sideMode ? Math.round(imgAreaW * 0.65) : imgAreaW;
    const mainImgH = belowMode ? Math.round(imgAreaH * 0.7) : imgAreaH;

    // Satellite grid (side): 2 columns. For low counts (1-2) use a single column so cells fill nicely.
    const satSideAreaW = imgAreaW - mainImgW - gap;
    const satSideCols = gallerySatCount <= 2 ? 1 : 2;
    const satSideRows = Math.max(1, Math.ceil(gallerySatCount / satSideCols));
    const cellSideW = (satSideAreaW - gap * (satSideCols - 1)) / satSideCols;
    const cellSideH = (mainImgH - gap * (satSideRows - 1)) / satSideRows;
    const sideTileBase = gallerySatShape === "square"
      ? { w: cellSideW, h: cellSideH }
      : { w: Math.min(cellSideW, cellSideH), h: Math.min(cellSideW, cellSideH) };
    const tileSideW = sideTileBase.w * gallerySatSize;
    const tileSideH = sideTileBase.h * gallerySatSize;

    // Satellite row (below): single row of N
    const cellBelowH = imgAreaH - mainImgH - gap;
    const cellBelowW = (imgAreaW - gap * (gallerySatCount - 1)) / gallerySatCount;
    const belowTileBase = gallerySatShape === "square"
      ? { w: cellBelowW, h: cellBelowH }
      : { w: Math.min(cellBelowW, cellBelowH), h: Math.min(cellBelowW, cellBelowH) };
    const tileBelowW = belowTileBase.w * gallerySatSize;
    const tileBelowH = belowTileBase.h * gallerySatSize;


    const inks = luxuryInks();
    const footerBarW = w * 0.88;
    const footerBar = { x: w * 0.06, h: footerH * 0.72, priceW: footerBarW * 0.25, addressW: footerBarW * 0.4,
      contactW: footerBarW * 0.35 };
    const footerPrice = pricing.poster;
    const badgeColors = { new: accent, restock: accent, best: COLORS.forest, sale: COLORS.terracotta, low: COLORS.terracotta };
    const badges = posterBadges(config.overlays, product, pricing, config.language);
    const showFooter = (Boolean(product) && config.overlays.showPrice) || config.overlays.showActionPhone
      || config.overlays.showActionWeb || (config.overlays.luxuryShowAddress ?? true);

    const onDarkStyle = ["bold_banner", "catalogue", "split_dark"].includes(config.style);
    // Ribbon text sits on the light panel band, so it takes dark ink under a luxury shade.
    const textOnBg = shadeGround ? (config.style === "ribbon" ? "#2B1A10" : shadeGround.ink)
      : onDarkStyle ? COLORS.warmWhite : COLORS.charcoal;
    const groundIsDark = shadeGround ? shadeGround.dark : onDarkStyle;

    if (isLuxuryFrame(config.style)) {
      return <Stage ref={ref} width={w * scale} height={h * scale} scaleX={scale} scaleY={scale}>
        <Layer listening={editMode}>
          <LuxuryFrame config={config} product={product} logo={logo} image={mainImg}
            satellites={sats} w={w} h={h} texts={texts} positions={positions}
            editMode={editMode} locked={locked} onPositionsChange={onPositionsChange}
            onEdit={onEditElement} onSwapImage={(index) => {
              const url = satelliteUrls[index];
              if (url) onSwapMainImage?.(url);
            }} />
        </Layer>
      </Stage>;
    }

    return (
      <>
        <Stage
          ref={ref}
          width={w * scale}
          height={h * scale}
          scaleX={scale}
          scaleY={scale}
        >
          <Layer listening={editMode}>
            {/* Style-driven background */}
            {(() => {
              const s = config.style;
              const panelFill = shadeGround?.panel ?? COLORS.cream;
              const bgFill = shadeGround ? shadeGround.ground
                : s === "bold_banner" ? COLORS.midnight
                : s === "catalogue" || s === "split_dark" ? COLORS.charcoal
                : s === "ribbon" ? accent
                : s === "magazine" || s === "minimal_poster" ? COLORS.warmWhite
                : s === "invitation" ? COLORS.cream
                : s === "image_only" ? COLORS.warmWhite
                : COLORS.cream;
              return (
                <>
                  <Rect width={w} height={h} fill={bgFill} />
                  {/* Style-specific accent shapes */}
                  {s === "bold_banner" && (
                    <Circle x={w * 0.95} y={h * 0.1} radius={w * 0.55} fill={shadeGround ? shadeGround.accent : SOFT_GOLD} opacity={shadeGround ? 0.9 : 0.95} />
                  )}
                  {s === "ribbon" && (
                    <Rect x={0} y={h * 0.18} width={w} height={h * 0.64} fill={panelFill} />
                  )}
                  {s === "split_dark" && (
                    <Rect x={0} y={0} width={w / 2} height={h} fill={panelFill} />
                  )}
                  {s === "editorial_soft" && (
                    <Rect
                      x={0}
                      y={Math.round(h * 0.55)}
                      width={w}
                      height={Math.round(h * 0.45)}
                      fillLinearGradientStartPoint={{ x: 0, y: 0 }}
                      fillLinearGradientEndPoint={{ x: 0, y: Math.round(h * 0.45) }}
                      fillLinearGradientColorStops={[0, "rgba(0,0,0,0)", 1, "rgba(0,0,0,0.35)"]}
                    />
                  )}
                  {s === "minimal_poster" && (
                    <Line points={[w * 0.1, h * 0.5, w * 0.22, h * 0.5]} stroke={accent} strokeWidth={3} />
                  )}
                  {s === "invitation" && (
                    <Line
                      closed
                      points={[
                        w * 0.09, h * 0.16,
                        w * 0.60, h * 0.16,
                        w * 0.50, h * 0.80,
                        w * 0.09, h * 0.80,
                      ]}
                      fill={shadeGround ? shadeGround.accent : COLORS.teal}
                    />
                  )}
                  {s === "product_focus" && (
                    <>
                      {/* Full-bleed product image as background */}
                      <Group
                        clipFunc={(ctx) => {
                          ctx.beginPath();
                          ctx.rect(0, 0, w, h);
                          ctx.closePath();
                        }}
                      >
                        <CoverImage
                          img={mainImg ?? undefined}
                          w={w}
                          h={h}
                          cornerRadius={0}
                          zoom={config.overlays.mainImageZoom ?? 1}
                          offsetXPct={config.overlays.mainImageOffsetX ?? 0}
                          offsetYPct={config.overlays.mainImageOffsetY ?? 0}
                        />
                      </Group>
                      {/* Soft left vertical wash so floral motifs read */}
                      <Rect
                        x={0}
                        y={0}
                        width={Math.round(w * 0.22)}
                        height={h}
                        fillLinearGradientStartPoint={{ x: 0, y: 0 }}
                        fillLinearGradientEndPoint={{ x: Math.round(w * 0.22), y: 0 }}
                        fillLinearGradientColorStops={[
                          0, "rgba(245,240,232,0.55)",
                          1, "rgba(245,240,232,0)",
                        ]}
                      />
                      {/* Delicate white botanical sprigs (top-left & bottom-left) */}
                      {(() => {
                        const stroke = "#FFFFFF";
                        const sw = Math.max(2, Math.round(w * 0.0035));
                        const leafLen = Math.round(w * 0.022);
                        const leafW = Math.round(w * 0.009);

                        const Leaf = ({
                          x, y, rotation, len = leafLen, wd = leafW,
                        }: { x: number; y: number; rotation: number; len?: number; wd?: number }) => (
                          <Group x={x} y={y} rotation={rotation}>
                            <Line
                              closed
                              tension={0.6}
                              points={[0, 0, len * 0.5, -wd, len, 0, len * 0.5, wd]}
                              fill={stroke}
                              opacity={0.95}
                            />
                          </Group>
                        );

                        const Sprig = ({
                          x, y, rotation, scale = 1, mirror = false,
                        }: { x: number; y: number; rotation: number; scale?: number; mirror?: boolean }) => {
                          const sx = mirror ? -scale : scale;
                          const stemLen = Math.round(w * 0.18);
                          // Curved stem points
                          const pts = [
                            0, 0,
                            stemLen * 0.25, -stemLen * 0.05,
                            stemLen * 0.55, -stemLen * 0.18,
                            stemLen * 0.85, -stemLen * 0.40,
                            stemLen, -stemLen * 0.62,
                          ];
                          return (
                            <Group x={x} y={y} rotation={rotation} scaleX={sx} scaleY={scale}>
                              <Line
                                points={pts}
                                stroke={stroke}
                                strokeWidth={sw}
                                tension={0.5}
                                lineCap="round"
                                opacity={0.95}
                              />
                              {/* Leaves alternating along stem */}
                              <Leaf x={stemLen * 0.18} y={-stemLen * 0.04} rotation={-25} />
                              <Leaf x={stemLen * 0.30} y={-stemLen * 0.02} rotation={45} />
                              <Leaf x={stemLen * 0.45} y={-stemLen * 0.13} rotation={-35} />
                              <Leaf x={stemLen * 0.58} y={-stemLen * 0.18} rotation={55} />
                              <Leaf x={stemLen * 0.72} y={-stemLen * 0.28} rotation={-40} />
                              <Leaf x={stemLen * 0.84} y={-stemLen * 0.40} rotation={60} />
                              <Leaf x={stemLen * 0.95} y={-stemLen * 0.55} rotation={-30} len={leafLen * 0.8} />
                            </Group>
                          );
                        };

                        return (
                          <>
                            {/* Top-left sprig curving up & right */}
                            <Sprig x={Math.round(w * 0.02)} y={Math.round(h * 0.18)} rotation={-10} scale={1} />
                            {/* Bottom-left larger sprig curving up */}
                            <Sprig x={Math.round(w * 0.01)} y={Math.round(h * 0.96)} rotation={-25} scale={1.25} />
                            {/* Mid-left small accent */}
                            <Sprig x={Math.round(w * 0.0)} y={Math.round(h * 0.62)} rotation={15} scale={0.7} />
                          </>
                        );
                      })()}
                    </>
                  )}
                  {s === "mirror_reflection" && (
                    <Group
                      clipFunc={(ctx) => {
                        ctx.beginPath();
                        ctx.rect(0, 0, w, h);
                        ctx.closePath();
                      }}
                    >
                      {/* Mirrored, faded backdrop — fixed framing, ignores zoom/offset */}
                      <Group scaleX={-1} x={w} opacity={0.28}>
                        <CoverImage
                          img={mainImg ?? undefined}
                          w={w}
                          h={h}
                          cornerRadius={0}
                          zoom={1.15}
                          offsetXPct={0}
                          offsetYPct={0}
                        />
                      </Group>
                      {/* Soft cream wash to push backdrop further back */}
                      <Rect width={w} height={h} fill={COLORS.cream} opacity={0.45} />
                      {/* Subtle vignette for focus on the centered card */}
                      <Rect
                        width={w}
                        height={h}
                        fillRadialGradientStartPoint={{ x: w / 2, y: h / 2 }}
                        fillRadialGradientStartRadius={Math.min(w, h) * 0.25}
                        fillRadialGradientEndPoint={{ x: w / 2, y: h / 2 }}
                        fillRadialGradientEndRadius={Math.max(w, h) * 0.7}
                        fillRadialGradientColorStops={[0, "rgba(0,0,0,0)", 1, "rgba(0,0,0,0.25)"]}
                      />
                    </Group>
                  )}
                  {s === "image_only" && (
                    <Group
                      clipFunc={(ctx) => {
                        ctx.beginPath();
                        ctx.rect(0, 0, w, h);
                        ctx.closePath();
                      }}
                    >
                      <CoverImage
                        img={mainImg ?? undefined}
                        w={w}
                        h={h}
                        cornerRadius={0}
                        zoom={config.overlays.mainImageZoom ?? 1}
                        offsetXPct={config.overlays.mainImageOffsetX ?? 0}
                        offsetYPct={config.overlays.mainImageOffsetY ?? 0}
                      />
                    </Group>
                  )}
                  {s !== "bold_banner" && s !== "ribbon" && s !== "split_dark" && s !== "invitation" && s !== "product_focus" && s !== "mirror_reflection" && s !== "image_only" && (
                    <Rect width={w} height={h} fill={accent} opacity={0.06} />
                  )}
                </>
              );
            })()}
            {/* Product image / gallery */}
            {config.style !== "product_focus" && config.style !== "image_only" && (
            <Group
              x={P("productImage").x}
              y={P("productImage").y}
              {...makeDragHandlers("productImage")}
            >
              {/* Main image — position depends on layout */}
              <Group
                x={sideMode && galleryPosition === "left" ? satSideAreaW + gap : 0}
                y={0}
              >
                <CoverImage
                  img={mainImg ?? undefined}
                  w={mainImgW}
                  h={mainImgH}
                  cornerRadius={Math.round(w * 0.02)}
                  zoom={config.overlays.mainImageZoom ?? 1}
                  offsetXPct={config.overlays.mainImageOffsetX ?? 0}
                  offsetYPct={config.overlays.mainImageOffsetY ?? 0}
                />
              </Group>

              {galleryView && (() => {
                const indices = Array.from({ length: gallerySatCount }, (_, i) => i);
                const dividerThickness = Math.round(w * 0.005);

                // Shape-aware tile renderer: draws shape-clipped image + matching stroke
                // centered in a (cellW x cellH) cell with size (tileW x tileH).
                const renderTile = (i: number, cellW: number, cellH: number, tileW: number, tileH: number) => {
                  const cornerR = Math.round(w * 0.012);
                  if (gallerySatShape === "circle") {
                    const side = Math.min(tileW, tileH);
                    const ox = (cellW - side) / 2;
                    const oy = (cellH - side) / 2;
                    return (
                      <Group x={ox} y={oy}>
                        <CoverImage img={sats[i] ?? undefined} w={side} h={side} cornerRadius={side / 2} />
                        <Rect
                          width={side}
                          height={side}
                          stroke={COLORS.terracotta}
                          strokeWidth={2}
                          cornerRadius={side / 2}
                        />
                      </Group>
                    );
                  }
                  if (gallerySatShape === "diamond") {
                    // Inscribe a rotated square within the tile bounds: side = min(tileW, tileH) / sqrt(2)
                    const bound = Math.min(tileW, tileH);
                    const side = bound / Math.SQRT2;
                    return (
                      <Group
                        x={cellW / 2}
                        y={cellH / 2}
                        rotation={45}
                        offsetX={side / 2}
                        offsetY={side / 2}
                      >
                        <CoverImage img={sats[i] ?? undefined} w={side} h={side} cornerRadius={0} />
                        <Rect
                          width={side}
                          height={side}
                          stroke={COLORS.terracotta}
                          strokeWidth={2}
                        />
                      </Group>
                    );
                  }
                  // square (default)
                  const ox = (cellW - tileW) / 2;
                  const oy = (cellH - tileH) / 2;
                  return (
                    <Group x={ox} y={oy}>
                      <CoverImage img={sats[i] ?? undefined} w={tileW} h={tileH} cornerRadius={cornerR} />
                      <Rect
                        width={tileW}
                        height={tileH}
                        stroke={COLORS.terracotta}
                        strokeWidth={2}
                        cornerRadius={cornerR}
                      />
                    </Group>
                  );
                };

                if (sideMode) {
                  const isLeft = galleryPosition === "left";
                  const satOriginX = isLeft ? 0 : mainImgW + gap;
                  const dividerX = isLeft ? satSideAreaW + Math.round(gap / 2) : mainImgW + Math.round(gap / 2);
                  return (
                    <>
                      <Rect
                        x={dividerX}
                        y={0}
                        width={dividerThickness}
                        height={mainImgH}
                        fill={COLORS.terracotta}
                      />
                      {indices.map((i) => {
                        const col = i % satSideCols;
                        const row = Math.floor(i / satSideCols);
                        const sx = satOriginX + col * (cellSideW + gap);
                        const sy = row * (cellSideH + gap);
                        return (
                          <Group
                            key={i}
                            x={sx}
                            y={sy}
                            onClick={() => {
                              if (satelliteUrls[i] && onSwapMainImage) onSwapMainImage(satelliteUrls[i]);
                            }}
                            onTap={() => {
                              if (satelliteUrls[i] && onSwapMainImage) onSwapMainImage(satelliteUrls[i]);
                            }}
                          >
                            {renderTile(i, cellSideW, cellSideH, tileSideW, tileSideH)}
                          </Group>
                        );
                      })}
                    </>
                  );
                }
                // belowMode
                return (
                  <>
                    <Rect
                      x={0}
                      y={mainImgH + Math.round(gap / 2)}
                      width={imgAreaW}
                      height={dividerThickness}
                      fill={COLORS.terracotta}
                    />
                    {indices.map((i) => {
                      const sx = i * (cellBelowW + gap);
                      const sy = mainImgH + gap;
                      return (
                        <Group
                          key={i}
                          x={sx}
                          y={sy}
                          onClick={() => {
                            if (satelliteUrls[i] && onSwapMainImage) onSwapMainImage(satelliteUrls[i]);
                          }}
                          onTap={() => {
                            if (satelliteUrls[i] && onSwapMainImage) onSwapMainImage(satelliteUrls[i]);
                          }}
                        >
                          {renderTile(i, cellBelowW, cellBelowH, tileBelowW, tileBelowH)}
                        </Group>
                      );
                    })}
                  </>
                );
              })()}

              {editMode && (
                <Rect
                  name={EDIT_GUIDE}
                  listening={false}
                  width={galleryView ? imgAreaW : mainImgW}
                  height={imgAreaH}
                  stroke={selectedKey === "productImage" ? COLORS.terracotta : accent}
                  strokeWidth={selectedKey === "productImage" ? 2 : 1}
                  dash={selectedKey === "productImage" ? [] : [6, 4]}
                  fill="transparent"
                />
              )}
            </Group>
            )}

            {/* Logo: nest + DREAMNEST lockup, on an optional pill */}
            {config.overlays.showLogo && (
              <Group key={`logo-${fontsVersion}`} x={P("logo").x} y={P("logo").y} {...makeDragHandlers("logo")}>
                {config.overlays.logoBg !== "none" && (
                  <Rect
                    width={lockW + logoPadX * 2}
                    height={emblemH + logoPadY * 2}
                    fill={config.overlays.logoBg === "white" ? "#FFFFFF" : COLORS.charcoal}
                    cornerRadius={(emblemH + logoPadY * 2) / 2}
                    opacity={0.85}
                  />
                )}
                <BrandLockup
                  emblem={emblem}
                  emblemH={emblemH}
                  inks={inks}
                  x={logoPadX}
                  y={logoPadY}
                  tone={config.overlays.logoBg === "white" ? "dark" : config.overlays.logoBg === "dark" || groundIsDark ? "light" : "dark"}
                  opacity={config.overlays.logoOpacity / 100}
                />
                {editMode && (
                  <Rect width={lockW + logoPadX * 2} height={emblemH + logoPadY * 2} {...editStroke} fill="transparent" />
                )}
              </Group>
            )}

            {/* Category strip: "More Available: Duvet | Bedsheet | …", always across the top */}
            {stripOn && (
              <Group key={`strip-${fontsVersion}`}>
                <CategoryStrip
                  text={T("categoryStrip", config.overlays.categoryStripText)}
                  w={w}
                  height={stripH}
                  unit={unit}
                  inks={inks}
                  baseSize={Math.round(unit * (config.overlays.categoryStripFontSize === "md" ? 0.024 : 0.02))}
                  onDblClick={handleDblClick("categoryStrip", T("categoryStrip", config.overlays.categoryStripText))}
                />
                {editMode && <Rect width={w} height={stripH} {...editStroke} fill="transparent" />}
              </Group>
            )}

            {/* Product name */}
            {product && config.overlays.showName && (
              <Group x={P("productName").x} y={P("productName").y} {...makeDragHandlers("productName")}>
                <Text
                  text={isMaison ? T("productName", product.name).toUpperCase() : T("productName", product.name)}
                  width={textW}
                  fontFamily={FONTS[config.font]}
                  fontStyle={fontOption?.group === "luxury" ? String(fontOption.weight) : "700"}
                  fontSize={nameSize}
                  letterSpacing={isMaison ? Math.round(nameSize * 0.16) : 0}
                  fill={textOnBg}
                  lineHeight={1.05}
                  onDblClick={handleDblClick("productName", T("productName", product.name))}
                  onDblTap={handleDblClick("productName", T("productName", product.name))}
                />
                {editMode && (
                  <Rect width={textW} height={Math.round(w * 0.08)} {...editStroke} fill="transparent" />
                )}
              </Group>
            )}

            {/* Badges */}
            {badges.length > 0 && (
              <Group x={P("badges").x} y={P("badges").y} {...makeDragHandlers("badges")}>
                {badges
                  .map((b, i) => {
                    const bw = Math.round(w * 0.26);
                    const bh = Math.round(w * 0.055);
                    const gap = Math.round(w * 0.015);
                    return (
                      <Group key={i} x={i * (bw + gap)}>
                        <Rect width={bw} height={bh} fill={badgeColors[b.kind]} cornerRadius={bh / 2} />
                        <Text
                          text={b.label}
                          width={bw}
                          height={bh}
                          align="center"
                          verticalAlign="middle"
                          fontFamily={FONTS.sans}
                          fontStyle="900"
                          fontSize={Math.round(bh * 0.42)}
                          fill={COLORS.warmWhite}
                        />
                      </Group>
                    );
                  })}
              </Group>
            )}

            {/* Tagline */}
            {config.overlays.showWatermarkUrl && (
              <Group x={P("tagline").x} y={P("tagline").y} {...makeDragHandlers("tagline")}>
                <Text
                  text={T("tagline", TAG)}
                  width={textW}
                  fontFamily={fontOption?.group === "luxury" ? FONTS.luxurySerif : FONTS.serif}
                  fontSize={taglineSize}
                  fontStyle="500"
                  fill={textOnBg}
                  onDblClick={handleDblClick("tagline", T("tagline", TAG))}
                  onDblTap={handleDblClick("tagline", T("tagline", TAG))}
                />
                {editMode && <Rect width={textW} height={Math.round(w * 0.03)} {...editStroke} fill="transparent" />}
              </Group>
            )}

            {/* Luxury footer: gold wave over a chocolate band with price | address | contact */}
            {showFooter && (
              <Group key={`footer-${fontsVersion}`} x={P("actionBar").x} y={P("actionBar").y} {...makeDragHandlers("actionBar")}>
                <Rect y={unit * 0.004} width={w} height={footerH} fillLinearGradientStartPoint={{ x: 0, y: 0 }}
                  fillLinearGradientEndPoint={{ x: 0, y: footerH }}
                  fillLinearGradientColorStops={[0, inks.chocolate, 1, inks.chocolateDeep]} />
                <GoldWave w={w} h={unit} y={0} inks={inks} />
                <Group x={footerBar.x} y={footerH * 0.2}>
                  <PosterFooter
                    bar={footerBar}
                    unit={unit}
                    inks={inks}
                    ground={inks.chocolate}
                    price={footerPrice}
                    address={T("address", config.overlays.addressText)}
                    phone={T("actionPhone", config.overlays.phoneText ?? PHONE)}
                    web={T("actionWeb", SITE)}
                    showPrice={Boolean(product) && config.overlays.showPrice}
                    showAddress={config.overlays.luxuryShowAddress ?? true}
                    showPhone={config.overlays.showActionPhone}
                    showWeb={config.overlays.showActionWeb}
                    priceSize={Math.round((config.overlays.luxuryPriceSize ?? DEFAULT_PRICE_SIZE) * 1.45 * unit / 1080)}
                    textHandlers={(key, value) => ({ onDblClick: handleDblClick(key, value), onDblTap: handleDblClick(key, value) })}
                  />
                </Group>
                {editMode && <Rect width={w} height={footerH} {...editStroke} fill="transparent" />}
              </Group>
            )}

            {/* Special Deal banner (top-left) */}
            {config.overlays.showSpecialDeal && (() => {
              const sx = positions.specialDeal?.x ?? Math.round(w * 0.04);
              const sy = positions.specialDeal?.y ?? Math.round(w * 0.04);
              const blockW = Math.round(w * 0.4);
              const titleSize = Math.round(w * 0.075);
              const labelSize = Math.round(w * 0.022);
              const priceSize = Math.round(w * 0.062);
              const sdAccent = config.overlays.specialDealAccent || SOFT_GOLD;
              return (
                <Group x={sx} y={sy} {...makeDragHandlers("specialDeal")}>
                  <Text
                    text="SPECIAL"
                    fontFamily={FONTS.sans}
                    fontStyle="900"
                    fontSize={titleSize}
                    fill={COLORS.warmWhite}
                    letterSpacing={2}
                  />
                  <Text
                    y={titleSize * 1.05}
                    text="DEAL"
                    fontFamily={FONTS.sans}
                    fontStyle="900"
                    fontSize={titleSize}
                    fill={sdAccent}
                    letterSpacing={2}
                  />
                  {/* divider sparkles */}
                  <Line
                    points={[0, titleSize * 2.35, blockW * 0.35, titleSize * 2.35]}
                    stroke={sdAccent}
                    strokeWidth={2}
                  />
                  <Text
                    y={titleSize * 2.55}
                    text="PRICE WAS"
                    fontFamily={FONTS.sans}
                    fontStyle="700"
                    fontSize={labelSize}
                    fill={COLORS.warmWhite}
                    letterSpacing={2}
                  />
                  <Text
                    y={titleSize * 2.55 + labelSize * 1.2}
                    text={T("specialDealOld", config.overlays.specialDealOldPrice)}
                    fontFamily={FONTS.sans}
                    fontStyle="900"
                    fontSize={priceSize}
                    fill={COLORS.warmWhite}
                    textDecoration="line-through"
                    onDblClick={handleDblClick("specialDealOld", T("specialDealOld", config.overlays.specialDealOldPrice))}
                    onDblTap={handleDblClick("specialDealOld", T("specialDealOld", config.overlays.specialDealOldPrice))}
                  />
                  <Text
                    y={titleSize * 2.55 + labelSize * 1.2 + priceSize * 1.25}
                    text="NOW"
                    fontFamily={FONTS.sans}
                    fontStyle="700"
                    fontSize={labelSize}
                    fill={COLORS.warmWhite}
                    letterSpacing={2}
                  />
                  <Text
                    y={titleSize * 2.55 + labelSize * 2.4 + priceSize * 1.25}
                    text={T("specialDealNew", config.overlays.specialDealNewPrice)}
                    fontFamily={FONTS.sans}
                    fontStyle="900"
                    fontSize={priceSize * 1.15}
                    fill={sdAccent}
                    onDblClick={handleDblClick("specialDealNew", T("specialDealNew", config.overlays.specialDealNewPrice))}
                    onDblTap={handleDblClick("specialDealNew", T("specialDealNew", config.overlays.specialDealNewPrice))}
                  />
                  {editMode && (
                    <Rect width={blockW} height={titleSize * 4.5 + priceSize * 1.5} {...editStroke} fill="transparent" />
                  )}
                </Group>
              );
            })()}

            {/* Top-right feature pills (gold circle + label) — independent list */}
            {config.overlays.showFeaturePills && config.overlays.featurePills.length > 0 && (() => {
              const pills = config.overlays.featurePills;
              const sx = positions.featurePills?.x ?? Math.round(w * 0.55);
              const sy = positions.featurePills?.y ?? Math.round(w * 0.05);
              const scale = config.overlays.featurePillScale ?? 1;
              const accent = config.overlays.featurePillAccent || SOFT_GOLD;
              const circle = Math.round(w * 0.08 * scale);
              const gap = Math.round(w * 0.025 * scale);
              const labelSize = Math.round(w * 0.022 * scale);
              const glyphs = ["♛", "❀", "✦", "✿", "★"];
              const onDarkBg = ["bold_banner", "catalogue", "split_dark"].includes(config.style);
              const autoLabel = shadeGround ? shadeGround.ink : onDarkBg ? COLORS.warmWhite : COLORS.charcoal;
              const labelFill = config.overlays.featurePillTextColor || autoLabel;
              const letterGap = 2;
              const availW = circle * 2;
              const measureWord = (word: string) =>
                word.length * (labelSize * 0.72) + Math.max(0, word.length - 1) * letterGap;
              const spaceW = labelSize * 0.4 + letterGap;
              const wrapPillLabel = (txt: string) => {
                const words = txt.split(/\s+/).filter(Boolean);
                const lines: string[] = [];
                let current = "";
                let currentW = 0;
                for (const word of words) {
                  const ww = measureWord(word);
                  if (!current) {
                    current = word;
                    currentW = ww;
                  } else if (currentW + spaceW + ww <= availW * 0.94) {
                    current += ` ${word}`;
                    currentW += spaceW + ww;
                  } else {
                    lines.push(current);
                    current = word;
                    currentW = ww;
                  }
                }
                if (current) lines.push(current);
                return lines.length > 0 ? lines : [txt];
              };
              return (
                <Group x={sx} y={sy} {...makeDragHandlers("featurePills")}>
                  {pills.map((label, i) => {
                    const vertical = config.overlays.featurePillLayout === "vertical";
                    // Reserve vertical space for wrapped label + underline below each pill
                    const slotH = circle * 2 + Math.round(w * 0.012) + labelSize * 1.2 * 2 + Math.round(w * 0.022);
                    const cx = vertical ? 0 : i * (circle * 2 + gap);
                    const cy = vertical ? i * (slotH + gap) : 0;
                    const key = `featurePill_${i}`;
                    const text = T(key, label);
                    const displayLines = wrapPillLabel(text);
                    const displayText = displayLines.join("\n");
                    const textY = circle * 2 + Math.round(w * 0.012);
                    const textBlockH = displayLines.length * labelSize * 1.2;
                    const underlineY = textY + textBlockH + Math.round(w * 0.014);
                    return (
                      <Group key={key} x={cx} y={cy}>
                        <Rect
                          width={circle * 2}
                          height={circle * 2}
                          cornerRadius={circle}
                          stroke={accent}
                          strokeWidth={Math.max(2, Math.round(w * 0.005))}
                        />
                        <Text
                          text={glyphs[i % glyphs.length]}
                          width={circle * 2}
                          height={circle * 2}
                          align="center"
                          verticalAlign="middle"
                          fontSize={circle * 0.95}
                          fill={accent}
                        />
                        <Text
                          y={textY}
                          width={circle * 2}
                          align="center"
                          text={displayText}
                          fontFamily={FONTS.sans}
                          fontStyle="900"
                          fontSize={labelSize}
                          fill={labelFill}
                          letterSpacing={2}
                          lineHeight={1.2}
                          onDblClick={handleDblClick(key, text)}
                          onDblTap={handleDblClick(key, text)}
                        />
                        <Line
                          points={[circle * 0.5, underlineY, circle * 1.5, underlineY]}
                          stroke={accent}
                          strokeWidth={2}
                        />
                      </Group>
                    );
                  })}
                </Group>
              );
            })()}

            {/* Bottom feature bar — independent list */}
            {config.overlays.showFeatureBar && config.overlays.featureBarItems.length > 0 && (() => {
              const items = config.overlays.featureBarItems;
              const fbScale = config.overlays.featureBarScale ?? 1;
              const fbAccent = config.overlays.featureBarAccent || SOFT_GOLD;
              const fbText = config.overlays.featureBarTextColor || COLORS.warmWhite;
              const fbBg = config.overlays.featureBarBgColor || COLORS.charcoal;
              const barH = Math.round(w * 0.11 * fbScale);
              const sy = positions.featureBar?.y ?? h - barH - Math.round(w * 0.095);
              const sx = positions.featureBar?.x ?? 0;
              const colW = w / items.length;
              const iconSize = Math.round(barH * 0.5);
              const labelSize = Math.round(w * 0.022 * fbScale);
              const glyphs = ["✦", "↑", "☾", "✿", "★"];
              return (
                <Group x={sx} y={sy} {...makeDragHandlers("featureBar")}>
                  <Rect width={w} height={barH} fill={fbBg} opacity={0.92} />
                  {items.map((label, i) => {
                    const key = `featureBar_${i}`;
                    return (
                      <Group key={key} x={i * colW}>
                        <Text
                          text={glyphs[i % glyphs.length]}
                          x={Math.round(w * 0.04)}
                          y={(barH - iconSize) / 2}
                          fontSize={iconSize}
                          fill={fbAccent}
                        />
                        <Text
                          text={T(key, label)}
                          x={Math.round(w * 0.04) + iconSize + Math.round(w * 0.015)}
                          width={colW - iconSize - Math.round(w * 0.06)}
                          height={barH}
                          verticalAlign="middle"
                          fontFamily={FONTS.sans}
                          fontStyle="900"
                          fontSize={labelSize}
                          fill={fbText}
                          letterSpacing={2}
                          onDblClick={handleDblClick(key, T(key, label))}
                          onDblTap={handleDblClick(key, T(key, label))}
                        />
                        {i < items.length - 1 && (
                          <Rect x={colW - 1} y={barH * 0.2} width={1} height={barH * 0.6} fill={fbAccent} opacity={0.5} />
                        )}
                      </Group>
                    );
                  })}
                  {editMode && <Rect width={w} height={barH} {...editStroke} fill="transparent" />}
                </Group>
              );
            })()}


            {/* User-added custom free text overlays */}
            {(config.overlays.customTexts ?? []).map((ct, idx) => {
              const key = `customText_${ct.id}`;
              const fontFamily = FONTS[ct.fontFamily] ?? FONTS.serif;
              const scaledSize = Math.round(ct.fontSize * (w / 1080));
              const fontStyle = [ct.bold ? "bold" : "", ct.italic ? "italic" : ""]
                .filter(Boolean)
                .join(" ") || "normal";
              const decoration = ct.underline ? "underline" : "";
              const textValue = T(key, ct.text);
              const boxW = Math.round((w * (ct.boxWidth ?? 80)) / 100);
              const boxH = Math.round((h * (ct.boxHeight ?? 20)) / 100);
              const pad = Math.round((ct.bgPadding ?? 16) * (w / 1080));
              const defX = Math.round(w * 0.1);
              const defY = Math.round(h * 0.1) + idx * Math.round(scaledSize * 1.4);
              const pos = positions[key] ?? { x: defX, y: defY };
              const autoWrap = ct.autoWrap !== false;
              const hasBg = !!ct.bgColor;
              const bgOpacity = (ct.bgOpacity ?? 100) / 100;
              return (
                <Group
                  key={key}
                  x={pos.x}
                  y={pos.y}
                  {...makeDragHandlers(key)}
                >
                  {hasBg && (
                    <Rect
                      width={boxW}
                      height={boxH}
                      fill={ct.bgColor}
                      opacity={bgOpacity}
                      cornerRadius={Math.round(w * 0.008)}
                    />
                  )}
                  <Text
                    text={textValue}
                    x={pad}
                    y={pad}
                    width={Math.max(10, boxW - pad * 2)}
                    height={Math.max(10, boxH - pad * 2)}
                    align={ct.align}
                    fontFamily={fontFamily}
                    fontSize={scaledSize}
                    fontStyle={fontStyle}
                    textDecoration={decoration}
                    fill={ct.color}
                    wrap={autoWrap ? "word" : "none"}
                    ellipsis={!autoWrap}
                    onDblClick={handleDblClick(key, textValue)}
                    onDblTap={handleDblClick(key, textValue)}
                  />
                  {editMode && (
                    <Rect
                      width={boxW}
                      height={boxH}
                      {...editStroke}
                      fill="transparent"
                    />
                  )}
                </Group>
              );
            })}

            {/* Snap guides overlay */}
            {guides.x !== undefined && (
              <Line points={[guides.x, 0, guides.x, h]} name={EDIT_GUIDE} stroke="#3b82f6" strokeWidth={1} dash={[8, 6]} />
            )}
            {guides.y !== undefined && (
              <Line points={[0, guides.y, w, guides.y]} name={EDIT_GUIDE} stroke="#3b82f6" strokeWidth={1} dash={[8, 6]} />
            )}
          </Layer>
        </Stage>
      </>
    );
  },
);
BrandedEditor.displayName = "BrandedEditor";
