import Konva from "konva";
import { EDIT_GUIDE } from "./BrandedEditor";

// Export at twice the post size (e.g. 2160×2160 for an Instagram post). Instagram and
// WhatsApp shrink uploads themselves; starting from a larger, crisper image keeps text
// edges and photo detail sharp after their compression instead of looking washed out.
const EXPORT_SCALE = 2;

function dataURLtoBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(",");
  const mime = header.match(/:(.*?);/)?.[1] ?? "image/png";
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** The poster without the dashed boxes and snap lines of the editor. */
function render(stage: Konva.Stage, type: "image/png" | "image/jpeg", quality: number, scale: number): string {
  const guides = stage.find(`.${EDIT_GUIDE}`).filter((node) => node.visible());
  guides.forEach((node) => node.visible(false));
  try {
    return stage.toDataURL({ mimeType: type, quality, pixelRatio: scale / (stage.scaleX() || 1) });
  } finally {
    guides.forEach((node) => node.visible(true));
  }
}

/** The poster as a picture file. */
export const exportPoster = (stage: Konva.Stage, type: "image/png" | "image/jpeg", scale = EXPORT_SCALE): Blob =>
  dataURLtoBlob(render(stage, type, type === "image/jpeg" ? 0.95 : 1, scale));

const THUMBNAIL_WIDTH = 360;

/** Small picture for the My posts list and the frames to choose from, or null when a photo does not allow it. */
export function posterThumbnail(stage: Konva.Stage, width = THUMBNAIL_WIDTH): string | null {
  try {
    return render(stage, "image/jpeg", 0.8, width / (stage.width() / (stage.scaleX() || 1)));
  } catch {
    return null;
  }
}
