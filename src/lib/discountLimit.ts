import { supabase } from "@/integrations/supabase/client";
import type { CartItem } from "@/lib/pos";

export type DiscountRequestStatus = "pending" | "approved" | "refused" | "cancelled" | "used";

interface RequestItem { product_id: string; variant_id: string | null; quantity: number; name: string; price: number }

export interface DiscountRequest {
  id: string;
  requested_name: string;
  location_id: string;
  items: RequestItem[];
  normal_total: number;
  net_total: number;
  reason: string | null;
  status: DiscountRequestStatus;
  decided_name: string | null;
  decided_at: string | null;
  created_at: string;
}

type SaleItem = Pick<CartItem, "product_id" | "variant_id" | "quantity">;

/** Same rule as tg_check_discount_limit in the database: the whole sale, rounded in the seller's favour. */
export const isOverLimit = (normal: number, net: number, maxPercent: number | null) =>
  maxPercent !== null && normal - net > Math.ceil((normal * maxPercent) / 100);

export const percentBelow = (normal: number, net: number) => (normal > 0 ? Math.max(0, Math.round(((normal - net) / normal) * 100)) : 0);

const itemsKey = (items: SaleItem[]) => items.map((i) => `${i.product_id}:${i.variant_id ?? ""}:${i.quantity}`).sort().join("|");

/** A request answers for these exact items at this branch, for at least the amount asked. An answer counts for a day, like in the database. */
export const coversSale = (request: DiscountRequest, location: string, items: SaleItem[], net: number) =>
  request.location_id === location && net >= request.net_total && itemsKey(request.items) === itemsKey(items)
  && (!request.decided_at || request.decided_at > waitingSince());

// The generated database types do not know these yet.
const call = async (name: string, args?: Record<string, unknown>) => {
  const { data, error } = await (supabase.rpc as any)(name, args);
  if (error) throw error;
  return data;
};
const requests = () => (supabase.from as any)("pos_discount_requests").select("*");

/** The signed-in seller's largest discount in percent, or null for no limit. */
export async function loadMyLimit(): Promise<number | null> {
  const value = await call("my_discount_limit");
  return typeof value === "number" ? value : null;
}

/** Every limit, by email and by user id. Fails until the database update has been run. */
export async function loadLimits(): Promise<Map<string, number>> {
  const { data, error } = await (supabase.from as any)("staff_discount_limits").select("email, user_id, max_percent");
  if (error) throw error;
  return new Map((data ?? []).flatMap((l: any) => [l.email, l.user_id].filter(Boolean).map((key) => [key, Number(l.max_percent)] as const)));
}

export const saveLimit = (email: string, max: number | null) => call("staff_set_discount_limit", { p_email: email, p_max: max });

export const askDiscount = (location: string, items: SaleItem[], net: number, reason: string): Promise<string> =>
  call("request_pos_discount", {
    p_location: location, p_net: net, p_reason: reason || null,
    p_items: items.map(({ product_id, variant_id, quantity }) => ({ product_id, variant_id, quantity })),
  });
export const cancelDiscount = (id: string) => call("cancel_pos_discount", { p_id: id });
export const decideDiscount = (id: string, approve: boolean) => call("decide_pos_discount", { p_id: id, p_approve: approve });

export async function loadRequest(id: string): Promise<DiscountRequest | null> {
  const { data, error } = await requests().eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}

/** Requests older than a day are for sales that did not happen. */
export const waitingSince = () => new Date(Date.now() - 24 * 3600_000).toISOString();

export async function loadWaitingRequests(): Promise<DiscountRequest[]> {
  const { data, error } = await requests().eq("status", "pending").gte("created_at", waitingSince()).order("created_at");
  if (error) throw error;
  return data ?? [];
}
