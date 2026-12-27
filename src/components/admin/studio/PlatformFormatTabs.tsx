import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FORMATS, PlatformFormat } from "./templates/brandTokens";

interface Props {
  value: PlatformFormat;
  onChange: (v: PlatformFormat) => void;
}

export function PlatformFormatTabs({ value, onChange }: Props) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as PlatformFormat)}>
      <TabsList className="grid w-full grid-cols-4">
        {(Object.keys(FORMATS) as PlatformFormat[]).map((k) => (
          <TabsTrigger key={k} value={k} title={FORMATS[k].label} className="px-1 text-xs">
            {FORMATS[k].short}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
