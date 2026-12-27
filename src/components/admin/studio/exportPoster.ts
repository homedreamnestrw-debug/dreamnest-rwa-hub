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

/** The poster as a picture file, without the dashed boxes and snap lines of the editor. */
export function exportPoster(stage: Konva.Stage, type: "image/png" | "image/jpeg", scale = EXPORT_SCALE): Blob {
  const guides = stage.find(`.${EDIT_GUIDE}`).filter((node) => node.visible());
  guides.forEach((node) => node.visible(false));
  try {
    return dataURLtoBlob(
      stage.toDataURL({
        mimeType: type,
        quality: type === "image/jpeg" ? 0.95 : 1,
        pixelRatio: scale / (stage.scaleX() || 1),
      }),
    );
  } finally {
    guides.forEach((node) => node.visible(true));
  }
}
