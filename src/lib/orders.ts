/** Orders in the admin: which step each one is at, what can be done next, and the actions themselves. */
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { sendCancellationEmail } from "@/lib/cancellationEmail";
import { stillOwed } from "@/lib/dayBoard";
import { escapeHtml } from "@/lib/escapeHtml";
import { fetchAll } from "@/lib/fetchAll";
import { customerName, withAccounts, type CustomerAccount } from "@/lib/orderCustomer";
import { methodLabel } from "@/lib/pos";
import { autoCreateReceiptForOrder } from "@/lib/receiptUtils";
import { isCancelled } from "@/lib/salesReport";
import { isMissingTable } from "@/lib/salesReportData";
import type { DateBounds } from "@/lib/timelineFilter";

/** What the rules and actions need. */
export type ActiveOrder = Pick<Tables<"orders">, "id" | "order_number" | "delivery_method" | "total" | "guest_name" | "guest_phone"> & {
  channel: string; status: string; payment_status: string | null; payment_method: string | null; payment_approved: boolean | null;
  guest_email?: string | null; customer_id?: string | null; account?: CustomerAccount | null; credit_payments: { amount: number }[];
};

export type ShopOrder = Tables<"orders"> & {
  account?: CustomerAccount | null;
  credit_payments: { amount: number }[];
  order_items: { quantity: number; products: { name: string } | null; product_variants: { variant_name: string | null } | null }[];
};

// ---------------------------------------------------------------- rules

export type Stage = "check" | "send" | "way" | "done" | "cancelled" | "shop";

export const isPickup = (o: Pick<ActiveOrder, "delivery_method">) => o.delivery_method === "pickup";
export const isCashOnDelivery = (o: Pick<ActiveOrder, "channel" | "payment_method">) => o.channel === "online" && o.payment_method === "cash";
/** Confirmed, and the customer pays when it is handed over. */
export const paysAtTheDoor = (o: ActiveOrder) => isCashOnDelivery(o) && !!o.payment_approved && stillOwed(o) > 0;

export function stageOf(o: ActiveOrder): Stage {
  if (isCancelled(o)) return "cancelled";
  if (o.channel !== "online") return "shop";
  // Also when it was already sent: its goods are still in the stock count.
  if (!o.payment_approved) return "check";
  if (o.status === "pending" || o.status === "processing") return "send";
  return o.status === "shipped" || paysAtTheDoor(o) ? "way" : "done";
}

export function paymentText(o: ActiveOrder): { look: "green" | "amber" | "blue" | "grey"; text: string } {
  if (o.payment_status === "refunded") return { look: "grey", text: "Refunded" };
  if (o.status === "cancelled") return { look: "grey", text: "Cancelled" };
  if (o.channel === "online" && !o.payment_approved && o.payment_status !== "paid") {
    return isCashOnDelivery(o) ? { look: "blue", text: "Cash on delivery" } : { look: "amber", text: `${methodLabel(o.payment_method) || "Payment"}, not checked` };
  }
  if (stillOwed(o) > 0) {
    if (isCashOnDelivery(o)) return o.status === "delivered" ? { look: "amber", text: "Delivered, not paid" } : { look: "blue", text: "Cash on delivery" };
    return { look: "amber", text: o.payment_status === "partial" ? "Partly paid" : "On credit" };
  }
  return { look: "green", text: "Paid" };
}

export const itemsText = (o: Pick<ShopOrder, "order_items">) => {
  const names = o.order_items.map((i) => `${i.quantity} × ${i.products?.name ?? "deleted product"}${i.product_variants?.variant_name ? `, ${i.product_variants.variant_name}` : ""}`);
  return names.slice(0, 2).join(" · ") + (names.length > 2 ? ` and ${names.length - 2} more` : "");
};

export const placeText = (o: Pick<ShopOrder, "delivery_method" | "shipping_address" | "shipping_city" | "channel">) =>
  o.channel !== "online" ? "" : isPickup(o) ? "Pickup" : `Deliver to ${[o.shipping_address, o.shipping_city].filter(Boolean).join(", ") || "no address"}`;

