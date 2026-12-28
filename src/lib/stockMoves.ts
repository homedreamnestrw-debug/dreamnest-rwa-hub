import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";

/** Moves between branches: the pieces leave one branch at once and reach the other when somebody there confirms them. */
export interface TransferLine {
  id: string; product_id: string; variant_id: string | null; quantity: number;
  products: { name: string } | null; product_variants: { variant_name: string } | null;
}
export interface StockTransfer { id: string; from_location_id: string; to_location_id: string; sent_by: string | null; sent_at: string; stock_transfer_lines: TransferLine[] }

export const NOT_READY = "The database update for counts and moves has not been run yet.";
/** Unknown table or function: the database update is still missing. */
export const notReady = (error: { code?: string } | null | undefined) => !!error && ["PGRST202", "PGRST205", "42P01"].includes(error.code ?? "");

/** What is on the way between branches; nothing as long as the database does not know these moves. */
export async function loadTransfers(): Promise<StockTransfer[]> {
  try {
    return await fetchAll<StockTransfer>((a, b) => (supabase.from as any)("stock_transfers")
      .select("id, from_location_id, to_location_id, sent_by, sent_at, stock_transfer_lines(id, product_id, variant_id, quantity, products(name), product_variants(variant_name))")
      .eq("status", "on_the_way").order("sent_at").order("id").range(a, b));
  } catch (e) {
    if (notReady(e as { code?: string })) return [];
    throw e;
  }
}

/** Calls one of the count and move functions, and answers with its result or a sentence for the person. */
export async function callStock<T = null>(name: string, args: Record<string, unknown>): Promise<{ data: T | null; error: string | null }> {
  // The generated types do not know these functions yet.
  const { data, error } = await (supabase.rpc as any)(name, args);
  return { data: data ?? null, error: error ? (notReady(error) ? NOT_READY : error.message) : null };
}

export const lineName = (l: Pick<TransferLine, "products" | "product_variants">) => [l.products?.name ?? "Deleted product", l.product_variants?.variant_name].filter(Boolean).join(", ");
export const sendStock = (from: string, to: string, items: { product_id: string; variant_id: string | null; quantity: number }[], arrived: boolean) =>
  callStock<string>("send_stock", { p_from: from, p_to: to, p_items: items, p_arrived: arrived });
export const receiveMove = (id: string, lines: { line_id: string; quantity: number }[], lost: boolean) =>
  callStock("receive_stock_move", { p_transfer_id: id, p_lines: lines, p_lost: lost });
export const cancelMove = (id: string) => callStock("cancel_stock_move", { p_transfer_id: id });
