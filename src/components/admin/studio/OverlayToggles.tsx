import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { OverlayToggles } from "./templates/productCardRenderers";

interface Props {
  value: OverlayToggles;
  onChange: (v: OverlayToggles) => void;
  /** Emerald Silk and Espresso Gold carry the tagline under the logo already. */
  luxury?: boolean;
}

/** Extra badges. New Arrival, Back in Stock and Sale come from what the post is about. */
export function OverlayTogglesPanel({ value, onChange, luxury = false }: Props) {
  const rows: { key: "showBestSeller" | "showLowStock" | "showWatermarkUrl"; label: string }[] = [
    { key: "showBestSeller", label: "Best Seller badge" },
    { key: "showLowStock", label: "“Only … left” badge, from your stock" },
    ...(luxury ? [] : [{ key: "showWatermarkUrl" as const, label: "Tagline" }]),
  ];
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.key} className="flex items-center justify-between rounded border px-2 py-1.5 text-xs">
          <Label htmlFor={r.key} className="flex-1 cursor-pointer">
            {r.label}
          </Label>
          <Switch id={r.key} checked={value[r.key]} onCheckedChange={(v) => onChange({ ...value, [r.key]: v })} />
        </div>
      ))}
    </div>
  );
}
