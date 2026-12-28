import { Minus, Plus } from "lucide-react";

export function QuantityStepper({ value, min, max, onChange, label }: { value: number; min: number; max?: number; onChange: (n: number) => void; label: string }) {
  const set = (n: number) => onChange(Math.max(min, Math.min(max ?? Infinity, Math.trunc(n) || 0)));
  const side = "grid w-14 place-items-center bg-muted disabled:opacity-40";
  return (
    <div className="flex h-12 overflow-hidden rounded-lg border bg-card">
      <button type="button" className={side} aria-label="One less" disabled={value <= min} onClick={() => set(value - 1)}><Minus className="h-4 w-4" /></button>
      <input type="number" inputMode="numeric" aria-label={label} value={value === 0 ? "" : value} placeholder="0" min={min} max={max}
        onChange={(e) => set(Number(e.target.value))} onFocus={(e) => e.target.select()}
        className="min-w-0 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none flex-1 border-x bg-transparent text-center text-xl font-semibold outline-none focus:bg-muted/40" />
      <button type="button" className={side} aria-label="One more" disabled={max !== undefined && value >= max} onClick={() => set(value + 1)}><Plus className="h-4 w-4" /></button>
    </div>
  );
}
