import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import type Konva from "konva";
import { saveAs } from "file-saver";
import { Download, Loader2, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { exportPoster } from "./exportPoster";
import { canSharePictures, sharePictures } from "./sharePictures";
import { FORMATS, type PlatformFormat } from "./templates/brandTokens";

export type PosterStatus = "loading" | "loaded" | "failed";

/** What a poster needs to be drawn in one of the four places. */
export interface PosterSlot {
  ref: Ref<Konva.Stage>;
  scale: number;
  onStatus?: (status: PosterStatus) => void;
}

export interface AllSizesProps {
  /** Draws the same post in the given size. */
  renderSize: (format: PlatformFormat, slot: PosterSlot) => ReactNode;
  filenameBase: string;
  caption: string;
  onExported?: () => void;
}

const SIZES = Object.keys(FORMATS) as PlatformFormat[];
const BOX = { w: 140, h: 190 };

export function AllSizesDialog({ open, onOpenChange, ...props }: AllSizesProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>All 4 sizes</DialogTitle>
          <DialogDescription>The same post for every place. Look at each one before you share it.</DialogDescription>
        </DialogHeader>
        <AllSizes {...props} />
      </DialogContent>
    </Dialog>
  );
}

function AllSizes({ renderSize, filenameBase, caption, onExported }: AllSizesProps) {
  const stages = useRef<Partial<Record<PlatformFormat, Konva.Stage | null>>>({});
  const [status, setStatus] = useState<Partial<Record<PlatformFormat, PosterStatus>>>({});
  const [files, setFiles] = useState<File[] | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [canShare] = useState(canSharePictures);
  const ready = SIZES.every((size) => status[size] === "loaded");
  const failed = blocked || SIZES.some((size) => status[size] === "failed");

  // The pictures are made before anyone taps: the share list only opens straight after a tap.
  useEffect(() => {
    if (!ready) return;
    let current = true;
    const make = async () => {
      const made: File[] = [];
      for (const size of SIZES) {
        await new Promise((next) => setTimeout(next, 30)); // lets the page breathe between two big pictures
        if (!current) return;
        const blob = exportPoster(stages.current[size]!, "image/jpeg");
        made.push(new File([blob], `${filenameBase}-${FORMATS[size].short.toLowerCase()}.jpg`, { type: "image/jpeg" }));
      }
      setFiles(made);
    };
    make().catch(() => current && setBlocked(true));
    return () => {
      current = false;
    };
  }, [ready, filenameBase]);

  const downloadAll = async () => {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    files!.forEach((file) => zip.file(file.name, file));
    saveAs(await zip.generateAsync({ type: "blob" }), `${filenameBase}.zip`);
    onExported?.();
  };

  return (
    <div className="space-y-4">
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {SIZES.map((size, i) => {
          const { w, h, label } = FORMATS[size];
          const scale = Math.min(BOX.w / w, BOX.h / h);
          return (
            <li key={size} className="flex flex-col items-center gap-2 text-center">
              <div className="flex items-center" style={{ height: BOX.h }}>
                <div className="overflow-hidden rounded-sm shadow" style={{ width: w * scale, height: h * scale }}>
                  {renderSize(size, {
                    ref: (stage) => {
                      stages.current[size] = stage;
                    },
                    scale,
                    onStatus: (next) => setStatus((prev) => ({ ...prev, [size]: next })),
                  })}
                </div>
              </div>
              <span className="text-xs">{label}</span>
              <Button size="sm" variant="outline" disabled={!files} aria-label={`Download ${label}`} onClick={() => {
                saveAs(files![i], files![i].name);
                onExported?.();
              }}>
                <Download className="h-3.5 w-3.5" /> JPG
              </Button>
            </li>
          );
        })}
      </ul>
      {failed && (
        <p role="alert" className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
          The pictures could not be made. Choose another photo or upload it again.
        </p>
      )}
      {!files && !failed && (
        <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Making the pictures…
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button variant={canShare ? "outline" : "default"} className="h-11" disabled={!files} onClick={downloadAll}>
          <Download className="h-4 w-4" /> Download all as one ZIP file
        </Button>
        {canShare && (
          <Button className="h-11" disabled={!files} onClick={async () => {
            if (await sharePictures(files!, caption)) onExported?.();
          }}>
            <Share2 className="h-4 w-4" /> Share all 4
          </Button>
        )}
      </div>
    </div>
  );
}
