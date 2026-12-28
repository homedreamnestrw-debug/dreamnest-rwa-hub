/** Rules of the admin calendar: which day an entry falls on, what is done and what is late. Days are "yyyy-MM-dd" in Kigali. */
import { addDays, addMonths, addYears, differenceInCalendarDays, format, parseISO, startOfWeek } from "date-fns";
import { kindOf, type CalendarEvent, type CalendarTask, type Kind, type Priority } from "./types";

/** An event that was not ticked off counts as late for this many days, then it is left in the past. */
export const LATE_EVENT_DAYS = 7;

export const dayKey = (d: Date) => format(d, "yyyy-MM-dd");
export const plusDays = (day: string, n: number) => dayKey(addDays(parseISO(day), n));
export const daysBetween = (from: string, to: string) => differenceInCalendarDays(parseISO(to), parseISO(from));
export const kigaliToday = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kigali" }).format(now);

type Repeating = Pick<CalendarEvent, "is_recurring" | "recurrence_rule" | "recurrence_interval" | "recurrence_end_date">
  & Partial<Pick<CalendarEvent, "recurrence_days_of_week" | "recurrence_count" | "skipped_dates">>;

/** The days from..to on which something falls. Same rules as calendar_occurrences() in the database. */
export function occurrences(start: string, e: Repeating, from: string, to: string): string[] {
  if (!e.is_recurring || !e.recurrence_rule) return start >= from && start <= to ? [start] : [];
  const every = Math.max(e.recurrence_interval || 1, 1);
  const last = e.recurrence_end_date && e.recurrence_end_date < to ? e.recurrence_end_date : to;
  const count = e.recurrence_count ?? Infinity;
  const base = parseISO(start);
  const weekdays = e.recurrence_rule === "weekly" && e.recurrence_days_of_week?.length ? e.recurrence_days_of_week : null;
  const monday = startOfWeek(base, { weekStartsOn: 1 });
  // Always counted from the first date, so the 31st does not slide to another day after a short month.
  const nth = (n: number) => {
    if (weekdays) return addDays(base, n);
    if (e.recurrence_rule === "daily") return addDays(base, n * every);
    if (e.recurrence_rule === "weekly") return addDays(base, n * every * 7);
    return e.recurrence_rule === "monthly" ? addMonths(base, n * every) : addYears(base, n * every);
  };
  const out: string[] = [];
  for (let n = 0, found = 0; found < count; n++) {
    const date = nth(n);
    const day = dayKey(date);
    if (day > last) break;
    if (weekdays && !(weekdays.includes(date.getDay()) && Math.floor(differenceInCalendarDays(date, monday) / 7) % every === 0)) continue;
    found++;
    if (day >= from && !e.skipped_dates?.includes(day)) out.push(day);
  }
  return out;
}

export interface CalendarItem {
  key: string;
  day: string;
  endDay: string;
  /** "HH:mm", or null for the whole day. */
  time: string | null;
  title: string;
  kind: Kind;
  priority: Priority;
  done: boolean;
  /** A later repeat of a task that is still open: it can be ticked when its turn comes. */
  planned: boolean;
  repeats: boolean;
  assignedTo: string | null;
  forTeam: boolean;
  event?: CalendarEvent;
  task?: CalendarTask;
}

const hhmm = (time: string | null) => time?.slice(0, 5) ?? null;

const eventItem = (e: CalendarEvent, day: string): CalendarItem => ({
  key: `event-${e.id}-${day}`,
  day,
  endDay: plusDays(day, Math.max(0, e.end_date ? daysBetween(e.start_date, e.end_date) : 0)),
  time: e.all_day ? null : hhmm(e.start_time),
  title: e.title,
  kind: kindOf(e.event_type),
  priority: e.priority,
  done: e.status === "completed" || !!e.done_dates?.includes(day),
  planned: false,
  repeats: e.is_recurring,
  assignedTo: e.assigned_to,
  forTeam: !!e.for_team,
  event: e,
});

const taskItem = (t: CalendarTask, day: string): CalendarItem => ({
  key: `task-${t.id}-${day}`,
  day,
  endDay: day,
  time: hhmm(t.due_time),
  title: t.title,
  kind: "task",
  priority: t.priority,
  done: t.status === "completed",
  planned: day !== (t.due_date ?? ""),
  repeats: t.is_recurring,
  assignedTo: t.assigned_to,
  forTeam: !!t.for_team,
  task: t,
});

export interface CalendarRows { events: CalendarEvent[]; tasks: CalendarTask[] }

