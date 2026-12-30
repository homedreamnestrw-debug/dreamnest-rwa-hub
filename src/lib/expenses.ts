import { addMonths, endOfMonth, format, startOfMonth } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { fetchAll } from "@/lib/fetchAll";
import { methodLabel } from "@/lib/pos";
import { isStockPayment, STOCK_PAYMENT, type Period } from "@/lib/salesReport";

export { isStockPayment, STOCK_PAYMENT };

export const EXPENSE_CATEGORIES = [
  "Rent", "Salaries", "Transport", "Supplies", "Utilities", "Marketing", "Maintenance", "Insurance", "Taxes", "Other",
];
export const EXPENSE_METHODS = ["cash", "mtn_momo", "airtel_money", "bank", "card"] as const;

/** These columns arrive with later database updates, so the app never assumes they are present on a row. */
export type Expense = Omit<Tables<"expenses">,
  "payment_method" | "paid_to" | "bill_id" | "bill_due" | "closing_id" | "from_drawer"> & {
  payment_method?: string | null;
  paid_to?: string | null;
  bill_id?: string | null;
  bill_due?: string | null;
  closing_id?: string | null;
  from_drawer?: boolean;
  shipment_id?: string | null;
};

export type ExpenseInput = Pick<Expense,
  "category" | "amount" | "description" | "expense_date" | "receipt_url" | "receipt_drive_file_id" | "location_id" | "payment_method" | "paid_to" | "from_drawer">;

const table = () => (supabase.from as any)("expenses");
const budgetTable = () => (supabase.from as any)("expense_budgets");
const day = (d: Date) => format(d, "yyyy-MM-dd");

// ---------------------------------------------------------------- rules

export type ListFilter = "all" | "no-receipt" | "cash" | "stock";

export function matches(e: Expense, filter: ListFilter, category: string, search: string): boolean {
  if (filter === "no-receipt" && e.receipt_url) return false;
  if (filter === "cash" && e.payment_method !== "cash") return false;
  if (filter === "stock" && !isStockPayment(e)) return false;
  if (category !== "all" && e.category !== category) return false;
  const words = search.trim().toLowerCase();
  if (!words) return true;
  const digits = words.replace(/[,.\s]/g, "");
  return [e.description, e.category, e.paid_to].some((t) => t?.toLowerCase().includes(words))
    || (/^\d+$/.test(digits) && String(e.amount).includes(digits));
}

export const total = (rows: Pick<Expense, "amount">[]) => rows.reduce((sum, e) => sum + Number(e.amount), 0);

/** Running costs per category, largest first. Stock payments are left out: goods become a cost when they are sold. */
export function byCategory(rows: Expense[]): { category: string; amount: number }[] {
  const sums = new Map<string, number>();
  rows.filter((e) => !isStockPayment(e)).forEach((e) => sums.set(e.category, (sums.get(e.category) ?? 0) + Number(e.amount)));
  return [...sums].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);
}

/** Budgets are per month, so they only fit a period that starts on the 1st and stays in that month. */
export const isOneMonth = ({ from, to }: Period) =>
  from.getDate() === 1 && from < addMonths(startOfMonth(from), 1) && to <= endOfMonth(from);

export type Budgets = Record<string, number>;

export interface BudgetRow { category: string; spent: number; budget: number | null }

/** Every category with money spent or a budget. */
export function budgetRows(spent: { category: string; amount: number }[], budgets: Budgets): BudgetRow[] {
  const rows = spent.map((s) => ({ category: s.category, spent: s.amount, budget: budgets[s.category] ?? null }));
  const unused = Object.entries(budgets).filter(([category]) => !spent.some((s) => s.category === category));
  return [...rows, ...unused.map(([category, budget]) => ({ category, spent: 0, budget }))];
}

// ---------------------------------------------------------------- database

