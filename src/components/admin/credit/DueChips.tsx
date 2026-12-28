import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Input } from "@/components/ui/input";
import { inDays } from "@/lib/credit";

/** Picks a day: a few usual ones, or any other day up to a year ahead. */
export function DueChips({ value, onChange, options }: { value: string | null; onChange: (day: string) => void; options: { label: string; days: number }[] }) {
  const now = new Date();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {options.map(({ label, days }) => (
        <ChipButton key={days} on={value === inDays(now, days)} onClick={() => onChange(inDays(now, days))}>{label}</ChipButton>
      ))}
      <Input type="date" aria-label="Another day" className="h-9 w-[150px]" min={inDays(now, 0)} max={inDays(now, 365)}
        value={value ?? ""} onChange={(e) => { if (e.target.value) onChange(e.target.value); }} />
    </div>
  );
}
