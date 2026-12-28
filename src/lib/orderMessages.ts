/** What a customer reads at each step of an online order, on WhatsApp and by email. */
import { supabase } from "@/integrations/supabase/client";
import { stillOwed } from "@/lib/dayBoard";
import { escapeHtml } from "@/lib/escapeHtml";
import { customerPhone } from "@/lib/orderCustomer";
import { isPickup, stageOf, type ActiveOrder, type ShopOrder } from "@/lib/orders";
import { whatsAppNumber } from "@/lib/purchasing";
import { SEO_SITE_URL } from "@/lib/seo";
import { formatRwf } from "@/lib/whatsapp";

export type MessageStage = "received" | "confirmed" | "ready" | "sent" | "delivered" | "returned" | "cancelled";

/** The step an order is at, for a message written later. */
export function messageStage(o: ActiveOrder): MessageStage {
  const stage = stageOf(o);
  if (stage === "cancelled" || stage === "check") return stage === "check" ? "received" : stage;
  if (o.status === "delivered") return "delivered";
  return o.status === "shipped" ? (isPickup(o) ? "ready" : "sent") : "confirmed";
}

export const STAGE_TITLE: Record<MessageStage, string> = {
  received: "received", confirmed: "confirmed", ready: "ready to pick up", sent: "on its way", delivered: "delivered", returned: "taken back", cancelled: "cancelled",
};
export const stageTitle = (stage: MessageStage, pickup: boolean) => (stage === "delivered" && pickup ? "picked up" : STAGE_TITLE[stage]);

/** `reason`: why it was refused, or what came back and what was given for it. */
export function orderMessage(o: ShopOrder, stage: MessageStage, shop: { address: string }, reason?: string): string {
  const pickup = isPickup(o);
  const name = o.guest_name?.trim() || o.account?.full_name?.trim();
  const owed = stillOwed(o);
  const order = `your DreamNest order #${o.order_number}`;
  const items = [
    ...o.order_items.filter((i) => i.quantity > 0).map((i) => `${i.quantity} × ${i.products?.name ?? "Product"}${i.product_variants?.variant_name ? `, ${i.product_variants.variant_name}` : ""}`),
    `Total: ${formatRwf(Number(o.total))}`,
  ].join("\n");
  const pay = owed > 0 && `You pay ${formatRwf(owed)} when ${pickup ? "you pick it up" : "it arrives"}.`;
  const parts: Record<MessageStage, (string | false | null | undefined)[]> = {
    received: [`we received ${order} and are checking it.`, items],
    confirmed: [`${order} is confirmed and we are preparing it.`, items, pay || "Your payment is received."],
    ready: [`${order} is ready to pick up.`, items, [`Our shop: ${shop.address}`, pay].filter(Boolean).join("\n")],
    sent: [`${order} is on its way.`, items, [
      o.delivery_expected && `Expected: ${o.delivery_expected}`, o.delivery_by && `Brought by: ${o.delivery_by}`, pay,
    ].filter(Boolean).join("\n")],
    delivered: [pickup ? `you picked up ${order}.` : `${order} is delivered.`, owed > 0 && `Still to pay: ${formatRwf(owed)}`, "We hope you love it. Is something not right? Just answer this message."],
    returned: [`we took this back from ${order}.`, reason, "If you have a question, just answer this message."],
    cancelled: [`${order} is cancelled.`, reason && `Reason: ${reason}`, "You are welcome to order again. If you have a question, just answer this message."],
  };
  const [first, ...rest] = parts[stage];
  const start = name ? `Hello ${name}, ${first}` : `Hello, ${first}`;
  return [start, ...rest, stage !== "cancelled" && "Thank you for choosing DreamNest."].filter(Boolean).join("\n\n");
}

/** Where we can write to the customer. Whether an account has a proven address is only known when the email is sent. */
export const canEmail = (o: Pick<ActiveOrder, "guest_email" | "customer_id">) => !!(o.guest_email || o.customer_id);
export const canTell = (o: ActiveOrder) => canEmail(o) || !!whatsAppNumber(customerPhone(o));

export type EmailResult = { result: "sent"; to: string | null } | { result: "no-address" | "failed" };

export function emailHtml(text: string, hasAccount: boolean): string {
  const lines = text.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("");
  const steps = hasAccount ? `<p><a href="${SEO_SITE_URL}/account" style="color:#5c4033">See your order in your account</a></p>` : "";
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px;line-height:1.5">${lines}${steps}`
    + '<p style="color:#777;font-size:12px;margin-top:32px">DreamNest, bedding and home decor</p></div>';
}

export async function emailOrder(o: ShopOrder, stage: MessageStage, text: string): Promise<EmailResult> {
  const title = stageTitle(stage, isPickup(o));
  // The function looks the address up from the order. `to` is for the version of it from before January 2027.
  const { data, error } = await supabase.functions.invoke("notify-customer", {
    body: { orderId: o.id, to: o.guest_email || undefined, subject: stage === "returned" ? `Your return, DreamNest order #${o.order_number}` : `Your DreamNest order #${o.order_number} is ${title}`, html: emailHtml(text, !!o.customer_id) },
  });
  if (error) {
    console.error("The customer was not emailed", error);
    return { result: "failed" };
  }
  if (data?.noAddress) return { result: "no-address" };
  const to: string | null = data?.to ?? o.guest_email ?? null;
  await logMessage(o.id, "email", stage, isPickup(o)).catch((e) => console.error("The email is not in the history", e));
  return { result: "sent", to };
}

export async function logMessage(order: string, kind: "whatsapp" | "email", stage: MessageStage, pickup: boolean) {
  const title = stageTitle(stage, pickup);
  const { error } = await (supabase.rpc as any)("log_order_message", { p_order: order, p_kind: kind, p_note: title[0].toUpperCase() + title.slice(1) });
  // Until the database update for order messages has been run there is nowhere to keep it.
  if (error && error.code !== "PGRST202") throw error;
}
