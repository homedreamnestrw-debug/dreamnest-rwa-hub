import { Group, Rect, Text, Image as KImage, Line, Shape } from "react-konva";
import Konva from "konva";
import { FONTS, BRAND_NAME, WHATSAPP_NUMBER, SITE_URL } from "./templates/brandTokens";
import { type ProductData, type RenderConfig } from "./templates/productCardRenderers";
import { luxuryFrameLayout, luxuryInks, luxuryPriceText } from "./templates/luxuryFrameLayout";
import type { ElementPositions, ElementTexts } from "./BrandedEditor";

interface Props {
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

function PillarIcon({ index, size, color }: { index: number; size: number; color: string }) {
  const stroke = { stroke: color, strokeWidth: 1.7, lineCap: "round" as const, lineJoin: "round" as const };
  return <Group scaleX={size / 32} scaleY={size / 32}>
    {index % 3 === 0 ? <>
      <Rect x={3} y={15} width={26} height={10} cornerRadius={2} {...stroke} />
      <Rect x={5} y={8} width={22} height={7} cornerRadius={2} {...stroke} />
      <Line points={[3, 29, 3, 25, 29, 25, 29, 29]} {...stroke} />
      <Line points={[16, 9, 16, 15]} {...stroke} />
    </> : index % 3 === 1 ? <>
      <Shape sceneFunc={(ctx, shape) => {
        ctx.beginPath(); ctx.moveTo(5, 27); ctx.bezierCurveTo(5, 10, 17, 3, 28, 3);
        ctx.bezierCurveTo(28, 18, 17, 28, 5, 27); ctx.closePath(); ctx.fillStrokeShape(shape);
      }} {...stroke} />
      <Line points={[3, 30, 23, 9]} {...stroke} />
    </> : <>
      <Line points={[16, 2, 28, 7, 27, 18, 23, 25, 16, 30, 9, 25, 5, 18, 4, 7]} closed {...stroke} />
      <Line points={[10, 15, 14, 19, 22, 11]} {...stroke} />
    </>}
  </Group>;
}

function ContainedPhoto({ image, w, h, zoom, offsetX, offsetY }: {
  image?: HTMLImageElement; w: number; h: number; zoom: number; offsetX: number; offsetY: number;
}) {
  if (!image) return null;
  const fit = Math.min(w / image.width, h / image.height) * zoom;
  const iw = image.width * fit;
  const ih = image.height * fit;
  return <KImage image={image} x={(w - iw) / 2 + w * offsetX / 100}
    y={(h - ih) / 2 + h * offsetY / 100} width={iw} height={ih} />;
}

export function LuxuryFrame({ config, product, logo, image, satellites = [], w, h,
  texts = {}, positions = {}, editMode = false, locked = true,
  onPositionsChange, onEdit, onSwapImage }: Props) {
  const inks = luxuryInks();
  const dark = config.style === "espresso_frame";
  const bg = dark ? inks.espresso : inks.paper;
  const body = dark ? inks.paper : inks.emerald;
  const wave = dark ? inks.espressoWave : inks.emerald;
  const o = config.overlays;
  const layout = luxuryFrameLayout(w, h, o.showDescription, o.showFeatureBar);
  const { unit, pad, frame, footerY } = layout;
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
    const node = event.target;
    const stage = node.getStage();
    if (!stage) return;
    const rect = node.getClientRect();
    const origin = stage.container().getBoundingClientRect();
    onEdit(key, value, { x: origin.left + rect.x, y: origin.top + rect.y,
      w: Math.max(rect.width, 120), h: Math.max(rect.height, 24) });
  };
  const textHandlers = (key: string, value: string) => ({
    onDblClick: edit(key, value), onDblTap: edit(key, value),
  });
  const fitText = (value: string, width: number, height: number, size: number, font = FONTS[config.font]) => {
    const text = new Konva.Text({ text: value, width, fontSize: size, fontFamily: font, lineHeight: 1.15, wrap: "word" });
    while (text.height() > height && text.fontSize() > unit * 0.012) text.fontSize(text.fontSize() - 1);
    const result = text.fontSize();
    text.destroy();
    return result;
  };
  const title = t("productName", product?.name ?? "");
  const description = t("description", product?.description ?? "");
  const gallery = o.galleryView ? satellites.slice(0, o.gallerySatCount) : [];
  const inset = unit * 0.02;
  const galleryH = gallery.length ? frame.h * 0.2 : 0;
  const innerW = frame.w - inset * 2;
  const photoSide = Math.min(innerW, frame.h - inset * 2 - galleryH);
  const price = product ? luxuryPriceText(product.price, o.showSale, o.salePct, texts.price) : t("price", "");
  const iconW = unit * 0.067;
  const iconH = iconW * 1.06;
  const brandW = unit * 0.25;
  const lockupW = iconW + unit * 0.012 + brandW;
  const lockupX = (w - lockupW) / 2;
  const textSize = (size: number) => size * unit / 1080;

