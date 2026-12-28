/** How much a customer may owe, and the requests of sellers who want to go above it. */
import { supabase } from "@/integrations/supabase/client";
import { waitingSince, type DiscountRequestStatus } from "@/lib/discountLimit";
import { fetchAll } from "@/lib/fetchAll";
import { isMissingTable } from "@/lib/salesReportData";

/** The key of the limit for every customer without an own one. */
export const EVERYONE = "*";
export type Limits = Map<string, number>;

/** How a customer stands right now, at all branches together. */
export interface CreditStanding {
  key: string;
  owed: number;
  /** The part that was sold at this branch, so it can be paid here. */
  owed_here: number;
  days_late: number;
  max_owed: number | null;
  /** False for admins: they decide themselves. */
  asks: boolean;
}

export interface CreditRequest {
  id: string;
  requested_name: string;
  location_id: string;
  customer_key: string;
  customer_name: string;
  amount: number;
  owed_before: number;
  days_late: number;
  max_owed: number | null;
  due: string;
  reason: string | null;
  status: DiscountRequestStatus;
  decided_name: string | null;
  decided_at: string | null;
  created_at: string;
}

export const limitFor = (limits: Limits, key: string) => limits.get(key) ?? limits.get(EVERYONE) ?? null;

/** Same rule as tg_check_credit_limit in the database. `amount` is what stays open on the new sale. */
export const needsAdmin = (c: Pick<CreditStanding, "owed" | "days_late" | "max_owed">, amount: number) =>
  amount > 0 && (c.days_late > 0 || (c.max_owed !== null && c.owed + amount > c.max_owed));

/** Why, in a few words: "35,000 over the limit, and 18 days late". */
export function whyAsk(c: Pick<CreditStanding, "owed" | "days_late" | "max_owed">, amount: number): string {
  const over = c.max_owed === null ? 0 : c.owed + amount - c.max_owed;
  const parts = [over > 0 && `${over.toLocaleString("en-US")} over the limit`, c.days_late > 0 && `${c.days_late} ${c.days_late === 1 ? "day" : "days"} late`];
  const text = parts.filter(Boolean).join(", and ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A request answers for this customer at this branch, up to the amount and the day that were asked for. An answer counts for a day, like in the database. */
export const coversCredit = (r: CreditRequest, key: string, location: string, amount: number, due: string) =>
  r.customer_key === key && r.location_id === location && amount <= r.amount && r.due === due
  && (!r.decided_at || r.decided_at > waitingSince());

// The generated database types do not know these yet.
const call = async (name: string, args: Record<string, unknown>) => {
  const { data, error } = await (supabase.rpc as any)(name, args);
  if (error) throw error;
  return data;
};
const requests = () => (supabase.from as any)("pos_credit_requests").select("*");

/** Null until the database update for limits has been run. */
export async function loadLimits(): Promise<Limits | null> {
  try {
    const rows = await fetchAll<{ customer_key: string; max_owed: number }>((a, b) => (supabase.from as any)("credit_limits")
      .select("customer_key, max_owed").order("customer_key").range(a, b));
    return new Map(rows.map((r) => [r.customer_key, Number(r.max_owed)]));
  } catch (e) {
    if (isMissingTable(e)) return null;
    throw e;
  }
}
export const saveLimit = (key: string, name: string | null, max: number | null) => call("set_credit_limit", { p_key: key, p_name: name, p_max: max });

export const checkCredit = (customer: string | null, phone: string | null, location: string): Promise<CreditStanding> =>
  call("check_customer_credit", { p_customer: customer, p_phone: phone, p_location: location });

export const askCredit = (p: { location: string; customer: string | null; phone: string | null; name: string; amount: number; due: string; reason: string }): Promise<string> =>
  call("request_pos_credit", {
    p_location: p.location, p_customer: p.customer, p_phone: p.phone, p_name: p.name, p_amount: p.amount, p_due: p.due, p_reason: p.reason || null,
  });
export const cancelCredit = (id: string) => call("cancel_pos_credit", { p_id: id });
export const decideCredit = (id: string, approve: boolean) => call("decide_pos_credit", { p_id: id, p_approve: approve });

export async function loadCreditRequest(id: string): Promise<CreditRequest | null> {
  const { data, error } = await requests().eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function loadWaitingCredit(): Promise<CreditRequest[]> {
  const { data, error } = await requests().eq("status", "pending").gte("created_at", waitingSince()).order("created_at");
  if (error) throw error;
  return data ?? [];
}
