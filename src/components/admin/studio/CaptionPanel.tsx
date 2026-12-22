import { useEffect, useMemo, useRef, useState } from "react";
import { useIsFetching, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { ProductData } from "./templates/productCardRenderers";
import { LanguageSelector } from "./LanguageSelector";
import {
  LANGUAGE_OPTIONS,
  pickLocalizedDescription,
  StudioLanguage,
  useStudioLanguage,
} from "@/lib/studioLanguage";
import { useWebsiteContent } from "@/hooks/useWebsiteContent";
import { DEFAULT_SHOP_ADDRESS } from "@/lib/storeAddress";
import { WHATSAPP_NUMBER } from "./templates/brandTokens";
import { cn } from "@/lib/utils";

interface Props {
  product: ProductData | null;
  salePct?: number;
  onCaptionChange?: (s: string) => void;
}

interface CaptionDetails {
  key_features?: string[];
  whats_included?: string[];
  is_online?: boolean;
  description_fr?: string | null;
  description_rw?: string | null;
}

const TYPES: { key: CaptionType; label: string }[] = [
  { key: "general", label: "General" },
  { key: "full", label: "Full product details" },
  { key: "launch", label: "Product launch" },
  { key: "sale", label: "Sale" },
  { key: "restock", label: "Restock" },
];

export function CaptionPanel({ product, salePct, onCaptionChange }: Props) {
  const [type, setType] = useState<CaptionType>("general");
  const [copied, setCopied] = useState(false);
  const [aiTexts, setAiTexts] = useState<Partial<Record<StudioLanguage, string>>>({});
  const [loading, setLoading] = useState(false);
  const [batchLoading, setBatchLoading] = useState(false);
  const { language, setLanguage } = useStudioLanguage();

  const { content } = useWebsiteContent();
  // AI captions keep the address and phone they were made with, so wait for the latest ones.
  const settingsLoading = useIsFetching({ queryKey: ["website-content"] }) > 0;

  // Fetched on its own so the product list stays light.
  const { data: details, isLoading: detailsLoading } = useQuery({
    queryKey: ["studio-caption-details", product?.id],
    queryFn: async () => {
      const row = (columns: string) =>
        supabase.from("products").select(columns).eq("id", product!.id!).maybeSingle();
      // Translations are asked for separately: if the database doesn't let us read
      // them, the lists must still load.
      const [lists, translations] = await Promise.all([
        row("key_features, whats_included, is_online"),
        row("description_fr, description_rw"),
      ]);
      if (lists.error) throw lists.error;
      return { ...(lists.data as object), ...(translations.data as object) } as CaptionDetails;
    },
    enabled: !!product?.id,
  });

  // A caption written for one product or type must not stay on the next one, and an
  // AI reply still on its way for the old one must be ignored when it arrives.
  const context = useRef(0);
  useEffect(() => {
    context.current += 1;
    setAiTexts({});
  }, [product?.id, type]);

  const inputFor = (lang: StudioLanguage): CaptionInput | null => {
    if (!product) return null;
    const pct = salePct ?? 10;
    const sale = type === "sale";
    return {
      productName: product.name,
      price: sale ? Math.round(product.price * (1 - pct / 100)) : product.price,
      originalPrice: product.price,
      discountPct: pct,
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
  }, [product, type, salePct, details, content, language]);

  const aiProduct = product && {
    ...product,
    key_features: details?.key_features ?? [],
    whats_included: details?.whats_included ?? [],
  };

  const activeText = aiTexts[language] ?? (Object.keys(aiTexts).length === 0 ? templateCaption : "");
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
        body: { mode: "caption", product: aiProduct, captionType: type, salePct, language },
      });
      if (startedFor !== context.current) return;
      if (error) throw error;
      if (!data?.text) throw new Error("Empty response");
      setAiTexts((prev) => ({ ...prev, [language]: finishAiCaption(data.text, inputFor(language)!) }));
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
          salePct,
          languages: ["en", "fr", "rw"],
        },
      });
      if (startedFor !== context.current) return;
      if (error) throw error;
      if (!data?.texts) throw new Error("Empty response");
      setAiTexts(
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
  const rows = type === "full" ? 18 : 6;
  const missing =
    type === "full" && details
      ? [
          !product?.description?.trim() && "description",
          !details.whats_included?.length && "What's Included",
          !details.key_features?.length && "Key Features",
        ].filter(Boolean)
      : [];

  const hasMultiple = Object.keys(aiTexts).length >= 2;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex-1 min-w-[140px] space-y-1.5">
          <Label className="text-xs">Caption type</Label>
          <Select value={type} onValueChange={(v) => { setType(v as CaptionType); }}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {TYPES.map((t) => (
                <SelectItem key={t.key} value={t.key}>{t.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <LanguageSelector value={language} onChange={setLanguage} size="xs" />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="default" onClick={generateAI} disabled={!product || detailsLoading || settingsLoading || loading || batchLoading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          AI ({language.toUpperCase()})
        </Button>
        <Button size="sm" variant="secondary" onClick={generateAll} disabled={!product || detailsLoading || settingsLoading || loading || batchLoading}>
          {batchLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Languages className="h-4 w-4" />}
          Generate All Languages
        </Button>
        <Button size="sm" variant="outline" onClick={copy} disabled={!caption}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          Copy
        </Button>
      </div>

      {hasMultiple ? (
        <Tabs value={language} onValueChange={(v) => setLanguage(v as StudioLanguage)}>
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
                value={aiTexts[opt.value] ?? ""}
                onChange={(e) => setAiTexts((prev) => ({ ...prev, [opt.value]: e.target.value }))}
                rows={rows}
                placeholder={`No ${opt.label} caption yet — click Generate All Languages.`}
                className="font-mono text-xs"
              />
            </TabsContent>
          ))}
        </Tabs>
      ) : (
        <Textarea
          value={caption}
          onChange={(e) => setAiTexts((prev) => ({ ...prev, [language]: e.target.value }))}
          rows={rows}
          placeholder="Select a product, then click AI to generate with Gemini…"
          className="font-mono text-xs"
        />
      )}

      {caption && (
        <p className="text-[11px] text-muted-foreground">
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
      {missing.length > 0 && (
        <p className="text-[11px] text-muted-foreground">
          Not filled in for this product: {missing.join(", ")}. Add it in Admin → Products to show it here.
        </p>
      )}
      {type === "full" && details?.is_online === false && (
        <p className="text-[11px] font-medium text-destructive">
          This product is not switched online, so customers won't find it on the website yet.
        </p>
      )}
    </div>
  );
}
