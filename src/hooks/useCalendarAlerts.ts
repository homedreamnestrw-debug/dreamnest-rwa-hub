import { itemsBetween, kigaliToday, lateItems, plusDays, type CalendarItem } from "@/components/admin/calendar/agenda";
import { useCalendarRows, useCalendarUpdates } from "@/components/admin/calendar/useCalendarData";

const DAY_MS = 24 * 60 * 60 * 1000;

/** What is still open today, and tomorrow up to this time, for the bell. Late entries are the number in the menu. */
export function useCalendarAlerts(): { upcoming: CalendarItem[]; overdueCount: number } {
  useCalendarUpdates();
  const { data: rows } = useCalendarRows();
  if (!rows) return { upcoming: [], overdueCount: 0 };
  const now = Date.now();
  const today = kigaliToday();
  const upcoming = itemsBetween(rows, today, plusDays(today, 1)).filter((i) => {
    if (i.done || i.day < today) return false;
    const at = new Date(`${i.day}T${i.time ?? "00:00"}:00+02:00`).getTime();
    return at <= now + DAY_MS && (i.time ? at >= now : true);
  });
  return { upcoming, overdueCount: lateItems(rows, today).length };
}
