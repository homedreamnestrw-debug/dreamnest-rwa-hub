import { parseISO } from "date-fns";
import { plusDays } from "@/components/admin/calendar/agenda";

const FIXED_DAYS: Record<string, string> = {
  "01-01": "new_year",
  "02-14": "valentines",
  "04-07": "memorial_day",
  "07-04": "liberation_day",
  "12-25": "christmas",
};

/** The announcement that belongs to this day, if any. */
export function specialDay(day: string): string | null {
  const date = parseISO(day);
  const month = date.getMonth() + 1;
  const weekday = date.getDay();
  const nth = Math.ceil(date.getDate() / 7);
  if (month === 5 && weekday === 0 && nth === 2) return "mothers_day";
  if (month === 6 && weekday === 0 && nth === 3) return "fathers_day";
  if (month === 8 && weekday === 5 && nth === 1) return "umuganura";
  return FIXED_DAYS[day.slice(5)] ?? null;
}

/** The national week of mourning, 7 to 13 April: no product posts. */
export const isMourningDay = (day: string) => day.slice(5) >= "04-07" && day.slice(5) <= "04-13";

export const nextWeek = (today: string) => Array.from({ length: 7 }, (_, i) => plusDays(today, i + 1));

export interface WeekSlot {
  day: string;
  /** Announcement template for a special day; null for a product post. */
  special: string | null;
}

/** Days to post on in the coming week: special days first, the others spread evenly over the days without a post yet. */
export function weekSlots(today: string, count: number, taken: string[]): WeekSlot[] {
  const free = nextWeek(today).filter((day) => !taken.includes(day));
  const special = free.filter(specialDay).slice(0, count);
  const rest = free.filter((day) => !special.includes(day) && !isMourningDay(day));
  const wanted = Math.min(count - special.length, rest.length);
  const products = Array.from({ length: wanted }, (_, i) => rest[Math.floor((i * rest.length) / wanted)]);
  return [...special, ...products].sort().map((day) => ({ day, special: specialDay(day) }));
}
