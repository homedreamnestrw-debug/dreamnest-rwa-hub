import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  COLORS,
  COLOR_OPTIONS,
  ColorKey,
  LUXURY_SHADES,
  FONT_OPTIONS,
  FontKey,
  LogoPosition,
  TextPosition,
} from "./templates/brandTokens";

export interface StyleControlsValue {
  font: FontKey;
  color: ColorKey;
  overlayOpacity: number;
  logoPosition: LogoPosition;
  textPosition: TextPosition;
}

interface Props {
  value: StyleControlsValue;
  onChange: (v: StyleControlsValue) => void;
}

export function StyleControls({ value, onChange }: Props) {
  const set = <K extends keyof StyleControlsValue>(
    k: K,
    v: StyleControlsValue[K],
  ) => onChange({ ...value, [k]: v });

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label className="text-xs">Font style</Label>
        <Select value={value.font} onValueChange={(v) => set("font", v as FontKey)}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {(["luxury", undefined] as const).map((group) => (
              <SelectGroup key={group ?? "classic"}>
                <SelectLabel className="text-[10px] uppercase tracking-widest text-muted-foreground">
                  {group ? "Luxury" : "Classic"}
                </SelectLabel>
                {FONT_OPTIONS.filter((f) => f.group === group).map((f) => (
                  <SelectItem key={f.key} value={f.key}>
                    {f.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">Color shade</Label>
        <Select
          value={value.color}
          onValueChange={(v) => set("color", v as ColorKey)}
        >
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {(["luxury", undefined] as const).map((group) => (
              <SelectGroup key={group ?? "classic"}>
                <SelectLabel className="text-[10px] uppercase tracking-widest text-muted-foreground">
                  {group ? "Luxury" : "Classic"}
                </SelectLabel>
                {COLOR_OPTIONS.filter((c) => c.group === group).map((c) => {
                  const shade = LUXURY_SHADES[c.key];
                  return (
                    <SelectItem key={c.key} value={c.key}>
                      <span className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-full border border-black/10"
                          style={{ background: shade
                            ? `linear-gradient(135deg, ${shade.ground} 55%, ${shade.accent} 55%)`
                            : COLORS[c.key] }} />
                        {c.label}
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label className="text-xs">Overlay opacity</Label>
          <span className="text-xs text-muted-foreground">
            {value.overlayOpacity}%
          </span>
        </div>
        <Slider
          value={[value.overlayOpacity]}
          min={0}
          max={80}
          step={5}
          onValueChange={([v]) => set("overlayOpacity", v)}
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">Logo position</Label>
        <RadioGroup
          value={value.logoPosition}
          onValueChange={(v) => set("logoPosition", v as LogoPosition)}
          className="grid grid-cols-3 gap-1.5 text-xs"
        >
          {(
            ["top-left", "top-right", "center", "bottom-left", "bottom-right"] as LogoPosition[]
          ).map((p) => (
            <label
              key={p}
              className="flex items-center gap-1.5 rounded border px-2 py-1.5 hover:bg-accent cursor-pointer"
            >
              <RadioGroupItem value={p} id={`lp-${p}`} />
              <span className="capitalize">{p.replace("-", " ")}</span>
            </label>
          ))}
        </RadioGroup>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">Text position</Label>
        <RadioGroup
          value={value.textPosition}
          onValueChange={(v) => set("textPosition", v as TextPosition)}
          className="grid grid-cols-3 gap-1.5 text-xs"
        >
          {(["top", "center", "bottom"] as TextPosition[]).map((p) => (
            <label
              key={p}
              className="flex items-center gap-1.5 rounded border px-2 py-1.5 hover:bg-accent cursor-pointer"
            >
              <RadioGroupItem value={p} id={`tp-${p}`} />
              <span className="capitalize">{p}</span>
            </label>
          ))}
        </RadioGroup>
      </div>
    </div>
  );
}
