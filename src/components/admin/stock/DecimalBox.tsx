import { useState } from "react";
import { Input } from "@/components/ui/input";
import { parseDecimal } from "@/lib/shipments";
import { cn } from "@/lib/utils";

/** A small box for a price or a rate, which may have decimals. Gives null while it is empty or no number. */
export function DecimalBox({ value, onChange, label, className, id, placeholder = "0" }: {
  value: number | null; onChange: (n: number | null) => void; label?: string; className?: string; id?: string; placeholder?: string;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const wrong = !!typed && parseDecimal(typed) === null;
  return (
    <Input id={id} inputMode="decimal" autoComplete="off" aria-label={label} aria-invalid={wrong} placeholder={placeholder} maxLength={16}
      value={typed ?? (value === null ? "" : value.toLocaleString("en-US", { maximumFractionDigits: 4 }))}
      onChange={(e) => { setTyped(e.target.value); onChange(parseDecimal(e.target.value)); }}
      onFocus={(e) => e.target.select()} onBlur={() => { if (!wrong) setTyped(null); }}
      className={cn("h-11 w-28 text-center text-base font-semibold tabular-nums", wrong && "border-destructive", className)} />
  );
}
