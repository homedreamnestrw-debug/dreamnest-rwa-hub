import { useEffect, useMemo, useRef, useState } from "react";
import { useIsFetching } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Copy, Check, Sparkles, Loader2, Languages } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import {
  CaptionInput,
  CaptionType,
  countHashtags,
  finishAiCaption,
  generateCaption,
  MAX_CAPTION_LENGTH,
  MAX_HASHTAGS,
} from "./templates/captionTemplates";
import { fmtRWF, ProductData } from "./templates/productCardRenderers";
import type { PosterPricing } from "./templates/posterPrice";
import { captionTypeFor, type PostPurpose } from "./postPurpose";
import type { EditedCaptions } from "./posterDraft";
import type { StudioProductDetails } from "@/hooks/useStudioProducts";
import { LanguageSelector } from "./LanguageSelector";
import {
  LANGUAGE_OPTIONS,
  pickLocalizedDescription,
  StudioLanguage,
} from "@/lib/studioLanguage";
import { useWebsiteContent } from "@/hooks/useWebsiteContent";
import { DEFAULT_SHOP_ADDRESS } from "@/lib/storeAddress";
import { WHATSAPP_NUMBER } from "./templates/brandTokens";
import { cn } from "@/lib/utils";

interface Props {
  product: ProductData | null;
  purpose: PostPurpose;
  /** Price of the poster, so the caption can never say another one. */
  pricing: PosterPricing;
  details: StudioProductDetails | undefined;
  detailsLoading: boolean;
  full: boolean;
  onFullChange: (full: boolean) => void;
  /** Captions typed by hand or written by the AI, and the price they were written with. */
  edited: EditedCaptions;
  editedPrice: string;
  onEdited: (captions: EditedCaptions, price: string) => void;
  onCaptionChange?: (s: string) => void;
  language: StudioLanguage;
  onLanguageChange: (language: StudioLanguage) => void;
}

