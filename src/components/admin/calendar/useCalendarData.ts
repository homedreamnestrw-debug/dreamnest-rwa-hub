import { useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { fetchAll } from "@/lib/fetchAll";
import { isBill, isDaysOff, isShopEntry, kigaliToday, nextDue, plusDays, daysBetween, type CalendarItem, type CalendarRows } from "./agenda";
import type { CalendarEvent, CalendarTask } from "./types";

export interface StaffMember { user_id: string; full_name: string }

const KEY = ["admin-calendar"];

/** Every open entry, and what was finished in the last year. Shared by the calendar, the Dashboard box, the bell and the menu count. */
export function useCalendarRows() {
  const { user, isStaff } = useAuth();
  return useQuery({
    queryKey: [...KEY, user?.id],
    enabled: !!user && isStaff,
    refetchInterval: 60_000,
    queryFn: async (): Promise<CalendarRows> => {
      const since = plusDays(kigaliToday(), -366);
      const [events, tasks] = await Promise.all([
        fetchAll<CalendarEvent>((a, b) => supabase.from("calendar_events").select("*")
          .or(`status.eq.pending,start_date.gte.${since}`).order("id").range(a, b)),
        fetchAll<CalendarTask>((a, b) => supabase.from("calendar_tasks").select("*")
          .or(`status.in.(todo,in_progress),due_date.gte.${since}`).order("id").range(a, b)),
      ]);
      return { events, tasks };
    },
  });
}

/** Reloads the calendar when someone else changes it. Mounted once, in the admin layout. */
export function useCalendarUpdates() {
  const { user, isStaff } = useAuth();
  const client = useQueryClient();
  useEffect(() => {
    if (!user || !isStaff) return;
    const refresh = () => void client.invalidateQueries({ queryKey: KEY });
    const channel = supabase.channel(`calendar-${user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "calendar_events" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "calendar_tasks" }, refresh)
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [client, isStaff, user]);
}

export function useCalendarStaff() {
  const { user } = useAuth();
  const { data = [] } = useQuery({
    queryKey: ["admin-calendar-staff", user?.id],
    enabled: !!user,
    staleTime: 300_000,
    queryFn: async (): Promise<StaffMember[]> => {
      const roles = await supabase.from("user_roles").select("user_id").in("role", ["admin", "staff", "stock_manager"]);
      if (roles.error) throw roles.error;
      const ids = [...new Set((roles.data ?? []).map((r) => r.user_id))];
      if (!ids.length) return [];
      const { data: profiles, error } = await supabase.from("profiles").select("user_id, full_name").in("user_id", ids);
      if (error) throw error;
      return ids.map((id) => ({ user_id: id, full_name: profiles?.find((p) => p.user_id === id)?.full_name || "Team member" }))
        .sort((a, b) => a.full_name.localeCompare(b.full_name));
    },
  });
  return data;
}

/** Codes for a function or column that only exists after the calendar database update. */
const needsUpdate = (error: unknown) => ["PGRST202", "PGRST204", "42703", "42883"].includes((error as { code?: string } | null)?.code ?? "");
const reason = (error: unknown) =>
  needsUpdate(error) ? "run the calendar database update in Supabase first" : (error as { message?: string } | null)?.message ?? "please try again";

type Table = "calendar_events" | "calendar_tasks";
type Answer = { data: unknown; error: unknown };

/** Supabase answers "fine, 0 rows" when a person may not change something, so no row is a failure too. */
async function must(query: PromiseLike<Answer>) {
  const { data, error } = await query;
  if (error) throw error;
  if (Array.isArray(data) && !data.length) throw new Error("you cannot change this entry");
}

const update = (table: Table, id: string, patch: object) => must(supabase.from(table).update(patch as never).eq("id", id).select("id"));

export type EventDraft = Partial<CalendarEvent>;
export type TaskDraft = Partial<CalendarTask>;

export function useCalendarActions() {
  const { user, isAdmin } = useAuth();
  const client = useQueryClient();

  /** Runs one change, reloads the calendar and says what went wrong. */
  const run = useCallback(async (work: () => Promise<void>) => {
    let failed: unknown = null;
    try { await work(); } catch (e) { failed = e ?? new Error(); }
    await client.invalidateQueries({ queryKey: KEY });
    if (failed) toast.error(`Not saved: ${reason(failed)}`);
    return !failed;
  }, [client]);

  const insert = (table: Table, row: object) =>
    must(supabase.from(table).insert({ ...row, created_by: user?.id ?? null } as never) as PromiseLike<Answer>);

  /** Takes the current turn out of a repeating task: it becomes its own task and the series goes on to the next date. */
  const splitTask = async (t: CalendarTask, patch: TaskDraft, notBefore?: string) => {
    const next = nextDue(t, notBefore);
    if (!next) return update("calendar_tasks", t.id, { ...patch, is_recurring: false, recurrence_rule: null });
    await insert("calendar_tasks", {
      title: t.title, description: t.description, due_date: t.due_date, due_time: t.due_time, priority: t.priority, category: t.category,
      assigned_to: t.assigned_to, status: t.status, ...(t.for_team && { for_team: true }),
      ...(t.reminder_minutes_before !== undefined && { reminder_minutes_before: t.reminder_minutes_before }), ...patch,
    });
    await update("calendar_tasks", t.id, { due_date: next, status: "todo" });
  };

  const setDone = (item: CalendarItem, done: boolean) => run(async () => {
    const { event, task } = item;
    if (task) {
      const patch: TaskDraft = { status: done ? "completed" : "todo", completed_at: done ? new Date().toISOString() : null };
      return done && task.is_recurring ? splitTask(task, patch, kigaliToday()) : update("calendar_tasks", task.id, patch);
    }
    const { error } = await supabase.rpc("calendar_set_done" as never, { p_event_id: event!.id, p_date: item.day, p_done: done } as never);
    if (error) throw error;
  });

  const skip = (e: CalendarEvent, day: string) =>
    update("calendar_events", e.id, { skipped_dates: [...new Set([...(e.skipped_dates ?? []), day])] });

  /** Moves only this day. The other repeats stay where they are. */
  const move = (item: CalendarItem, day: string) => run(async () => {
    const { event: e, task } = item;
    if (task) return task.is_recurring ? splitTask(task, { due_date: day }) : update("calendar_tasks", task.id, { due_date: day });
    const end_date = item.endDay > item.day ? plusDays(day, daysBetween(item.day, item.endDay)) : null;
    if (!e!.is_recurring) return update("calendar_events", e!.id, { start_date: day, end_date });
    await skip(e!, item.day);
    try {
      await insert("calendar_events", {
        title: e!.title, description: e!.description, event_type: e!.event_type, start_date: day, end_date, start_time: e!.start_time,
        end_time: e!.end_time, all_day: e!.all_day, color: e!.color, priority: e!.priority, assigned_to: e!.assigned_to, notes: e!.notes,
        attachments: e!.attachments, linked_entity_type: e!.linked_entity_type, linked_entity_id: e!.linked_entity_id,
        reminder_minutes_before: e!.reminder_minutes_before ?? null, ...(e!.for_team && { for_team: true }),
      });
    } catch (error) {
      await update("calendar_events", e!.id, { skipped_dates: e!.skipped_dates ?? [] });
      throw error;
    }
  });

  /** Deletes the entry, or only this day of a repeating one. */
  const remove = (item: CalendarItem, onlyThisDay: boolean) => run(async () => {
    const { event, task } = item;
    if (onlyThisDay && event) return skip(event, item.day);
    const next = onlyThisDay && task ? nextDue(task) : null;
    if (next) return update("calendar_tasks", task!.id, { due_date: next, status: "todo" });
    await must(supabase.from(event ? "calendar_events" : "calendar_tasks").delete().eq("id", (event ?? task)!.id).select("id"));
  });

  const saveEvent = (draft: EventDraft, id?: string) => run(() => (id ? update("calendar_events", id, draft) : insert("calendar_events", draft)));
  const saveTask = (draft: TaskDraft, id?: string) => run(() => (id ? update("calendar_tasks", id, draft) : insert("calendar_tasks", draft)));

  const mine = (item: CalendarItem) => [item.assignedTo, (item.event ?? item.task)?.created_by].includes(user?.id ?? "-");
  const canEdit = (item: CalendarItem) => !isShopEntry(item) && (isAdmin || (!item.event?.is_system && mine(item)));
  const canDelete = (item: CalendarItem) => canEdit(item) && (isAdmin || (item.event ?? item.task)?.created_by === user?.id);
  /** Same people as calendar_set_done() in the database. */
  const canTick = (item: CalendarItem) => !item.planned && item.kind !== "holiday" && !isDaysOff(item) && !isBill(item)
    && (isAdmin || mine(item) || item.forTeam || ["purchase_order", "product"].includes((isShopEntry(item) && item.event?.linked_entity_type) || ""));
  const canMove = (item: CalendarItem) => canEdit(item) && !item.planned && !item.done;

  return { setDone, move, remove, saveEvent, saveTask, canEdit, canDelete, canTick, canMove };
}

export type CalendarActions = ReturnType<typeof useCalendarActions>;
