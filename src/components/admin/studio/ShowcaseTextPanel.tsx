import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { StudioLanguage } from "@/lib/studioLanguage";
import type { ElementTexts } from "./BrandedEditor";
import { DEFAULT_PRICE_SIZE } from "./templates/luxuryFrameLayout";
import { pricingFor, type OverlayToggles, type ProductData } from "./templates/productCardRenderers";

interface Props {
  product: ProductData | null;
  texts: ElementTexts;
  onTextsChange: (texts: ElementTexts) => void;
  value: OverlayToggles;
  onChange: (value: OverlayToggles) => void;
  luxury?: boolean;
  language?: StudioLanguage;
  /** The product's own description in the chosen language. */
  description: string;
}

export function ShowcaseTextPanel({ product, texts, onTextsChange, value, onChange, luxury = false, language, description }: Props) {
  const mode = value.showDescription ? (value.showFeatureBar ? "both" : "description") : value.showFeatureBar ? "features" : "none";
  return <div className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor="showcase-name">Product name</Label>
      <Switch id="showcase-name" checked={value.showName} onCheckedChange={(showName) => onChange({ ...value, showName })} />
    </div>
    <Input aria-label="Product title" value={texts.productName ?? product?.name ?? ""}
      onChange={(e) => onTextsChange({ ...texts, productName: e.target.value })} />
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="showcase-price-visible">Show price</Label>
        <Switch id="showcase-price-visible" checked={value.showPrice} onCheckedChange={(showPrice) => onChange({ ...value, showPrice })} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="showcase-price">Price text</Label>
        <Input id="showcase-price" placeholder="10k" value={pricingFor(product, value, texts.price, language).poster}
          onChange={(e) => onTextsChange({ ...texts, price: e.target.value })} />
        <p className="text-xs text-muted-foreground">Type 10k, 22K, or your own text. The caption follows it. The price on the website stays unchanged.</p>
        <button type="button" className="text-xs text-primary underline" onClick={() => {
          const next = { ...texts }; delete next.price; onTextsChange(next);
        }}>Use product price</button>
      </div>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="showcase-address-visible">Show shop address</Label>
        <Switch id="showcase-address-visible" checked={value.luxuryShowAddress ?? true} onCheckedChange={(luxuryShowAddress) => onChange({ ...value, luxuryShowAddress })} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="showcase-address">Shop address</Label>
        <Input id="showcase-address" value={texts.address ?? value.addressText}
          onChange={(e) => {
            onTextsChange({ ...texts, address: e.target.value });
            onChange({ ...value, addressText: e.target.value });
          }} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="showcase-phone">Shop phone</Label>
        <Input id="showcase-phone" value={texts.actionPhone ?? value.phoneText}
          onChange={(e) => {
            onTextsChange({ ...texts, actionPhone: e.target.value });
            onChange({ ...value, phoneText: e.target.value });
          }} />
        <p className="text-xs text-muted-foreground">Address and phone start from Admin → Settings → Website Content → Contact.</p>
      </div>
      {([
        ["showActionPhone", "Show phone"],
        ["showActionWeb", "Show website"],
      ] as const).map(([key, label]) => <div key={key} className="flex items-center justify-between gap-2">
        <Label htmlFor={`showcase-${key}`}>{label}</Label>
        <Switch id={`showcase-${key}`} checked={value[key]} onCheckedChange={(on) => onChange({ ...value, [key]: on })} />
      </div>)}
      <div className={`grid gap-2 ${luxury ? "grid-cols-3" : "grid-cols-1"}`}>
        {([
          ...(luxury ? [
            ["luxuryTitleSize", "Title size", 34],
            ["luxuryDescriptionSize", "Description size", 20],
          ] as const : []),
          ["luxuryPriceSize", "Price size", DEFAULT_PRICE_SIZE],
        ] as const).map(([key, label, fallback]) => <div key={key} className="space-y-1">
          <Label htmlFor={`showcase-${key}`} className="text-xs">{label}</Label>
          <Input id={`showcase-${key}`} type="number" min={12} max={64} value={value[key] ?? fallback}
            onChange={(e) => onChange({ ...value, [key]: Math.max(12, Math.min(64, Number(e.target.value) || fallback)) })} />
        </div>)}
      </div>
    </div>
    <Label>Below the photo</Label>
    <Tabs value={mode} onValueChange={(next) => onChange({ ...value,
      showDescription: next === "description" || next === "both", showFeatureBar: next === "features" || next === "both" })}>
      <TabsList className="grid h-auto w-full grid-cols-2 gap-1">
        <TabsTrigger value="none">None</TabsTrigger><TabsTrigger value="features">Features</TabsTrigger>
        <TabsTrigger value="description">Description</TabsTrigger><TabsTrigger value="both">Both</TabsTrigger>
      </TabsList>
    </Tabs>
    {value.showDescription && <div className="space-y-1">
      <Label htmlFor="showcase-description">Description</Label>
      <Textarea id="showcase-description" value={texts.description ?? description} rows={3}
        onChange={(e) => onTextsChange({ ...texts, description: e.target.value })} />
    </div>}
    {value.showFeatureBar && value.featureBarItems.map((label, index) => <Input key={index}
      aria-label={`Feature ${index + 1}`} value={texts[`featureBar_${index}`] ?? label}
      onChange={(e) => onTextsChange({ ...texts, [`featureBar_${index}`]: e.target.value })} />)}
  </div>;
}