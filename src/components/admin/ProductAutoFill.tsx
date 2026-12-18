import { useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { ClipboardPaste, Camera, Loader2, Sparkles, Upload } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { parseProductDetails, type ProductDetails } from "@/lib/productDetails";

/** Shrink a photo to a JPEG data URL so it is quick to send to the AI. */
async function toDataUrl(src: Blob | string, maxSide = 1024): Promise<string> {
  const blob = typeof src === "string" ? await (await fetch(src, { mode: "cors" })).blob() : src;
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Could not open this image"));
      i.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff"; // transparent PNG cut-outs -> white, not black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productImages: string[];
  productName?: string;
  category?: string;
  /** Existing category names the AI may choose from. */
  categoryNames?: string[];
  /** Returns the category name it pre-selected, if any. */
  onApply: (details: ProductDetails) => string | null;
};

export function ProductAutoFill({ open, onOpenChange, productImages, productName, category, categoryNames, onApply }: Props) {
  const [tab, setTab] = useState<"paste" | "photo">("paste");
  const [pasted, setPasted] = useState("");
  const [notes, setNotes] = useState("");
  const [picked, setPicked] = useState<string | null>(null); // product image URL
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const selectedPhoto = file ? filePreview : picked ?? productImages[0] ?? null;

  const finish = (d: ProductDetails) => {
    const filled = [
      d.title && "title",
      d.description && "description",
      d.whats_included.length && "what's included",
      d.key_features.length && "key features",
    ].filter(Boolean);
    if (filled.length === 0) {
      toast({ title: "Nothing found to fill", description: "Check the text or try another photo.", variant: "destructive" });
      return;
    }
    const pickedCategory = onApply(d);
    toast({
      title: "Product details filled",
      description: `Filled ${filled.join(", ")}.${pickedCategory ? ` Category set to ${pickedCategory}.` : ""} Check them before saving.`,
    });
    onOpenChange(false);
    setPasted("");
    setNotes("");
    setFile(null);
    setFilePreview(null);
  };

  const fillFromPaste = () => {
    if (!pasted.trim()) {
      toast({ title: "Paste the product text first", variant: "destructive" });
      return;
    }
    finish(parseProductDetails(pasted));
  };

  const fillFromPhoto = async () => {
    const source = file ?? picked ?? productImages[0];
    if (!source) {
      toast({ title: "Choose a photo first", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      const image = await toDataUrl(source);
      const { data, error } = await supabase.functions.invoke("gemini-generate", {
        body: {
          mode: "details_from_image",
          image,
          text: notes,
          categories: categoryNames ?? [],
          product: { name: productName || undefined, category: category || undefined },
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      finish(data.details as ProductDetails);
    } catch (e: any) {
      toast({ title: "AI could not read the photo", description: e?.message ?? String(e), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Auto-fill product details</DialogTitle>
          <DialogDescription>
            Fills the name, description, What's Included and Key Features. You can edit everything before saving.
          </DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(v) => setTab(v as "paste" | "photo")}>
          <TabsList className="grid grid-cols-2">
            <TabsTrigger value="paste"><ClipboardPaste className="h-3.5 w-3.5 mr-1.5" /> Paste text</TabsTrigger>
            <TabsTrigger value="photo"><Camera className="h-3.5 w-3.5 mr-1.5" /> From photo (AI)</TabsTrigger>
          </TabsList>

          <TabsContent value="paste" className="space-y-3 mt-3">
            <Textarea
              rows={12}
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              placeholder={"Product Title:\n...\nProduct Description:\n...\nWhat's Included:\n* ...\nKey Features:\n* ..."}
            />
            <p className="text-xs text-muted-foreground">
              Paste text from Google or a supplier. Headings like Product Title, Product Description, What's Included and Key Features are recognised. Text without headings goes into the description.
            </p>
            <Button type="button" className="w-full" onClick={fillFromPaste}>
              <ClipboardPaste className="h-4 w-4 mr-2" /> Fill the form
            </Button>
          </TabsContent>

          <TabsContent value="photo" className="space-y-3 mt-3">
            {productImages.length > 0 && (
              <div>
                <Label className="text-xs">Use a product photo</Label>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {productImages.map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => { setPicked(u); setFile(null); setFilePreview(null); }}
                      className={`h-16 w-16 overflow-hidden rounded-md border-2 ${!file && (picked ?? productImages[0]) === u ? "border-primary" : "border-transparent"}`}
                    >
                      <img src={u} alt="" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="flex items-center gap-3">
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                <Upload className="h-3.5 w-3.5 mr-1.5" /> {productImages.length > 0 ? "Or choose another photo" : "Choose a photo"}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  setFile(f);
                  setFilePreview(URL.createObjectURL(f));
                }}
              />
              {selectedPhoto && <img src={selectedPhoto} alt="Selected" className="h-12 w-12 rounded object-cover" />}
            </div>
            <div>
              <Label className="text-xs">Notes for the AI (optional)</Label>
              <Textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. 3-piece set, glass with black crystals, silver trim"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              The AI only describes what it can see, so add size or material in the notes. Choosing a photo here does not add it to the product.
            </p>
            <Button type="button" className="w-full" onClick={fillFromPhoto} disabled={busy || !selectedPhoto}>
              {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Sparkles className="h-4 w-4 mr-2" />}
              {busy ? "Reading the photo..." : "Write details from photo"}
            </Button>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
