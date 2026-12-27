import { RefObject, useMemo, useState } from "react";
import Konva from "konva";
import { Button } from "@/components/ui/button";
import { Download, Copy, LayoutGrid, Share2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { saveAs } from "file-saver";
import { AllSizesDialog, type AllSizesProps } from "./AllSizes";
import { exportPoster } from "./exportPoster";
import { canSharePictures, sharePictures } from "./sharePictures";
import { FORMATS, type PlatformFormat } from "./templates/brandTokens";

interface Props extends AllSizesProps {
  stageRef: RefObject<Konva.Stage>;
  /** The size on screen. */
  format: PlatformFormat;
  /** False while the photo is still loading or could not be loaded. */
  ready?: boolean;
}

export function ExportBar({ stageRef, format, filenameBase, caption, ready = true, onExported, renderSize }: Props) {
  const canShare = useMemo(canSharePictures, []);
  const [allSizes, setAllSizes] = useState(false);
  const filename = `${filenameBase}-${FORMATS[format].short.toLowerCase()}`;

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
    saveAs(blob, `${filename}.${type === "image/jpeg" ? "jpg" : "png"}`);
    onExported?.();
  };

  const share = async () => {
    const blob = picture("image/jpeg");
    if (blob && (await sharePictures([new File([blob], `${filename}.jpg`, { type: "image/jpeg" })], caption))) onExported?.();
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
      <Button variant="outline" className="w-full" onClick={() => setAllSizes(true)} disabled={!ready}>
        <LayoutGrid className="h-4 w-4" /> All 4 sizes at once
      </Button>
      <AllSizesDialog open={allSizes} onOpenChange={setAllSizes} renderSize={renderSize} filenameBase={filenameBase}
        caption={caption} onExported={onExported} />
    </div>
  );
}
