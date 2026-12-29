import type Konva from "konva";

/** Longest side of the copy used on screen. */
const SCREEN_SIZE = 1400;
const copies = new WeakMap<HTMLImageElement, HTMLCanvasElement>();

function screenCopy(image: HTMLImageElement) {
  let copy = copies.get(image);
  if (!copy) {
    const scale = SCREEN_SIZE / Math.max(image.width, image.height);
    copy = document.createElement("canvas");
    copy.width = Math.round(image.width * scale);
    copy.height = Math.round(image.height * scale);
    const ctx = copy.getContext("2d");
    if (!ctx) return image;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, copy.width, copy.height);
    copies.set(image, copy);
  }
  return copy;
}

/**
 * Draws a photo with high-quality resampling: the browser default ("low") makes large product photos look
 * soft and grainy. On screen a smaller copy is enough and much quicker; a download is drawn larger and
 * always gets the full photo.
 */
export function drawPhoto(ctx: Konva.Context, image: HTMLImageElement, w: number, h: number) {
  ctx.setAttr("imageSmoothingEnabled", true);
  ctx.setAttr("imageSmoothingQuality", "high");
  const { a, b } = ctx._context.getTransform();
  const pixels = Math.max(w, h) * Math.hypot(a, b);
  const big = Math.max(image.width, image.height) > SCREEN_SIZE * 1.2;
  ctx.drawImage(big && pixels <= SCREEN_SIZE ? screenCopy(image) : image, 0, 0, w, h);
}