export async function loadExpenses({ from, to }: Period): Promise<Expense[]> {
  return fetchAll<Expense>((a, b) => table().select("*").gte("expense_date", day(from)).lte("expense_date", day(to))
    .order("expense_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b));
}

/** Names already used, for quick typing. */
export async function loadPayees(): Promise<string[]> {
  const [past, suppliers] = await Promise.all([
    table().select("paid_to").not("paid_to", "is", null).order("created_at", { ascending: false }).limit(300),
    supabase.from("suppliers").select("name").order("name"),
  ]);
  const names = [...(past.data ?? []).map((r: { paid_to: string }) => r.paid_to), ...(suppliers.data ?? []).map((s) => s.name)];
  return [...new Set<string>(names)];
}

export async function loadNames(ids: string[]): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const { data } = await supabase.from("profiles").select("user_id, full_name").in("user_id", ids);
  return Object.fromEntries((data ?? []).filter((p) => p.full_name).map((p) => [p.user_id, p.full_name as string]));
}

/** Null until the expenses database update has been run: "paid with", "paid to" and shared budgets stay hidden then. */
export async function loadBudgets(): Promise<Budgets | null> {
  const { data, error } = await budgetTable().select("category, amount");
  if (error) {
    if (["42P01", "PGRST205"].includes(error.code)) return null;
    throw error;
  }
  return Object.fromEntries(data.map((b: { category: string; amount: number }) => [b.category, Number(b.amount)]));
}

/** Saves the whole list: a category that is left out has no budget any more. */
export async function saveBudgets(next: Budgets, before: Budgets) {
  const rows = Object.entries(next).map(([category, amount]) => ({ category, amount, updated_at: new Date().toISOString() }));
  if (rows.length) {
    const { error } = await budgetTable().upsert(rows);
    if (error) throw error;
  }
  const removed = Object.keys(before).filter((c) => !(c in next));
  if (removed.length) {
    const { error } = await budgetTable().delete().in("category", removed);
    if (error) throw error;
  }
}

const OLD_BUDGETS = "expense-budgets-v1";

/** Budgets used to be kept on one device. They are offered once as a start for the shared ones. */
export function oldDeviceBudgets(): Budgets {
  try {
    const saved = JSON.parse(localStorage.getItem(OLD_BUDGETS) ?? "{}");
    return Object.fromEntries(Object.entries(saved).map(([c, n]) => [c, Math.round(Number(n))] as const).filter(([, n]) => n > 0));
  } catch {
    return {};
  }
}

/** @param full false until the database update has been run; the new fields are not sent then */
export async function saveExpense(input: ExpenseInput, id: string | null, full: boolean) {
  const { payment_method, paid_to, from_drawer, ...basic } = input;
  // Undefined is not sent: that column comes with a later update.
  const row = full ? { ...basic, payment_method, paid_to, from_drawer } : basic;
  const { data, error } = await (id ? table().update(row).eq("id", id) : table().insert(row)).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("This expense no longer exists, or you may not change it.");
}

export async function deleteExpenses(ids: string[]) {
  const { data, error } = await table().delete().in("id", ids).select("id");
  if (error) throw error;
  if ((data?.length ?? 0) < ids.length) throw new Error(`${ids.length - (data?.length ?? 0)} of ${ids.length} could not be deleted. Reload the page to see what is left.`);
}

// ---------------------------------------------------------------- export

export const EXPORT_COLUMNS = ["Date", "What", "Category", "Branch", "Paid with", "Paid to", "Added by", "Receipt", "Amount (RWF)"] as const;

export function exportRow(e: Expense, branchName: (id: string) => string, names: Record<string, string>): (string | number)[] {
  return [
    e.expense_date, e.description ?? "", e.category, e.location_id ? branchName(e.location_id) : "All branches",
    methodLabel(e.payment_method), e.paid_to ?? "", (e.created_by && names[e.created_by]) || "", e.receipt_url ?? "", Number(e.amount),
  ];
}