export function CaptionPanel({
  product, purpose, pricing, details, detailsLoading, full, onFullChange,
  edited, editedPrice, onEdited, onCaptionChange, language, onLanguageChange,
}: Props) {
  const type: CaptionType = full ? "full" : captionTypeFor(purpose);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [batchLoading, setBatchLoading] = useState(false);

  const { content } = useWebsiteContent();
  // AI captions keep the address and phone they were made with, so wait for the latest ones.
  const settingsLoading = useIsFetching({ queryKey: ["website-content"] }) > 0;

  // An AI reply still on its way for another product or kind of post must be ignored when it arrives.
  const context = useRef(0);
  useEffect(() => {
    context.current += 1;
  }, [product?.id, type]);

  const latest = useRef(edited);
  latest.current = edited;
  const edit = (captions: EditedCaptions) => onEdited(captions, pricing.caption);

  const inputFor = (lang: StudioLanguage): CaptionInput | null => {
    if (!product) return null;
    return {
      productName: product.name,
      priceText: pricing.caption,
      wasText: pricing.was ? fmtRWF(pricing.was) : undefined,
      discountPct: pricing.pct,
      upTo: pricing.upTo,
      type,
      categoryName: product.categoryName,
      description: pickLocalizedDescription({ ...details, description: product.description }, lang),
      keyFeatures: details?.key_features,
      whatsIncluded: details?.whats_included,
      address: content.contact_address || DEFAULT_SHOP_ADDRESS,
      phone: content.contact_phone || WHATSAPP_NUMBER,
      language: lang,
    };
  };

  const templateCaption = useMemo(() => {
    const input = inputFor(language);
    return input ? generateCaption(input) : "";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, type, pricing.caption, pricing.was, pricing.pct, details, content, language]);

  const aiProduct = product && {
    ...product,
    // The prompt adds "RWF" itself.
    price: pricing.caption.replace("RWF ", ""),
    key_features: details?.key_features ?? [],
    whats_included: details?.whats_included ?? [],
  };

  const activeText = edited[language] ?? (Object.keys(edited).length === 0 ? templateCaption : "");
  const caption = activeText;

  useEffect(() => {
    onCaptionChange?.(caption);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caption]);

  const generateAI = async () => {
    if (!product) return;
    setLoading(true);
    const startedFor = context.current;
    try {
      const { data, error } = await supabase.functions.invoke("gemini-generate", {
        body: { mode: "caption", product: aiProduct, captionType: type, salePct: pricing.pct, language },
      });
      if (startedFor !== context.current) return;
      if (error) throw error;
      if (!data?.text) throw new Error("Empty response");
      edit({ ...latest.current, [language]: finishAiCaption(data.text, inputFor(language)!) });
      toast({ title: "AI caption generated" });
    } catch (e: any) {
      toast({ title: "AI failed", description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const generateAll = async () => {
    if (!product) return;
    setBatchLoading(true);
    const startedFor = context.current;
    try {
      const { data, error } = await supabase.functions.invoke("gemini-generate", {
        body: {
          mode: "caption",
          product: aiProduct,
          captionType: type,
          salePct: pricing.pct,
          languages: ["en", "fr", "rw"],
        },
      });
      if (startedFor !== context.current) return;
      if (error) throw error;
      if (!data?.texts) throw new Error("Empty response");
      edit(
        Object.fromEntries(
          Object.entries(data.texts as Record<StudioLanguage, string>).map(([lang, text]) => [
            lang,
            finishAiCaption(text, inputFor(lang as StudioLanguage)!),
          ]),
        ),
      );
      toast({ title: "Captions generated in 3 languages" });
    } catch (e: any) {
      toast({ title: "AI failed", description: e.message, variant: "destructive" });
    } finally {
      setBatchLoading(false);
    }
  };

  const copy = async () => {
    if (!caption) return;
    await navigator.clipboard.writeText(caption);
    setCopied(true);
    toast({ title: "Caption copied" });
    setTimeout(() => setCopied(false), 1500);
  };

  const hashtagCount = countHashtags(caption);
  const rows = type === "full" ? 18 : 9;
  const isEdited = Object.keys(edited).length > 0;
  const priceChanged = isEdited && Boolean(product) && editedPrice !== pricing.caption;
  const missing =
    type === "full" && details
      ? [
          !product?.description?.trim() && "description",
          !details.whats_included?.length && "What's Included",
          !details.key_features?.length && "Key Features",
        ].filter(Boolean)
      : [];

  const hasMultiple = Object.keys(edited).length >= 2;

  return (
    <div className="space-y-2">
      <h2 className="text-sm font-semibold">Caption</h2>
      <LanguageSelector value={language} onChange={onLanguageChange} className="flex [&>button]:flex-1" />
      <div className="grid grid-cols-2 gap-2">
        {([[false, "Short"], [true, "Full details"]] as const).map(([value, label]) => (
          <Button key={label} size="sm" variant={full === value ? "secondary" : "outline"} aria-pressed={full === value}
            onClick={() => onFullChange(value)}>
            {label}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="default" onClick={generateAI} disabled={!product || detailsLoading || settingsLoading || loading || batchLoading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          Write with AI
        </Button>
        <Button size="sm" variant="secondary" onClick={generateAll} disabled={!product || detailsLoading || settingsLoading || loading || batchLoading}>
          {batchLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Languages className="h-4 w-4" />}
          AI, all 3 languages
        </Button>
        <Button size="sm" variant="outline" onClick={copy} disabled={!caption}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          Copy
        </Button>
      </div>

      {hasMultiple ? (
        <Tabs value={language} onValueChange={(v) => onLanguageChange(v as StudioLanguage)}>
          <TabsList className="grid grid-cols-3">
            {LANGUAGE_OPTIONS.map((opt) => (
              <TabsTrigger key={opt.value} value={opt.value} className="text-xs">
                {opt.flag} {opt.value.toUpperCase()}
              </TabsTrigger>
            ))}
          </TabsList>
          {LANGUAGE_OPTIONS.map((opt) => (
            <TabsContent key={opt.value} value={opt.value} className="mt-2">
              <Textarea
                value={edited[opt.value] ?? ""}
                onChange={(e) => edit({ ...edited, [opt.value]: e.target.value })}
                rows={rows}
                placeholder={`No ${opt.label} caption yet — press AI, all 3 languages.`}
                aria-label="Caption" className="text-base md:text-sm"
              />
            </TabsContent>
          ))}
        </Tabs>
      ) : (
        <Textarea
          value={caption}
          onChange={(e) => edit({ ...edited, [language]: e.target.value })}
          rows={rows}
          placeholder="Choose a product, or type your own caption…"
          aria-label="Caption" className="text-base md:text-sm"
        />
      )}

      {caption && (
        <p className="text-xs text-muted-foreground">
          <span className={cn(hashtagCount > MAX_HASHTAGS && "font-medium text-destructive")}>
            {hashtagCount} of {MAX_HASHTAGS} hashtags
          </span>
          {" · "}
          <span className={cn(caption.length > MAX_CAPTION_LENGTH && "font-medium text-destructive")}>
            {caption.length.toLocaleString("en-US")} of {MAX_CAPTION_LENGTH.toLocaleString("en-US")} characters
          </span>
          {" (Instagram limits)"}
        </p>
      )}
      {priceChanged && (
        <p className="rounded-md bg-amber-100 p-2 text-xs text-amber-950">
          The price on the poster is now {pricing.caption || "empty"}. This caption was written with{" "}
          {editedPrice || "no price"}.
        </p>
      )}
      {isEdited && (
        <Button size="sm" variant="link" className="h-auto p-0" onClick={() => onEdited({}, "")}>
          Go back to the ready-made caption
        </Button>
      )}
      {missing.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Not filled in for this product: {missing.join(", ")}. Add it in Admin → Products to show it here.
        </p>
      )}
    </div>
  );
}