const order = (a: CalendarItem, b: CalendarItem) =>
  a.day.localeCompare(b.day) || Number(a.done) - Number(b.done) || (a.time ?? "").localeCompare(b.time ?? "") || a.title.localeCompare(b.title);

/** Everything that touches the days from..to. */
export function itemsBetween({ events, tasks }: CalendarRows, from: string, to: string): CalendarItem[] {
  const out: CalendarItem[] = [];
  events.filter((e) => e.status !== "cancelled").forEach((e) => {
    const length = e.end_date ? Math.max(0, daysBetween(e.start_date, e.end_date)) : 0;
    occurrences(e.start_date, e, plusDays(from, -length), to).forEach((day) => out.push(eventItem(e, day)));
  });
  tasks.filter((t) => t.due_date && t.status !== "cancelled").forEach((t) => {
    const repeats = t.is_recurring && t.status !== "completed";
    occurrences(t.due_date!, { ...t, is_recurring: repeats }, from, to).forEach((day) => out.push(taskItem(t, day)));
  });
  return out.sort(order);
}

export const onDay = (items: CalendarItem[], day: string) => items.filter((i) => i.day <= day && i.endDay >= day);

export const undatedTasks = ({ tasks }: CalendarRows) =>
  tasks.filter((t) => !t.due_date && (t.status === "todo" || t.status === "in_progress")).map((t) => taskItem(t, ""));

const isLinked = (e: CalendarEvent) => e.is_system && !!e.linked_entity_type;
export const isRestock = (i: CalendarItem) => !!i.event && isLinked(i.event) && i.event.linked_entity_type === "product";
/** Approved days off of one person. They are changed on the Staff page or by the person, not on the calendar. */
export const isDaysOff = (i: CalendarItem) => !!i.event && isLinked(i.event) && i.event.linked_entity_type === "staff_days_off";
/** A regular bill or a credit sale. It is done when it is paid on its own page, not by ticking it here. */
export const isBill = (i: CalendarItem) => !!i.event && isLinked(i.event) && ["expense_bill", "credit_sale"].includes(i.event.linked_entity_type!);
/** Made by the shop system for one invoice, delivery or product. It follows that record. */
export const isShopEntry = (i: CalendarItem) => !!i.event && isLinked(i.event);

export const openRestocks = ({ events }: CalendarRows) =>
  events.filter((e) => e.status === "pending" && isLinked(e) && e.linked_entity_type === "product").length;

/**
 * Open entries from before today, oldest first. Tasks, invoices and deliveries stay late until they are finished.
 * Other events only count for a week, and a repeating one only for its latest day. Holidays and team days are never late.
 */
export function lateItems({ events, tasks }: CalendarRows, today: string): CalendarItem[] {
  const yesterday = plusDays(today, -1);
  const lateTasks = tasks.filter((t) => t.due_date && t.due_date < today && (t.status === "todo" || t.status === "in_progress"))
    .map((t) => taskItem(t, t.due_date!));
  const lateEvents = events.flatMap((e) => {
    const kind = kindOf(e.event_type);
    if (e.status !== "pending" || kind === "holiday" || kind === "team" || (isLinked(e) && e.linked_entity_type === "product")) return [];
    const length = e.end_date ? Math.max(0, daysBetween(e.start_date, e.end_date)) : 0;
    const from = isLinked(e) ? e.start_date : plusDays(today, -LATE_EVENT_DAYS - length);
    const day = occurrences(e.start_date, e, from, plusDays(yesterday, -length)).at(-1);
    const item = day ? eventItem(e, day) : null;
    return item && !item.done ? [item] : [];
  });
  return [...lateTasks, ...lateEvents].sort(order);
}

/** The next turn of a repeating task: after its current date and, when catching up, not before today. */
export function nextDue(task: CalendarTask, notBefore = ""): string | null {
  if (!task.due_date || !task.is_recurring || !task.recurrence_rule) return null;
  const from = [plusDays(task.due_date, 1), notBefore].sort()[1];
  // Far enough for the longest step, counted from whichever date is later.
  const reach = { daily: 1, weekly: 7, monthly: 31, yearly: 366 }[task.recurrence_rule] * Math.max(task.recurrence_interval || 1, 1);
  return occurrences(task.due_date, task, from, plusDays(from, reach))[0] ?? null;
}

export const dayLabel = (day: string, today: string, pattern = "EEE d MMM") =>
  day === today ? "Today" : day === plusDays(today, 1) ? "Tomorrow" : format(parseISO(day), pattern);

export const whoText = (item: CalendarItem, staff: { user_id: string; full_name: string }[]) =>
  item.forTeam ? "Whole team" : staff.find((s) => s.user_id === item.assignedTo)?.full_name ?? null;
