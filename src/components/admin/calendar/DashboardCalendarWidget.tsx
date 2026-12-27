import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { Panel } from "@/components/admin/analytics/shared";
import { Button } from "@/components/ui/button";
import { dayLabel, isRestock, itemsBetween, kigaliToday, lateItems, plusDays, type CalendarItem } from "./agenda";
import { ItemDialog } from "./ItemDialog";
import { ItemList } from "./ItemRow";
import { useCalendarActions, useCalendarRows, useCalendarStaff } from "./useCalendarData";

const SHOWN = 5;

/** What is late, then what comes in the next two weeks. */
export function DashboardCalendarWidget() {
  const { data: rows, isError } = useCalendarRows();
  const staff = useCalendarStaff();
  const actions = useCalendarActions();
  const [dialog, setDialog] = useState<{ item: CalendarItem | null } | null>(null);
  const today = kigaliToday();
  // Restocks already stand in "To do now".
  const items = rows
    ? [...lateItems(rows, today), ...itemsBetween(rows, today, plusDays(today, 14)).filter((i) => i.day >= today && !i.done && !isRestock(i))]
    : [];

  return (
    <Panel title="Calendar" action={<Link to="/admin/calendar" className="text-sm font-medium underline underline-offset-4">Open calendar</Link>}>
      {items.length ? (
        <ItemList items={items.slice(0, SHOWN)} today={today} staff={staff} actions={actions} onOpen={(item) => setDialog({ item })}
          lead={(i) => dayLabel(i.day, today)} />
      ) : (
        <p className="py-4 text-center text-sm text-muted-foreground">
          {isError ? "The calendar could not be loaded." : rows ? "Nothing in the next two weeks." : "Loading"}
        </p>
      )}
      <Button size="sm" variant="outline" className="mt-2" onClick={() => setDialog({ item: null })}><Plus className="mr-1 h-4 w-4" /> Add reminder</Button>
      <ItemDialog open={!!dialog} onOpenChange={(open) => !open && setDialog(null)} item={dialog?.item ?? null} day={today} today={today} staff={staff} actions={actions} />
    </Panel>
  );
}
