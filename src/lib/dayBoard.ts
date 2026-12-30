/** Rules and data for the admin Dashboard: what happened today and what is waiting for someone. */
import { addDays, endOfDay, format, startOfDay, subDays } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { DUE_SOON_DAYS } from "@/lib/expenseBills";
import { waitingSince } from "@/lib/discountLimit";
import { ENDS_SOON_DAYS } from "@/lib/eGift";
import { fetchAll } from "@/lib/fetchAll";
import { withAccounts, type CustomerAccount } from "@/lib/orderCustomer";
import { posTable } from "@/lib/pos";
import { isMissingTable } from "@/lib/salesReportData";
import { cashOnTheWay, isCancelled, isSale, summarizeSales, type SaleOrder, type SalesData, type StockRow } from "@/lib/salesReport";

/** Time to pay a credit sale when no other day was agreed. credit_due_on() in the database has the same number. */
export const CREDIT_DAYS = 30;

export interface OpenOrder extends Pick<
  SaleOrder, "id" | "created_at" | "channel" | "status" | "payment_status" | "payment_approved" | "payment_method" | "total" | "location_id"
> {
  order_number: number;
  guest_name: string | null;
  guest_phone: string | null;
  customer_id?: string | null;
  account?: CustomerAccount | null;
  shipping_city: string | null;
  shipping_address: string | null;
  delivery_method: "ship" | "pickup" | null;
  credit_payments: { amount: number }[];
  credit_due?: string | null;
}

const oldestFirst = (a: { created_at: string }, b: { created_at: string }) => a.created_at.localeCompare(b.created_at);

/** Online orders that are paid but have not left the shop. A POS sale is handed over at the counter, so it never waits here. */
export const ordersToSend = (orders: OpenOrder[]) =>
  orders.filter((o) => o.channel === "online" && ["pending", "processing"].includes(o.status) && isSale(o)).sort(oldestFirst);

/** Same rule as the Payment Approvals page. */
export const paymentsToApprove = (orders: OpenOrder[]) =>
  orders.filter((o) => o.channel === "online" && !o.payment_approved && o.status !== "cancelled").sort(oldestFirst);

type Owing = Pick<OpenOrder, "total" | "status" | "payment_status"> & { credit_payments: { amount: number }[] };

export const stillOwed = (o: Owing) =>
  o.payment_status === "paid" || isCancelled(o) ? 0
    : Math.max(0, Number(o.total) - o.credit_payments.reduce((sum, p) => sum + Number(p.amount), 0));

/** The day a credit sale should be paid, as yyyy-MM-dd. Counted in Rwandan time (UTC+2) like credit_due_on() in the database, wherever this device is. */
export const creditDue = (o: { created_at: string; credit_due?: string | null }) =>
  o.credit_due ?? new Date(new Date(o.created_at).getTime() + 2 * 3600_000 + CREDIT_DAYS * 86_400_000).toISOString().slice(0, 10);

type CreditOrder = Parameters<typeof isSale>[0] & Parameters<typeof cashOnTheWay>[0] & Owing & { created_at: string; credit_due?: string | null };

/** Credit sales that should have been paid before today. */
export const lateCredit = <T extends CreditOrder>(orders: T[], now: Date) => {
  const today = format(now, "yyyy-MM-dd");
  return orders.filter((o) => isSale(o) && !cashOnTheWay(o) && stillOwed(o) > 0 && creditDue(o) < today);
};

/** Adds the agreed days. They are read apart, because the column is missing until the credit database update has been run. */
export async function withCreditDue<T extends { id: string }>(orders: T[]): Promise<(T & { credit_due?: string | null })[]> {
  try {
    const agreed = await fetchAll<{ id: string; credit_due: string }>((a, b) => (supabase.from as any)("orders").select("id, credit_due")
      .not("credit_due", "is", null).in("payment_status", ["unpaid", "partial"]).order("id").range(a, b));
    const days = new Map(agreed.map((o) => [o.id, o.credit_due]));
    return orders.map((o) => ({ ...o, credit_due: days.get(o.id) ?? null }));
  } catch (e) {
    if ((e as { code?: string }).code === "42703") return orders;
    throw e;
  }
}

export interface LowStock { name: string; quantity: number }

