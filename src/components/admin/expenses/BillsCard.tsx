import { useState } from "react";
import { format, parseISO } from "date-fns";
import { Empty, Panel } from "@/components/admin/analytics/shared";
import { daysBetween, kigaliToday } from "@/components/admin/calendar/agenda";
import { plural } from "@/components/admin/WorkList";
import { Button } from "@/components/ui/button";
import { REPEATS, type Bill } from "@/lib/expenseBills";
import { formatInt } from "@/lib/reportAggregations";
import { cn } from "@/lib/utils";

const SHOWN = 4;

function dueText(due: string, today: string) {
  const days = daysBetween(today, due);
  if (days < 0) return `${plural(-days, "day")} late`;
  return days === 0 ? "Due today" : days === 1 ? "Due tomorrow" : `Due ${format(parseISO(due), "d MMMM")}`;
}

/** @param bills soonest first */
export function BillsCard({ bills, onAdd, onOpen, onPay }: {
  bills: Bill[]; onAdd: () => void; onOpen: (b: Bill) => void; onPay: (b: Bill) => void;
}) {
  const [all, setAll] = useState(false);
  const today = kigaliToday();
  return (
    <Panel title="Bills coming up" note={bills.length ? "RWF, all branches" : undefined}
      action={<Button variant="link" size="sm" className="h-auto p-0" onClick={onAdd}>Add a regular bill</Button>}>
      {bills.length === 0 ? <Empty>Add rent, salaries or internet once, and they come back here when they are due.</Empty> : (
        <ul className="divide-y">
          {(all ? bills : bills.slice(0, SHOWN)).map((b) => {
            const late = b.next_due < today;
            return (
              <li key={b.id} className="flex items-center gap-3 py-2.5 text-sm">
                <button type="button" onClick={() => onOpen(b)} className="min-w-0 flex-1 rounded text-left hover:underline">
                  <span className="block truncate font-medium">{b.name}</span>
                  <span className={cn("block text-xs", late ? "font-medium text-destructive" : "text-muted-foreground")}>
                    {dueText(b.next_due, today)}, {REPEATS[b.repeats].toLowerCase()}
                  </span>
                </button>
                <span className={b.amount ? "font-semibold tabular-nums" : "text-xs text-muted-foreground"}>{b.amount ? formatInt(b.amount) : "Amount changes"}</span>
                <Button size="sm" variant="outline" aria-label={`Pay ${b.name}`} onClick={() => onPay(b)}>Paid</Button>
              </li>
            );
          })}
        </ul>
      )}
      {bills.length > SHOWN && (
        <Button variant="link" size="sm" className="h-auto p-0 pt-2" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${bills.length}`}</Button>
      )}
    </Panel>
  );
}
