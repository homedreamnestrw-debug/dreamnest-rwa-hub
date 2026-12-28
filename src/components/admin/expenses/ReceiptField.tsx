import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Camera, ExternalLink, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { getDriveStatus } from "@/lib/googleDrive";

const MAX_BYTES = 15 * 1024 * 1024;

/** A photo or file to save to Google Drive, or a link typed by hand. */
export function ReceiptField({ file, onFile, url, onUrl, note, admin = true }: {
  file: File | null; onFile: (f: File | null) => void; url: string; onUrl: (url: string) => void;
  /** What was read from the photo. */
  note?: ReactNode; admin?: boolean;
}) {
  // Null while checking.
  const [connected, setConnected] = useState<boolean | null>(null);
  const [typing, setTyping] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    getDriveStatus().then((s) => active && setConnected(s.connected)).catch(() => active && setConnected(false));
    return () => { active = false; };
  }, []);

  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file?.type.startsWith("image/")) { setPreview(null); return; }
    const shown = URL.createObjectURL(file);
    setPreview(shown);
    return () => URL.revokeObjectURL(shown);
  }, [file]);

  const pick = (files: FileList | null) => {
    const picked = files?.[0];
    if (!picked) return;
    if (picked.size > MAX_BYTES) {
      toast({ title: "File too large", description: "Receipts can be up to 15 MB.", variant: "destructive" });
      return;
    }
    onFile(picked);
  };

  return (
    <div className="space-y-2">
      <Label>Receipt</Label>
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
      <input ref={picker} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
      {(file || (url && !typing)) && (
        <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-sm">
          {file ? (
            <span className="flex min-w-0 items-center gap-3">
              {preview ? <img src={preview} alt="" className="h-16 w-12 shrink-0 rounded border object-cover" /> : <Paperclip className="h-4 w-4 shrink-0" />}
              <span className="min-w-0"><span className="block truncate font-medium">{file.name}</span>{note && <span role="status" className="block text-xs text-muted-foreground">{note}</span>}</span>
            </span>
          ) : (
            <a href={url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-primary underline-offset-2 hover:underline"><ExternalLink className="h-4 w-4" /> View receipt</a>
          )}
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="Remove receipt"
            onClick={() => (file ? onFile(null) : onUrl(""))}><X className="h-4 w-4" /></Button>
        </div>
      )}
      {connected === false ? (
        <p className="text-xs text-muted-foreground">
          {admin ? <>To save receipt photos, <Link to="/admin/settings?tab=finance" className="underline">connect Google Drive in Settings</Link>.</> : "Receipt photos cannot be saved yet. Keep the paper receipt for an admin."} You can still paste a link.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" disabled={connected === null} onClick={() => camera.current?.click()}><Camera className="mr-1.5 h-4 w-4" /> Take photo</Button>
          <Button type="button" variant="outline" disabled={connected === null} onClick={() => picker.current?.click()}><Paperclip className="mr-1.5 h-4 w-4" /> Choose file</Button>
        </div>
      )}
      {!file && (typing || !url) && (
        <Input type="url" aria-label="Link to the receipt" placeholder="or paste a link: https://..." value={url} className="h-9 text-sm"
          onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} onChange={(e) => onUrl(e.target.value)} />
      )}
    </div>
  );
}