/** Every product, or every size and colour, at or below the alert level set on the product. Lowest first. */
export function lowStock(rows: StockRow[]): LowStock[] {
  const out = new Map<string, LowStock & { alert: number }>();
  rows.forEach((r) => {
    const key = r.variant?.id ?? r.product.id;
    const entry = out.get(key) ?? {
      name: r.variant ? `${r.product.name}, ${r.variant.variant_name}` : r.product.name, quantity: 0, alert: r.product.low_stock_threshold ?? 0,
    };
    entry.quantity += r.quantity;
    out.set(key, entry);
  });
  return [...out.values()].filter((e) => e.quantity <= e.alert).sort((a, b) => a.quantity - b.quantity)
    .map(({ name, quantity }) => ({ name, quantity }));
}

/** Today, the same day last week up to the same time, and one total per day for the last 7 days. */
export function daySummary(data: SalesData, now: Date, branch: string | null) {
  const noCost = () => null;
  const today = summarizeSales(data, { from: startOfDay(now), to: now }, noCost, branch);
  const weekAgo = subDays(now, 7);
  const lastWeek = summarizeSales(data, { from: startOfDay(weekAgo), to: weekAgo }, noCost, branch);
  const days = [6, 5, 4, 3, 2, 1, 0].map((back) => {
    const day = subDays(now, back);
    return { day, total: summarizeSales(data, { from: startOfDay(day), to: endOfDay(day) }, noCost, branch).salesTotal };
  });
  const online = today.sales.filter((s) => s.order.channel === "online");
  const shops = new Map<string | null, { total: number; count: number }>();
  today.sales.filter((s) => s.order.channel !== "online").forEach((s) => {
    const shop = shops.get(s.order.location_id) ?? { total: 0, count: 0 };
    shops.set(s.order.location_id, { total: shop.total + s.value, count: shop.count + 1 });
  });
  return { today, lastWeek, days, shops, online: { total: online.reduce((sum, s) => sum + s.value, 0), count: online.length } };
}

export interface Waiting { count: number; oldest: string | null }
export interface DayClosing { location_id: string; closed_at: string; difference: number }
export interface OpenWork {
  orders: OpenOrder[];
  eGiftCards: Waiting;
  whatsApp: Waiting;
  messages: Waiting;
  reviews: Waiting;
  lateDeliveries: { po_number: string; expected_delivery: string }[];
  closings: DayClosing[];
  /** Regular bills that are late or due within a few days, soonest first. */
  bills: { name: string; next_due: string }[];
  /** eGift Cards sold by the team at the counter, whose code the customer does not have yet. */
  eGiftsToSend: Waiting;
  /** eGift Cards with money left that end soon, and nobody was reminded. */
  eGiftsEnding: { balance: number; expires_at: string }[];
}

const billsUntil = (now: Date) => format(addDays(now, DUE_SOON_DAYS), "yyyy-MM-dd");

type Answer = { data: unknown; error: unknown; count?: number | null };

/** Rows of a table or column that may not exist yet because its database update has not been run. */
async function optional(query: PromiseLike<Answer>): Promise<Answer> {
  const answer = await query;
  // 42703: a column that the database update has yet to add.
  if (answer.error && !isMissingTable(answer.error) && (answer.error as { code?: string }).code !== "42703") throw answer.error;
  return answer.error ? { data: [], error: null, count: 0 } : answer;
}

const waiting = async (query: PromiseLike<Answer>): Promise<Waiting> => {
  const { data, count } = await optional(query);
  return { count: count ?? 0, oldest: (data as { created_at: string }[] | null)?.[0]?.created_at ?? null };
};

