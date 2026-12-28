import { format, parseISO } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import type { ExpenseInput } from "@/lib/expenses";
import { isMissingTable } from "@/lib/salesReportData";

export const REPEATS = { weekly: "Every week", monthly: "Every month", quarterly: "Every 3 months", yearly: "Every year" } as const;
export type Repeats = keyof typeof REPEATS;

export interface Bill {
  id: string;
  name: string;
  category: string;
  /** Null when it is different every time. */
  amount: number | null;
  paid_to: string | null;
  payment_method: string | null;
  location_id: string | null;
  repeats: Repeats;
  /** Due days are counted from here. */
  first_due: string;
  next_due: string;
  remind_days: number;
}
export type BillInput = Omit<Bill, "id">;

const table = () => (supabase.from as any)("expense_bills");
const call = (name: string, args: object) => (supabase.rpc as any)(name, args);

/** Bills due within this many days are on the Dashboard and count in the menu. */
export const DUE_SOON_DAYS = 3;

/** What an expense for this due day is called: "Shop rent, January 2027". */
export function paymentName(b: Pick<Bill, "name" | "repeats">, due: string) {
  const pattern = { weekly: "d MMMM yyyy", monthly: "MMMM yyyy", quarterly: "MMMM yyyy", yearly: "yyyy" }[b.repeats];
  return `${b.name}, ${format(parseISO(due), pattern)}`;
}

/** A new due day starts the counting again; otherwise the old start is kept, so the 31st comes back after a short month. */
export const firstDue = (before: Pick<Bill, "first_due" | "next_due" | "repeats"> | null, due: string, repeats: Repeats) =>
  before && before.next_due === due && before.repeats === repeats ? before.first_due : due;

/** Soonest first. Null until the regular bills database update has been run. */
export async function loadBills(): Promise<Bill[] | null> {
  const { data, error } = await table().select("*").order("next_due").order("name").order("id");
  if (isMissingTable(error)) return null;
  if (error) throw error;
  return data;
}

export async function saveBill(input: BillInput, id: string | null) {
  const { data, error } = await (id ? table().update(input).eq("id", id) : table().insert(input)).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("This bill no longer exists, or you may not change it.");
}

export async function deleteBill(id: string) {
  const { data, error } = await table().delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("This bill was already deleted.");
}

/** Records the payment and moves the bill to its next due day in one step. */
export async function payBill(b: Bill, expense: ExpenseInput) {
  const { error } = await call("pay_expense_bill", { p_bill: b.id, p_due: b.next_due, p_expense: expense });
  if (error) throw error;
}

export async function skipBill(b: Bill) {
  const { error } = await call("skip_expense_bill", { p_bill: b.id, p_due: b.next_due });
  if (error) throw error;
}