  return <>
    <Rect width={w} height={h} fill={bg} />
    {/* Compact centered signature: icon and wordmark share the same row. */}
    {o.showLogo && <Group {...position("logo", 0, h * 0.017)} {...drag("logo")} opacity={o.logoOpacity / 100}>
      <Line points={[pad, iconH / 2, lockupX - unit * 0.025, iconH / 2]} stroke={inks.gold} strokeWidth={unit * 0.0015} />
      <Line points={[lockupX + lockupW + unit * 0.025, iconH / 2, w - pad, iconH / 2]} stroke={inks.gold} strokeWidth={unit * 0.0015} />
      {logo ? <KImage image={logo} x={lockupX} y={0} width={iconW} height={iconH}
        crop={{ x: logo.width * 0.365, y: logo.height * 0.215, width: logo.width * 0.25, height: logo.height * 0.265 }} /> : null}
      <Text text={BRAND_NAME} x={lockupX + iconW + unit * 0.012} y={iconH * 0.15} width={brandW}
        height={iconH * 0.7} verticalAlign="middle" fontFamily={FONTS.serif} fontSize={unit * 0.034} fill={body} />
      <Text text="Bedding & Litterie" x={lockupX} y={iconH + unit * 0.007} width={lockupW}
        align="center" fontFamily={FONTS.sans} fontSize={unit * 0.012} fill={body} />
    </Group>}
    {o.showName && <Group {...position("productName", pad, layout.titleY)} {...drag("productName")}>
      <Text text={title} width={w - pad * 2} height={layout.titleH} align="center" verticalAlign="middle"
        fontFamily={FONTS[config.font]} fontStyle="bold" fill={body}
        fontSize={fitText(title, w - pad * 2, layout.titleH, textSize(o.luxuryTitleSize ?? 34))} {...textHandlers("productName", title)} />
    </Group>}
    <Group {...position("productImage", frame.x, frame.y)} {...drag("productImage")}>
      <Rect width={frame.w} height={frame.h} fill={inks.paper} cornerRadius={unit * 0.042}
        stroke={dark ? inks.gold : inks.emerald} strokeWidth={unit * 0.004} />
      <Rect x={unit * 0.007} y={unit * 0.007} width={frame.w - unit * 0.014} height={frame.h - unit * 0.014}
        cornerRadius={unit * 0.034} stroke={inks.gold} strokeWidth={unit * 0.0012} />
      <Group x={inset + (innerW - photoSide) / 2} y={inset} clipFunc={(ctx) => {
        ctx.beginPath(); ctx.roundRect(0, 0, photoSide, photoSide, unit * 0.024); ctx.closePath();
      }}>
        <ContainedPhoto image={image} w={photoSide} h={photoSide} zoom={o.mainImageZoom}
          offsetX={o.mainImageOffsetX} offsetY={o.mainImageOffsetY} />
      </Group>
      {gallery.map((img, index) => <Group key={index} x={inset + index * innerW / gallery.length}
        y={frame.h - galleryH - inset} onClick={() => onSwapImage?.(index)} onTap={() => onSwapImage?.(index)}>
        <ContainedPhoto image={img} w={innerW / gallery.length} h={galleryH} zoom={1} offsetX={0} offsetY={0} />
      </Group>)}
    </Group>
    {o.showDescription && <Group {...position("description", pad, layout.descriptionY)} {...drag("description")}>
      <Text text={description} width={w - pad * 2} height={layout.descriptionH * 0.9} align="center"
        verticalAlign="middle" fontFamily={FONTS[config.font]} lineHeight={1.15} fill={body}
        fontSize={fitText(description, w - pad * 2, layout.descriptionH * 0.9, textSize(o.luxuryDescriptionSize ?? 20))}
        {...textHandlers("description", description)} />
    </Group>}
    {o.showFeatureBar && <Group {...position("featureBar", pad, layout.featureY)} {...drag("featureBar")}>
      {o.featureBarItems.map((label, index) => {
        const col = (w - pad * 2) / Math.max(1, o.featureBarItems.length);
        const key = `featureBar_${index}`;
        const value = t(key, label);
        const iconSize = Math.min(unit * 0.04, col * 0.18);
        return <Group key={key} x={index * col}>
          <Group x={(col - iconSize) / 2}><PillarIcon index={index} size={iconSize} color={inks.gold} /></Group>
          <Text text={value} y={iconSize + h * 0.008} width={col * 0.92} x={col * 0.04}
            height={layout.featureH - iconSize - h * 0.012} align="center" fontFamily={FONTS.sans} fill={body}
            fontSize={fitText(value, col * 0.92, layout.featureH - iconSize - h * 0.012, unit * 0.02, FONTS.sans)}
            {...textHandlers(key, value)} />
          {index > 0 && <Line points={[0, 0, 0, layout.featureH * 0.78]} stroke={inks.gold} strokeWidth={1} />}
        </Group>;
      })}
    </Group>}
    <Shape fill={wave} stroke={inks.gold} strokeWidth={unit * 0.009} sceneFunc={(ctx, shape) => {
      ctx.beginPath(); ctx.moveTo(-10, footerY - h * 0.018);
      ctx.bezierCurveTo(w * 0.35, footerY + h * 0.08, w * 0.68, footerY - h * 0.07, w + 10, footerY + h * 0.012);
      ctx.lineTo(w + 10, h + 10); ctx.lineTo(-10, h + 10); ctx.closePath(); ctx.fillStrokeShape(shape);
    }} />
    <Group {...position("actionBar", pad, h * 0.91)} {...drag("actionBar")}>
      {o.showPrice && <Text text={price} width={w * 0.38} height={h * 0.062}
        verticalAlign="middle" fontFamily={FONTS.serif} fontStyle="bold" fill={inks.paper}
        fontSize={fitText(price, w * 0.38, h * 0.062, textSize(o.luxuryPriceSize ?? 30))} {...textHandlers("price", price)} />}
      <Group x={w * 0.4}>
        {o.showActionPhone && <Text text={t("actionPhone", WHATSAPP_NUMBER)} width={w * 0.44} align="right"
          fontFamily={FONTS.sans} fontSize={unit * 0.02} fill={inks.paper} {...textHandlers("actionPhone", t("actionPhone", WHATSAPP_NUMBER))} />}
        {o.showActionWeb && <Text text={t("actionWeb", SITE_URL)} y={h * 0.027} width={w * 0.44} align="right"
          fontFamily={FONTS.sans} fontSize={unit * 0.018} fill={inks.paper} {...textHandlers("actionWeb", t("actionWeb", SITE_URL))} />}

