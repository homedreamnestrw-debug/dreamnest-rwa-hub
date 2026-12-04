import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ElementTexts } from "./BrandedEditor";
import type { OverlayToggles, ProductData } from "./templates/productCardRenderers";

interface Props {
  product: ProductData | null;
  texts: ElementTexts;
  onTextsChange: (texts: ElementTexts) => void;
  value: OverlayToggles;
  onChange: (value: OverlayToggles) => void;
}

export function ShowcaseTextPanel({ product, texts, onTextsChange, value, onChange }: Props) {
  const mode = value.showDescription ? (value.showFeatureBar ? "both" : "description") : value.showFeatureBar ? "features" : "none";
  return <div className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor="showcase-name">Product name</Label>
      <Switch id="showcase-name" checked={value.showName} onCheckedChange={(showName) => onChange({ ...value, showName })} />
    </div>
    <Input aria-label="Product title" value={texts.productName ?? product?.name ?? ""}
      onChange={(e) => onTextsChange({ ...texts, productName: e.target.value })} />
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
      <Textarea id="showcase-description" value={texts.description ?? product?.description ?? ""} rows={3}
        onChange={(e) => onTextsChange({ ...texts, description: e.target.value })} />
    </div>}
    {value.showFeatureBar && value.featureBarItems.map((label, index) => <Input key={index}
      aria-label={`Feature ${index + 1}`} value={texts[`featureBar_${index}`] ?? label}
      onChange={(e) => onTextsChange({ ...texts, [`featureBar_${index}`]: e.target.value })} />)}
  </div>;
}