import type { Tables } from "@/integrations/supabase/types";

/** What the customer needs to know now, in one line. */
export function orderNews(o: Pick<Tables<"orders">, "channel" | "status" | "payment_status" | "payment_method" | "payment_approved" | "delivery_method">): string {
  if (o.payment_status === "refunded") return "Your money was given back.";
  if (o.status === "cancelled") return "This order is cancelled.";
  const unpaid = o.payment_status === "unpaid" || o.payment_status === "partial";
  if (o.channel !== "online") return unpaid ? "Bought in our shop, not fully paid yet." : "Bought in our shop.";
  const pickup = o.delivery_method === "pickup";
  if (o.status === "delivered") return `${pickup ? "You picked it up." : "Delivered."}${unpaid ? " Not fully paid yet." : ""}`;
  const door = unpaid && o.payment_method === "cash" ? ` You pay when ${pickup ? "you pick it up" : "it arrives"}.` : "";
  if (o.status === "shipped") return `${pickup ? "Ready for you." : "On its way to you."}${door}`;
  if (o.payment_approved) return `Confirmed. We are preparing it.${door}`;
  return door ? `We are checking your order.${door}` : "We are checking your payment.";
}
