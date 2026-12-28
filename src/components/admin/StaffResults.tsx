import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addMonths, format, parseISO, startOfMonth } from "date-fns";
import { dayKey, kigaliToday } from "@/components/admin/calendar/agenda";
import { plural } from "@/components/admin/WorkList";
import { Button } from "@/components/ui/button";
import { loadResults } from "@/lib/daysOff";
import { formatRF } from "@/lib/pos";

/** What one person sold at the POS in a month. Shows nothing until the database update has been run. */
export function StaffResults({ user }: { user: string }) {
  const [back, setBack] = useState(0);
  const month = dayKey(addMonths(startOfMonth(parseISO(kigaliToday())), -back));
  const { data, error, isLoading } = useQuery({ queryKey: ["staff", "results", month], queryFn: () => loadResults(month), retry: false });
  if ((error as { code?: string } | null)?.code === "PGRST202") return null;
  const mine = data?.find((r) => r.user_id === user);
  const rows: [string, string, string?][] = mine ? [
    ["Sales", formatRF(mine.sales_total), plural(mine.sale_count, "sale")],
    ["Discounts given", formatRF(mine.discounts)],
    ...(mine.closings ? [["Cash difference at closing",
      mine.cash_difference ? `${formatRF(Math.abs(mine.cash_difference))} ${mine.cash_difference < 0 ? "short" : "over"}` : "None", plural(mine.closings, "closing")] as [string, string, string]] : []),
  ] : [];

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-muted-foreground">{back ? format(parseISO(month), "MMMM yyyy") : "This month"}</h3>
        <Button size="sm" variant="ghost" className="-mr-2 h-7 px-2 text-xs" onClick={() => setBack(back ? 0 : 1)}>{back ? "This month" : "Last month"}</Button>
      </div>
      {error ? <p className="py-2 text-sm">The results could not be loaded.</p>
        : isLoading ? <p className="py-2 text-sm text-muted-foreground">Loading...</p>
        : !mine ? <p className="py-2 text-sm text-muted-foreground">No POS sales.</p> : (
          <dl className="divide-y text-sm">
            {rows.map(([label, value, detail]) => (
              <div key={label} className="flex items-center justify-between gap-3 py-2">
                <dt>{label}{detail && <span className="block text-xs text-muted-foreground">{detail}</span>}</dt>
                <dd className="shrink-0 font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}
    </div>
  );
}
