import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** A small box for a whole number from 0. */
export function NumberBox({ value, onChange, label, max = 100_000, className, disabled }: {
  value: number; onChange: (n: number) => void; label: string; max?: number; className?: string; disabled?: boolean;
}) {
  return (
    <Input type="number" inputMode="numeric" aria-label={label} min={0} max={max} disabled={disabled} placeholder="0" value={value === 0 ? "" : value}
      onChange={(e) => onChange(Math.max(0, Math.min(max, Math.trunc(Number(e.target.value)) || 0)))} onFocus={(e) => e.target.select()}
      className={cn("h-11 w-20 text-center text-base font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none", className)} />
  );
}
