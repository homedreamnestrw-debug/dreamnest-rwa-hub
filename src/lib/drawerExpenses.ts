import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Expense, ExpenseInput } from "@/lib/expenses";

/** What staff may record without an admin. save_drawer_expense in the database has the same list and limit. */
export const STAFF_CATEGORIES = ["Transport", "Supplies", "Utilities", "Maintenance", "Other"];
export const STAFF_LIMIT = 50_000;

const table = () => (supabase.from as any)("expenses");
const call = (name: string, args: object) => (supabase.rpc as any)(name, args);

/** False until the drawer expenses database update has been run. */
export function useDrawerReady(enabled = true): boolean {
  const { data } = useQuery({
    queryKey: ["drawer-expenses-ready"], enabled, staleTime: Infinity, retry: false,
    queryFn: async () => !(await table().select("from_drawer").limit(1)).error,
  });
  return !!data;
}

/** The newest expenses this person paid from the drawer. */
export async function loadMyDrawerExpenses(user: string): Promise<Expense[]> {
  const { data, error } = await table().select("*").eq("created_by", user).eq("from_drawer", true).order("created_at", { ascending: false }).limit(10);
  if (error) throw error;
  return data;
}

export async function loadExpense(id: string): Promise<Expense> {
  const { data, error } = await table().select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("This expense no longer exists.");
  return data;
}

export async function saveDrawerExpense(input: ExpenseInput, id: string | null) {
  const { error } = await call("save_drawer_expense", { p_expense: input, p_id: id });
  if (error) throw error;
}

export async function deleteDrawerExpense(id: string) {
  const { error } = await call("delete_drawer_expense", { p_id: id });
  if (error) throw error;
}
