import { toast } from "@/hooks/use-toast";

/** Phones and some computers can hand pictures straight to WhatsApp, Instagram and other apps. */
export function canSharePictures(): boolean {
  try {
    return Boolean(navigator.canShare?.({ files: [new File([], "poster.jpg", { type: "image/jpeg" })] }));
  } catch {
    return false;
  }
}

/** Opens the device's share list. Must be called straight from a tap. True once the pictures were handed over. */
export async function sharePictures(files: File[], caption: string): Promise<boolean> {
  // Instagram drops text that comes with a picture, so the caption waits in the
  // clipboard. Not awaited: the share sheet must open within the same tap.
  const copied = caption ? navigator.clipboard?.writeText(caption).then(() => true, () => false) : undefined;
  try {
    await navigator.share({ files });
  } catch (e) {
    // AbortError: the share list was closed.
    if ((e as Error).name !== "AbortError")
      toast({ title: "Sharing did not open", description: "Download the picture instead.", variant: "destructive" });
    return false;
  }
  void copied?.then((done) => done && toast({ title: "Caption copied", description: "Paste it under your post." }));
  return true;
}