      </Group>
    </Group>
    {o.showAddress && <Group {...position("address", pad, h * 0.972)} {...drag("address")}>
      <Text text={t("address", o.addressText)} width={w - pad * 2} height={h * 0.023}
        align="center" verticalAlign="middle" fontFamily={FONTS.sans} fill={inks.paper}
        fontSize={fitText(t("address", o.addressText), w - pad * 2, h * 0.023, unit * 0.014, FONTS.sans)}
        {...textHandlers("address", t("address", o.addressText))} />
    </Group>}
    {o.showSale && <Group x={frame.x + inset} y={frame.y + inset}>
      <Rect width={unit * 0.15} height={unit * 0.045} fill={inks.emerald} cornerRadius={unit * 0.006} />
      <Text text={`${o.salePct}% OFF`} width={unit * 0.15} height={unit * 0.045} align="center" verticalAlign="middle"
        fontSize={unit * 0.021} fontFamily={FONTS.sans} fill={inks.paper} />
    </Group>}
    {(o.customTexts ?? []).map((ct, index) => {
      const key = `customText_${ct.id}`;
      const value = t(key, ct.text);
      const bw = w * ct.boxWidth / 100;
      const bh = h * ct.boxHeight / 100;
      const p = ct.bgPadding * w / 1080;
      return <Group key={key} {...position(key, pad, h * 0.3 + index * unit * 0.05)} {...drag(key)}>
        {ct.bgColor && <Rect width={bw} height={bh} fill={ct.bgColor} opacity={ct.bgOpacity / 100} />}
        <Text text={value} x={p} y={p} width={Math.max(10, bw - p * 2)} height={Math.max(10, bh - p * 2)}
          fontFamily={FONTS[ct.fontFamily]} fontSize={ct.fontSize * w / 1080} fill={ct.color} align={ct.align}
          fontStyle={[ct.bold ? "bold" : "", ct.italic ? "italic" : ""].join(" ").trim() || "normal"}
          textDecoration={ct.underline ? "underline" : ""} wrap={ct.autoWrap ? "word" : "none"}
          {...textHandlers(key, value)} />
      </Group>;
    })}
  </>;
}