import { format, parseISO } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { daysBetween } from "@/components/admin/calendar/agenda";

export interface DaysOff {
  id: string;
  user_id: string;
  person: string;
  start_date: string;
  end_date: string;
  note: string | null;
  status: "pending" | "approved" | "refused" | "cancelled";
  created_at: string;
}
type Dates = Pick<DaysOff, "start_date" | "end_date">;

export const DAYS_OFF_STATUS: Record<DaysOff["status"], string> = {
  pending: "Waiting for an admin", approved: "Approved", refused: "Not approved", cancelled: "Cancelled",
};

/** "Mon 4 Jan" or "Mon 4 Jan to Fri 8 Jan". */
export function datesText({ start_date, end_date }: Dates): string {
  const day = (d: string) => format(parseISO(d), "EEE d MMM");
  return start_date === end_date ? day(start_date) : `${day(start_date)} to ${day(end_date)}`;
}

/** Calendar days, the first and the last included. */
export const dayCount = ({ start_date, end_date }: Dates) => daysBetween(start_date, end_date) + 1;

/** Approved days that fall in one year, also when they started or end in another. */
export function daysInYear(rows: DaysOff[], year: string): number {
  return rows.filter((d) => d.status === "approved").reduce((sum, d) => {
    const start_date = d.start_date > `${year}-01-01` ? d.start_date : `${year}-01-01`;
    const end_date = d.end_date < `${year}-12-31` ? d.end_date : `${year}-12-31`;
    return sum + Math.max(0, dayCount({ start_date, end_date }));
  }, 0);
}

/** Colleagues with approved days in the same period. */
export const alsoOff = (request: DaysOff, all: DaysOff[]) => [...new Set(all.filter((d) =>
  d.status === "approved" && d.user_id !== request.user_id && d.start_date <= request.end_date && d.end_date >= request.start_date,
).map((d) => d.person))];

// The generated database types do not know these yet.
const call = async <T,>(name: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (supabase.rpc as any)(name, args);
  if (error) throw error;
  return data as T;
};

/** An admin gets everyone's, others only their own. Fails until the database update has been run. */
export async function loadDaysOff(user?: string): Promise<DaysOff[]> {
  const since = `${new Date().getFullYear() - 1}-01-01`;
  let query = (supabase.from as any)("staff_days_off").select("*").gte("end_date", since).order("start_date");
  if (user) query = query.eq("user_id", user);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

export const askDaysOff = (from: string, to: string, note: string, user?: string) =>
  call<string>("ask_days_off", { p_from: from, p_to: to, p_note: note || null, p_user: user ?? null });
export const decideDaysOff = (id: string, approve: boolean) => call<null>("decide_days_off", { p_id: id, p_approve: approve });
export const cancelDaysOff = (id: string) => call<null>("cancel_days_off", { p_id: id });

export interface StaffResult { user_id: string; sale_count: number; sales_total: number; discounts: number; closings: number; cash_difference: number }
/** @param month any day of the month, "yyyy-MM-dd" */
export const loadResults = (month: string) => call<StaffResult[]>("staff_results", { p_month: month });
