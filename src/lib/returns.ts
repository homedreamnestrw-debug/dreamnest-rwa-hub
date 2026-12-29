/** Goods of an order that come back. return_order_items in the database has the same rules and does the writing. */
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { stillOwed } from "@/lib/dayBoard";
import type { ActiveOrder } from "@/lib/orders";
import { methodLabel } from "@/lib/pos";
import { isCancelled } from "@/lib/salesReport";
import { isMissingTable } from "@/lib/salesReportData";
import { formatRwf } from "@/lib/whatsapp";

export type ReturnOrder = ActiveOrder & Pick<Tables<"orders">, "delivery_fee">;
export interface ReturnItem { id: string; name: string; quantity: number; total: number; to_give?: number }
/** How many of each item come back, by item id. */
export type Back = Record<string, number>;

/** The goods left the shop, and were not all returned or cancelled. */
export const canReturn = (o: ActiveOrder) =>
  !isCancelled(o) && (o.channel !== "online" || (!!o.payment_approved && ["shipped", "delivered"].includes(o.status)));

/** What the customer paid for these goods: `value` without delivery, `max` with the delivery fee once everything is back. */
export function returnValue(o: ReturnOrder, card: number, items: ReturnItem[], back: Back): { value: number; max: number } {
  const all = items.every((i) => (back[i.id] ?? 0) === i.quantity);
  const worth = Number(o.total) + card - Number(o.delivery_fee);
  if (all) return { value: worth, max: worth + Number(o.delivery_fee) };
  // A discount on the whole sale is shared over its goods.
  const list = items.reduce((sum, i) => sum + Number(i.total), 0);
  const part = items.reduce((sum, i) => sum + (i.quantity ? (Number(i.total) * (back[i.id] ?? 0)) / i.quantity : 0), 0);
  // Just under a half goes down, so this is never above what the database allows.
  const value = list > 0 ? Math.floor((worth * part) / list + 0.499999) : 0;
  return { value, max: value };
}

/** First off what the customer still owes, then money they paid, then their eGift Card. */
export function splitReturn(o: ReturnOrder, amount: number) {
  const owed = stillOwed(o);
  const debt = Math.min(amount, owed);
  const money = Math.min(amount - debt, Number(o.total) - owed);
  return { debt, money, card: amount - debt - money };
}

export function returnText(items: ReturnItem[], back: Back, split: ReturnType<typeof splitReturn>, method: string): string {
  const lines = items.filter((i) => back[i.id]).map((i) => `${back[i.id]} × ${i.name}`);
  return [
    lines.join("\n"),
    [
      split.money > 0 && `Given back: ${formatRwf(split.money)} (${methodLabel(method)})`,
      split.debt > 0 && `Taken off what you still had to pay: ${formatRwf(split.debt)}`,
      split.card > 0 && `Back on your eGift Card: ${formatRwf(split.card)}`,
    ].filter(Boolean).join("\n"),
  ].filter(Boolean).join("\n\n");
}

/** What the order paid with an eGift Card, or null until the database update for returns has been run. */
export async function loadReturnInfo(order: string): Promise<{ card: number } | null> {
  const [ready, cards] = await Promise.all([
    (supabase.from as any)("order_returns").select("id").limit(1),
    supabase.from("voucher_redemptions").select("*").eq("order_id", order),
  ]);
  if (ready.error) {
    if (isMissingTable(ready.error)) return null;
    throw ready.error;
  }
  if (cards.error) throw cards.error;
  return { card: (cards.data as { amount_used: number; returned_at?: string | null }[]).filter((c) => !c.returned_at).reduce((sum, c) => sum + Number(c.amount_used), 0) };
}

export async function saveReturn(r: {
  id: string; order: string; lines: { item_id: string; quantity: number; damaged: boolean }[]; amount: number; money: number; method: string; reason: string; reference: string;
}): Promise<{ not_in_stock: number }> {
  const { data, error } = await (supabase.rpc as any)("return_order_items", {
    p_id: r.id, p_order: r.order, p_lines: r.lines, p_amount: r.amount, p_money: r.money,
    p_method: r.money > 0 ? r.method : null, p_reason: r.reason, p_reference: r.reference || null,
  });
  if (error) throw error;
  return data;
}
