import { forwardRef, useEffect } from "react";
import { Group, Layer, Rect, Stage, Text } from "react-konva";
import useImage from "use-image";
import Konva from "konva";
import type { AnnouncementDraft } from "./announcementDraft";
import { BrandLockup, CoverPhoto, DETAIL_FONT, fitText, GoldBadge, goldBadgeWidth, GoldRing, GoldWave, LuxuryGround,
  PosterFooter, usePosterAssets, WORDMARK_FONT } from "./PosterParts";
import type { PosterSlot } from "./AllSizes";
import { announcementTemplate, announcementText } from "./templates/announcementRenderers";
import { FORMATS, type PlatformFormat, SITE_URL } from "./templates/brandTokens";
import { luxuryFrameLayout, luxuryGround, luxuryInks } from "./templates/luxuryFrameLayout";
import type { ShopContact } from "./useShopContact";

interface Props extends Pick<PosterSlot, "scale" | "onStatus"> {
  draft: AnnouncementDraft;
  contact: ShopContact;
  /** Another size than the one chosen in the draft. */
  format?: PlatformFormat;
}

function textHeight(text: string, width: number, fontSize: number, fontFamily: string, fontStyle: string) {
  const probe = new Konva.Text({ text, width, fontSize, fontFamily, fontStyle, lineHeight: 1.2, wrap: "word" });
  const height = probe.height();
  probe.destroy();
  return height;
}

/** An announcement in the same green or chocolate look as the product posters. */
export const AnnouncementPoster = forwardRef<Konva.Stage, Props>(({ draft, contact, scale, onStatus, format = draft.format }, ref) => {
  const { w, h } = FORMATS[format];
  const template = announcementTemplate(draft.templateKey);
  const { headline, message } = announcementText(template, draft.values);
  const quiet = Boolean(template.respectful);
  const photoUrl = quiet ? "" : draft.photoUrl ?? "";
  const [photo, photoStatus] = useImage(photoUrl, "anonymous");
  const { emblem, fontsVersion } = usePosterAssets();
  const status = photoUrl && photoStatus !== "loaded" ? photoStatus : emblem ? "loaded" : "loading";
  useEffect(() => {
    onStatus?.(status);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const inks = luxuryInks();
  const { ground, groundDeep } = luxuryGround(draft.style, inks);
  const L = luxuryFrameLayout(w, h, false, false);
  const { unit, pad, bar } = L;
  const radius = unit * 0.045;
  const area = { x: pad, y: L.titleY + h * 0.012, w: w - pad * 2, h: L.waveY - h * 0.04 - L.titleY - h * 0.012 };
  // Wide pictures have the text beside the photo, the others below it.
  const wide = w > h * 1.2;
  const frame = !photoUrl ? area : { ...area, ...(wide ? { w: area.w * 0.5 } : { h: area.h * 0.62 }) };
  const inner = unit * 0.07;
  const box = !photoUrl
    ? { x: area.x + inner, y: area.y + inner, w: area.w - inner * 2, h: area.h - inner * 2 }
    : wide
      ? { x: area.x + frame.w + inner, y: area.y, w: area.w - frame.w - inner, h: area.h }
      : { x: area.x, y: area.y + frame.h + unit * 0.025, w: area.w, h: area.h - frame.h - unit * 0.025 };

  const badge = template.badge;
  const badgeAbove = badge && !photoUrl;
  const badgeH = badgeAbove ? unit * 0.09 : 0;
  const gap = message ? unit * 0.045 : 0;
  const textH = box.h - badgeH - gap;
  const min = unit * 0.02;
  // A story has room to spare, and is looked at for a few seconds only.
  const big = h > w * 1.2 ? 1.35 : 1;
  const headlineSize = fitText(headline, box.w, message ? textH * 0.6 : textH, big * unit * (photoUrl ? 0.1 : 0.12), WORDMARK_FONT, min, "600");
  const headlineH = textHeight(headline, box.w, headlineSize, WORDMARK_FONT, "600");
  const messageSize = message ? fitText(message, box.w, textH - headlineH, big * unit * (photoUrl ? 0.034 : 0.038), DETAIL_FONT, min * 0.7) : 0;
  const messageH = message ? textHeight(message, box.w, messageSize, DETAIL_FONT, "normal") : 0;
  const top = box.y + Math.max(0, (box.h - badgeH - headlineH - gap - messageH) / 2);
  const ruleW = Math.min(box.w, unit * 0.14);

  return (
    <Stage ref={ref} width={w * scale} height={h * scale} scaleX={scale} scaleY={scale} listening={false}>
      <Layer>
        {/* Remount once the fonts arrive: Konva only measures and draws text when its props change. */}
        <Group key={`fonts-${fontsVersion}`}>
          <LuxuryGround w={w} h={h} ground={ground} groundDeep={groundDeep} />
          <BrandLockup emblem={emblem} emblemH={L.emblemH} inks={inks} x={L.emblemX} y={L.headerY} ruleTo={w - L.emblemX * 2} />

          <Group x={frame.x} y={frame.y}>
            {photoUrl && (
              <Group clipFunc={(ctx) => {
                ctx.beginPath(); ctx.roundRect(0, 0, frame.w, frame.h, radius); ctx.closePath();
              }}>
                <Rect width={frame.w} height={frame.h} fill={inks.paper} />
                <CoverPhoto image={photo} w={frame.w} h={frame.h} zoom={1} offsetX={0} offsetY={0} />
              </Group>
            )}
            <GoldRing w={frame.w} h={frame.h} radius={radius} unit={unit} inks={inks} />
            {badge && photoUrl && <GoldBadge label={badge} x={unit * 0.035} y={unit * 0.035} unit={unit} inks={inks} color={groundDeep} />}
          </Group>

          {badgeAbove && (
            <GoldBadge label={badge} x={box.x + (box.w - goldBadgeWidth(badge, unit)) / 2} y={top} unit={unit} inks={inks} color={groundDeep} />
          )}
          <Text text={headline} x={box.x} y={top + badgeH} width={box.w} align="center" lineHeight={1.2} fill={inks.cream}
            fontFamily={WORDMARK_FONT} fontStyle="600" fontSize={headlineSize} />
          {message && (
            <>
              <Rect x={box.x + (box.w - ruleW) / 2} y={top + badgeH + headlineH + gap * 0.4} width={ruleW} height={Math.max(1, unit * 0.002)}
                fill={inks.goldMid} />
              <Text text={message} x={box.x} y={top + badgeH + headlineH + gap} width={box.w} align="center" lineHeight={1.2}
                fill={inks.cream} fontFamily={DETAIL_FONT} fontSize={messageSize} />
            </>
          )}

          <GoldWave w={w} h={h} y={L.waveY} inks={inks} />
          {!quiet && (
            <Group x={bar.x} y={bar.y}>
              <PosterFooter bar={{ ...bar, priceW: 0, addressW: bar.w * 0.55, contactW: bar.w * 0.45 }} unit={unit} inks={inks} ground={ground}
                price="" address={contact.address} phone={contact.phone} web={SITE_URL} showPrice={false} showAddress showPhone showWeb
                priceSize={0} textHandlers={() => ({})} />
            </Group>
          )}
        </Group>
      </Layer>
    </Stage>
  );
});
AnnouncementPoster.displayName = "AnnouncementPoster";