/** Everything that is open right now, however old it is. Throws when a part can't be read, so nothing is silently left out. */
export async function loadOpenWork(now: Date): Promise<OpenWork> {
  const oldest = { count: "exact" } as const;
  const [orders, eGiftCards, whatsApp, messages, reviews, late, closings, bills, ending, eGiftsToSend] = await Promise.all([
    fetchAll<OpenOrder>((a, b) => supabase.from("orders")
      .select("id, order_number, created_at, channel, status, payment_status, payment_approved, payment_method, total, location_id, customer_id, guest_name, guest_phone, shipping_city, shipping_address, delivery_method, credit_payments(amount)")
      .neq("status", "cancelled")
      .or("payment_status.in.(unpaid,partial),and(channel.eq.online,status.in.(pending,processing)),and(channel.eq.online,payment_approved.eq.false)")
      .order("id").range(a, b)).then(withCreditDue).then(withAccounts),
    waiting(supabase.from("gift_vouchers").select("created_at", oldest)
      .eq("payment_approved", false).neq("status", "cancelled").order("created_at").limit(1)),
    waiting((supabase.from as any)("whatsapp_order_requests").select("created_at", oldest)
      .eq("status", "new").order("created_at").limit(1)),
    waiting(supabase.from("contact_submissions").select("created_at", oldest).eq("is_read", false).order("created_at").limit(1)),
    waiting(supabase.from("reviews").select("created_at", oldest).eq("is_approved", false).order("created_at").limit(1)),
    optional(supabase.from("purchase_orders").select("po_number, expected_delivery")
      .eq("status", "sent").lt("expected_delivery", format(now, "yyyy-MM-dd")).order("expected_delivery")),
    optional(posTable("pos_day_closings").select("location_id, closed_at, difference")
      .gte("closed_at", startOfDay(now).toISOString()).order("closed_at")),
    optional((supabase.from as any)("expense_bills").select("name, next_due").lte("next_due", billsUntil(now)).order("next_due")),
    optional((supabase.from as any)("gift_vouchers").select("balance, expires_at").eq("status", "active").eq("payment_approved", true).gt("balance", 0)
      .is("reminded_at", null).gt("expires_at", now.toISOString()).lt("expires_at", addDays(now, ENDS_SOON_DAYS).toISOString()).order("expires_at")),
    waiting((supabase.from as any)("gift_vouchers").select("created_at", oldest)
      .eq("to_send", true).eq("status", "active").gt("balance", 0).gt("expires_at", now.toISOString()).order("created_at").limit(1)),
  ]);
  return {
    orders, eGiftCards, eGiftsToSend, whatsApp, messages, reviews,
    lateDeliveries: late.data as OpenWork["lateDeliveries"], closings: closings.data as DayClosing[],
    bills: bills.data as OpenWork["bills"], eGiftsEnding: ending.data as OpenWork["eGiftsEnding"],
  };
}

/** The numbers beside the menu items. A part this person may not read counts as nothing. */
export async function loadMenuCounts(): Promise<Record<string, number>> {
  const online = () => supabase.from("orders").select("id", { count: "exact", head: true }).eq("channel", "online");
  const pages: [string, PromiseLike<{ count: number | null }>][] = [
    ["/admin/orders", online().in("status", ["pending", "processing"]).neq("payment_status", "refunded")
      .or("payment_approved.eq.true,payment_status.in.(paid,partial)")],
    ["/admin/finance", online().eq("payment_approved", false).neq("status", "cancelled")],
    ["/admin/whatsapp-orders", (supabase.from as any)("whatsapp_order_requests").select("id", { count: "exact", head: true }).eq("status", "new")],
    ["/admin/gift-vouchers", supabase.from("gift_vouchers").select("id", { count: "exact", head: true })
      .eq("payment_approved", false).neq("status", "cancelled")],
    ["/admin/messages", supabase.from("contact_submissions").select("id", { count: "exact", head: true }).eq("is_read", false)],
    ["/admin/reviews", supabase.from("reviews").select("id", { count: "exact", head: true }).eq("is_approved", false)],
  ];
  // Only an admin sees requests of others and bills, and only an admin sees these pages in the menu.
  const discounts = (supabase.from as any)("pos_discount_requests").select("id", { count: "exact", head: true })
    .eq("status", "pending").gte("created_at", waitingSince()) as PromiseLike<{ count: number | null }>;
  const credit = (supabase.from as any)("pos_credit_requests").select("id", { count: "exact", head: true })
    .eq("status", "pending").gte("created_at", waitingSince()) as PromiseLike<{ count: number | null }>;
  const daysOff = (supabase.from as any)("staff_days_off").select("id", { count: "exact", head: true })
    .eq("status", "pending") as PromiseLike<{ count: number | null }>;
  const bills = (supabase.from as any)("expense_bills").select("id", { count: "exact", head: true })
    .lte("next_due", billsUntil(new Date())) as PromiseLike<{ count: number | null }>;
  const [waiting, onCredit, off, due, ...counts] = await Promise.all([discounts, credit, daysOff, bills, ...pages.map(([, query]) => query)]);
  const result = Object.fromEntries(pages.map(([url], i) => [url, counts[i].count ?? 0]));
  result["/admin/finance"] += (waiting.count ?? 0) + (onCredit.count ?? 0);
  result["/admin/staff"] = off.count ?? 0;
  result["/admin/expenses"] = due.count ?? 0;
  return result;
}
