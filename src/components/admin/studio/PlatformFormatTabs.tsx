import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FORMATS, PlatformFormat } from "./templates/brandTokens";

interface Props {
  value: PlatformFormat;
  onChange: (v: PlatformFormat) => void;
}

export function PlatformFormatTabs({ value, onChange }: Props) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as PlatformFormat)}>
      <TabsList className="grid w-full grid-cols-5">
        {(Object.keys(FORMATS) as PlatformFormat[]).map((k) => (
          <TabsTrigger key={k} value={k} className="px-1 text-[10px]" title={FORMATS[k].label}>
            {FORMATS[k].short}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
