import { describe, expect, it } from "vitest";
import { itemsBetween, lateItems, nextDue, occurrences, openRestocks } from "./agenda";
import type { CalendarEvent, CalendarTask } from "./types";

const event = (o: Partial<CalendarEvent>): CalendarEvent => ({
  id: "e", title: "Event", description: null, event_type: "reminder", start_date: "2026-12-01", end_date: null, start_time: null, end_time: null,
  all_day: true, color: "", priority: "medium", status: "pending", assigned_to: null, created_by: null, is_recurring: false, recurrence_rule: null,
  recurrence_interval: 1, recurrence_days_of_week: [], recurrence_count: null, recurrence_end_date: null, linked_entity_type: null,
  linked_entity_id: null, notes: null, attachments: [], is_system: false, ...o,
});
const task = (o: Partial<CalendarTask>): CalendarTask => ({
  id: "t", title: "Task", description: null, due_date: "2026-12-01", due_time: null, priority: "medium", status: "todo", assigned_to: null,
  created_by: null, category: "other", is_recurring: false, recurrence_rule: null, recurrence_interval: 1, recurrence_end_date: null, completed_at: null, ...o,
});
const days = (e: CalendarEvent, from: string, to: string) => occurrences(e.start_date, e, from, to);
const today = "2026-12-28";

describe("occurrences", () => {
  it("keeps the 31st after a short month", () => {
    expect(days(event({ start_date: "2026-12-31", is_recurring: true, recurrence_rule: "monthly" }), "2026-12-01", "2027-05-01"))
      .toEqual(["2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });
  it("respects every second week on chosen weekdays", () => {
    const e = event({ start_date: "2026-12-09", is_recurring: true, recurrence_rule: "weekly", recurrence_interval: 2, recurrence_days_of_week: [1, 3] });
    expect(days(e, "2026-12-01", "2027-01-10")).toEqual(["2026-12-09", "2026-12-21", "2026-12-23", "2027-01-04", "2027-01-06"]);
  });
  it("counts repeats from the start and leaves out the removed one", () => {
    const e = event({ start_date: "2026-12-01", is_recurring: true, recurrence_rule: "daily", recurrence_count: 4, skipped_dates: ["2026-12-03"] });
    expect(days(e, "2026-12-02", "2026-12-31")).toEqual(["2026-12-02", "2026-12-04"]);
  });
});

describe("itemsBetween", () => {
  it("shows an event that started before the first day and later repeats of a task", () => {
    const items = itemsBetween({
      events: [event({ start_date: "2026-12-26", end_date: "2026-12-29" })],
      tasks: [task({ due_date: "2026-12-28", is_recurring: true, recurrence_rule: "weekly" })],
    }, today, "2027-01-05");
    expect(items.map((i) => [i.day, i.endDay, i.planned])).toEqual([
      ["2026-12-26", "2026-12-29", false], ["2026-12-28", "2026-12-28", false], ["2027-01-04", "2027-01-04", true],
    ]);
  });
  it("marks only the ticked day of a repeating event as done", () => {
    const e = event({ start_date: "2026-12-28", is_recurring: true, recurrence_rule: "daily", done_dates: ["2026-12-28"] });
    expect(itemsBetween({ events: [e], tasks: [] }, today, "2026-12-29").map((i) => i.done)).toEqual([true, false]);
  });
});

describe("lateItems", () => {
  const late = (events: CalendarEvent[], tasks: CalendarTask[] = []) => lateItems({ events, tasks }, today).map((i) => `${i.title} ${i.day}`);
  it("keeps old tasks, invoices and deliveries, and drops old reminders", () => {
    expect(late([
      event({ title: "Old reminder", start_date: "2026-12-01" }),
      event({ title: "Reminder", start_date: "2026-12-24" }),
      event({ title: "Invoice", start_date: "2026-11-01", event_type: "invoice", is_system: true, linked_entity_type: "invoice" }),
      event({ title: "Christmas", start_date: "2026-12-25", event_type: "holiday" }),
      event({ title: "Leave", start_date: "2026-12-25", event_type: "staff" }),
      event({ title: "Today", start_date: today }),
    ], [task({ due_date: "2026-10-01" }), task({ due_date: "2026-10-01", status: "completed" })]))
      .toEqual(["Task 2026-10-01", "Invoice 2026-11-01", "Reminder 2026-12-24"]);
  });
  it("counts a repeating event once, and not when its latest day is done", () => {
    const e = event({ is_recurring: true, recurrence_rule: "daily" });
    expect(late([e])).toEqual(["Event 2026-12-27"]);
    expect(late([{ ...e, done_dates: ["2026-12-27"] }])).toEqual([]);
  });
  it("keeps restocks out of the late list and counts them apart", () => {
    const e = event({ is_system: true, linked_entity_type: "product", start_date: "2026-12-20", event_type: "operations" });
    expect(late([e])).toEqual([]);
    expect(openRestocks({ events: [e, { ...e, status: "completed" }], tasks: [] })).toBe(1);
  });
});

describe("nextDue", () => {
  const weekly = task({ due_date: "2026-12-07", is_recurring: true, recurrence_rule: "weekly" });
  it("moves one step, or catches up to today when it is late", () => {
    expect(nextDue(weekly)).toBe("2026-12-14");
    expect(nextDue(weekly, "2026-12-29")).toBe("2027-01-04");
    expect(nextDue({ ...weekly, recurrence_rule: "yearly" })).toBe("2027-12-07");
  });
  it("ends with the series", () => {
    expect(nextDue({ ...weekly, recurrence_end_date: "2026-12-10" })).toBeNull();
    expect(nextDue(task({}))).toBeNull();
  });
});
