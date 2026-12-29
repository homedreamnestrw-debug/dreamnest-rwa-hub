import { useEffect, useState } from "react";

export type PhotoStatus = "loading" | "loaded" | "failed";

/** A photo ready to be drawn. Safari draws nothing for one that has arrived but is not decoded yet. */
export async function loadPhoto(url: string) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = reject;
    image.src = url;
  });
  await image.decode?.().catch(() => undefined);
  return image;
}

export function usePhoto(url: string): [HTMLImageElement | undefined, PhotoStatus] {
  const [photo, setPhoto] = useState<{ url: string; image?: HTMLImageElement }>();
  useEffect(() => {
    if (!url) return;
    let current = true;
    const show = (image?: HTMLImageElement) => current && setPhoto({ url, image });
    loadPhoto(url).then(show, () => show());
    return () => {
      current = false;
    };
  }, [url]);
  if (!url || photo?.url !== url) return [undefined, "loading"];
  return [photo.image, photo.image ? "loaded" : "failed"];
}
