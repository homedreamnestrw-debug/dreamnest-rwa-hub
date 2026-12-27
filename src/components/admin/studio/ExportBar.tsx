import { RefObject, useMemo } from "react";
import Konva from "konva";
import { Button } from "@/components/ui/button";
import { Download, Copy, Share2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { saveAs } from "file-saver";
import { exportPoster } from "./exportPoster";

interface Props {
  stageRef: RefObject<Konva.Stage>;
  filenameBase: string;
  caption: string;
  /** False while the photo is still loading or could not be loaded. */
  ready?: boolean;
  /** Called once the picture has left the Studio. */
  onExported?: () => void;
}

/** Phones and some computers can hand a picture straight to WhatsApp, Instagram and other apps. */
function canSharePictures(): boolean {
  try {
    return Boolean(navigator.canShare?.({ files: [new File([], "poster.jpg", { type: "image/jpeg" })] }));
  } catch {
    return false;
  }
}

export function ExportBar({ stageRef, filenameBase, caption, ready = true, onExported }: Props) {
  const canShare = useMemo(canSharePictures, []);

  const picture = (type: "image/png" | "image/jpeg") => {
    if (!stageRef.current) return null;
    try {
      return exportPoster(stageRef.current, type);
    } catch {
      toast({
        title: "The picture could not be made",
        description: "One of the photos does not allow it. Choose another photo or upload it again.",
        variant: "destructive",
      });
      return null;
    }
  };

  const download = (type: "image/png" | "image/jpeg") => {
    const blob = picture(type);
    if (!blob) return;
    saveAs(blob, `${filenameBase}.${type === "image/jpeg" ? "jpg" : "png"}`);
    onExported?.();
  };

  const share = async () => {
    const blob = picture("image/jpeg");
    if (!blob) return;
    // Instagram drops text that comes with a picture, so the caption waits in the
    // clipboard. Not awaited: the share sheet must open within the same tap.
    const copied = caption ? navigator.clipboard?.writeText(caption).then(() => true, () => false) : undefined;
    try {
      await navigator.share({ files: [new File([blob], `${filenameBase}.jpg`, { type: "image/jpeg" })] });
      onExported?.();
      if (await copied) toast({ title: "Caption copied", description: "Paste it under your post." });
    } catch (e) {
      if ((e as Error).name === "AbortError") return; // closed the share list
      toast({ title: "Sharing did not open", description: "Download the picture instead.", variant: "destructive" });
    }
  };

  const copyPicture = async () => {
    const blob = picture("image/png");
    if (!blob) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      toast({ title: "Picture copied", description: "Paste it into WhatsApp Web or a document." });
      onExported?.();
    } catch {
      toast({
        title: "Copy failed",
        description: "This browser does not allow copying pictures. Download it instead.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="space-y-2">
      {canShare && (
        <>
          <Button className="h-11 w-full" onClick={share} disabled={!ready}>
            <Share2 className="h-4 w-4" /> Share picture
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            Opens your device's list: WhatsApp, Instagram and others.{caption && " The caption is copied for you."}
          </p>
        </>
      )}
      <Button
        className="h-11 w-full"
        variant={canShare ? "outline" : "default"}
        onClick={() => download("image/png")}
        disabled={!ready}
      >
        <Download className="h-4 w-4" /> Download picture
      </Button>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={() => download("image/jpeg")} disabled={!ready}>
          Download JPG
        </Button>
        <Button variant="outline" onClick={copyPicture} disabled={!ready}>
          <Copy className="h-4 w-4" /> Copy picture
        </Button>
      </div>
    </div>
  );
}