export function fitsSearch(o: ShopOrder, search: string): boolean {
  const words = search.trim().toLowerCase();
  const digits = words.replace(/\D/g, "").replace(/^(250|0)/, "");
  return String(o.order_number) === words.replace(/^#/, "")
    || [o.guest_name, o.account?.full_name, o.guest_email, ...o.order_items.map((i) => i.products?.name)].some((t) => t?.toLowerCase().includes(words))
    || (digits.length > 3 && [o.guest_phone, o.account?.phone].some((p) => p?.replace(/\D/g, "").includes(digits)));
}

// ---------------------------------------------------------------- data

const FIELDS = "*, credit_payments(amount), order_items(quantity, products(name), product_variants(variant_name))";

/** Every online order somebody still has to do something for, whatever day it came in. Oldest first. */
export async function loadOpenOrders(): Promise<ShopOrder[]> {
  const rows = await fetchAll<ShopOrder>((a, b) => supabase.from("orders").select(FIELDS).eq("channel", "online").neq("status", "cancelled")
    .or("payment_approved.eq.false,status.in.(pending,processing,shipped),payment_status.in.(unpaid,partial)")
    .order("created_at").order("id").range(a, b));
  return withAccounts(rows.filter((o) => ["check", "send", "way"].includes(stageOf(o))));
}

/** Newest first. */
export async function loadOrders({ from, to }: DateBounds): Promise<ShopOrder[]> {
  return withAccounts(await fetchAll<ShopOrder>((a, b) => {
    let q = supabase.from("orders").select(FIELDS);
    if (from) q = q.gte("created_at", from.toISOString());
    if (to) q = q.lte("created_at", to.toISOString());
    return q.order("created_at", { ascending: false }).order("id").range(a, b);
  }));
}

export interface OrderEvent { id: string; kind: string; note: string | null; created_by: string | null; created_at: string }

/** Null until the database update for orders has been run. */
export async function loadOrderEvents(order: string): Promise<OrderEvent[] | null> {
  const { data, error } = await (supabase.from as any)("order_events").select("id, kind, note, created_by, created_at").eq("order_id", order).order("created_at");
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return data;
}

export async function ordersReady(): Promise<boolean> {
  const { error } = await (supabase.from as any)("order_events").select("id").limit(1);
  if (error && !isMissingTable(error)) throw error;
  return !error;
}

// ---------------------------------------------------------------- actions

/** Only when nobody else changed the order since it was loaded. */
export async function moveOrder(o: Pick<ActiveOrder, "id" | "order_number">, from: string, to: string) {
  const { data, error } = await supabase.from("orders").update({ status: to as "pending" }).eq("id", o.id).eq("status", from as "pending").select("id");
  if (error) throw error;
  if (!data.length) throw new Error(`Order #${o.order_number} was already changed by someone else.`);
}

async function emailCustomer(o: ActiveOrder, subject: string, body: string) {
  if (!o.guest_email) return;
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px"><p>Dear ${escapeHtml(customerName(o))},</p>${body}
    <p style="color:#999;font-size:12px;margin-top:32px">DreamNest – Premium Bedding & Home Decor</p></div>`;
  try {
    await supabase.functions.invoke("notify-customer", { body: { to: o.guest_email, subject, html } });
  } catch (e) {
    console.error("The customer was not emailed", e);
  }
}

/** Takes the goods out of the stock. Cash on delivery stays open until it is handed over. */
export async function confirmOrder(o: ActiveOrder) {
  const { error } = await supabase.rpc("approve_order_payment", { order_id: o.id });
  if (error) throw error;
  if (isCashOnDelivery(o)) {
    void emailCustomer(o, `Order #${o.order_number} is confirmed`,
      `<p>Your order <strong>#${o.order_number}</strong> is confirmed and we are preparing it. You pay when you receive it.</p><p>Thank you for shopping with DreamNest!</p>`);
    return;
  }
  await autoCreateReceiptForOrder(o.id).catch((e) => console.error("Receipt not made", e));
  void emailCustomer(o, `Payment confirmed, order #${o.order_number}`,
    `<p>We received your payment for <strong>order #${o.order_number}</strong> and are preparing your order.</p><p>Thank you for shopping with DreamNest!</p>`);
}

/** False when the shop's own email about it was not sent. */
export async function refuseOrder(o: ActiveOrder, reason: string): Promise<boolean> {
  const { error } = await supabase.rpc("reject_order_payment", { order_id: o.id, rejection_note: reason || undefined });
  if (error) throw error;
  void emailCustomer(o, `About your order #${o.order_number}`,
    `<p>We could not confirm your order <strong>#${o.order_number}</strong>, so it is cancelled.</p>${reason ? `<p><strong>Reason:</strong> ${escapeHtml(reason)}</p>` : ""}
     <p>You are welcome to order again, or contact us if you need help.</p>`);
  return sendCancellationEmail({ orderId: o.id }).catch(() => false);
}

export async function receiveAtTheDoor(o: ActiveOrder, method: string, batch: string, reference: string) {
  const { error } = await (supabase.rpc as any)("receive_delivery_payment", { p_order: o.id, p_method: method, p_batch: batch, p_reference: reference || null });
  if (error) throw error;
  await autoCreateReceiptForOrder(o.id).catch((e) => console.error("Receipt not made", e));
}
