import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Panel } from "@/components/admin/analytics/shared";
import { useLocations } from "@/hooks/useLocations";
import { loadMyDrawerExpenses } from "@/lib/drawerExpenses";
import type { Expense } from "@/lib/expenses";
import { formatInt } from "@/lib/reportAggregations";
import { DrawerExpenseDialog } from "./DrawerExpenseDialog";

/** What this person paid from the drawer. It can be changed until the day is closed. */
export function MyDrawerExpenses({ userId }: { userId: string }) {
  const { data: locations = [] } = useLocations();
  const { data: rows, isError } = useQuery({ queryKey: ["my-drawer-expenses", userId], queryFn: () => loadMyDrawerExpenses(userId) });
  const [open, setOpen] = useState<Expense | null>(null);

  return (
    <Panel title="My cash expenses">
      {!rows ? <p className="py-3 text-sm text-muted-foreground">{isError ? "Your expenses could not be loaded." : "Loading…"}</p>
        : !rows.length ? <p className="py-3 text-sm text-muted-foreground">None yet. Add one in the POS, next to Close the day.</p> : (
          <ul className="divide-y text-sm">
            {rows.map((e) => {
              const text = (
                <>
                  <span className="min-w-0">
                    <span className={e.closing_id ? "block" : "block underline underline-offset-4"}>{e.description || e.category}</span>
                    <span className="block text-xs text-muted-foreground">{format(parseISO(e.expense_date), "d MMM")} · {e.category} · {e.receipt_url ? "Receipt saved" : "No receipt"}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-semibold tabular-nums">{formatInt(e.amount)}</span>
                    <span className="block text-xs text-muted-foreground">{e.closing_id ? "Day closed" : "Tap to change"}</span>
                  </span>
                </>
              );
              const row = "flex w-full justify-between gap-3 py-2.5 text-left";
              return <li key={e.id}>{e.closing_id ? <div className={row}>{text}</div> : <button type="button" className={row} onClick={() => setOpen(e)}>{text}</button>}</li>;
            })}
          </ul>
        )}
      {open && <DrawerExpenseDialog key={open.id} expense={open} locationId={open.location_id!} locationName={locations.find((l) => l.id === open.location_id)?.name ?? "your branch"} onClose={() => setOpen(null)} />}
    </Panel>
  );
}
