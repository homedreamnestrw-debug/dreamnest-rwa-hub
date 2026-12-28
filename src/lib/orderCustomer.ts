import { supabase } from "@/integrations/supabase/client";

export interface CustomerAccount { full_name: string | null; phone: string | null }
export interface OrderPerson { customer_id?: string | null; guest_name: string | null; guest_phone: string | null; account?: CustomerAccount | null }

/** What was typed for this order comes first, then the customer's account. */
export const customerName = (o: OrderPerson) => o.guest_name?.trim() || o.account?.full_name?.trim() || "Name not saved";
export const customerPhone = (o: OrderPerson) => o.guest_phone?.trim() || o.account?.phone?.trim() || null;

/** Adds the account of signed-in customers: orders from before January 2027 have no name of their own. */
export async function withAccounts<T extends OrderPerson>(orders: T[]): Promise<T[]> {
  const ids = [...new Set(orders.flatMap((o) => o.customer_id ?? []))];
  const parts = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
  const people = (await Promise.all(parts.map(async (part) => {
    const { data, error } = await supabase.from("profiles").select("user_id, full_name, phone").in("user_id", part);
    if (error) throw error;
    return data;
  }))).flat();
  const known = new Map(people.map((p) => [p.user_id, p]));
  return orders.map((o) => ({ ...o, account: o.customer_id ? known.get(o.customer_id) ?? null : null }));
}
