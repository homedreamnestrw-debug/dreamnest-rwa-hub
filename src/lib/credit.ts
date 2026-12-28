/** Customer credit: who owes what, how old it is, and the payments that came in. */
import { addDays, differenceInCalendarDays, format, isSameMonth, parseISO } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { creditDue, stillOwed, withCreditDue } from "@/lib/dayBoard";
import { fetchAll } from "@/lib/fetchAll";
import { methodLabel } from "@/lib/pos";
import { whatsAppNumber } from "@/lib/purchasing";
import { formatRWF } from "@/lib/reportAggregations";
import { cashOnTheWay, isSale } from "@/lib/salesReport";
import { isMissingTable } from "@/lib/salesReportData";

export const CREDIT_METHODS = ["cash", "mtn_momo", "airtel_money", "card", "bank_transfer"] as const;
export type CreditMethod = (typeof CREDIT_METHODS)[number];

/** `reference` and `batch_id` arrive with a database update, so they may be absent. */
export interface CreditPayment {
  id: string;
  order_id: string;
  amount: number;
  payment_method: string;
  note: string | null;
  received_by: string | null;
  created_at: string;
  reference?: string | null;
  batch_id?: string | null;
}

export type CreditSale = Pick<Tables<"orders">,
  "id" | "order_number" | "created_at" | "channel" | "status" | "payment_status" | "payment_approved" | "payment_method" | "total" | "location_id"
  | "customer_id" | "guest_name" | "guest_phone" | "guest_email" | "served_by"> & {
  credit_due?: string | null;
  credit_payments: CreditPayment[];
  order_items: { quantity: number; products: { name: string } | null }[];
  /** Money given back for returned goods. */
  money_back?: MoneyBack[];
};
export interface MoneyBack { id: string; order_id: string; at: string; amount: number; method: string }

export interface RemovedPayment {
  id: string;
  order_id: string;
  batch_id: string | null;
  amount: number;
  payment_method: string;
  received_at: string;
  reason: string;
  removed_by: string | null;
  removed_at: string;
}

/** A reminder that was sent or a new day that was agreed, one row per sale. */
export interface FollowUp { batch_id: string; order_id: string; kind: "reminder" | "date"; new_due: string | null; created_by: string | null; created_at: string }

export interface Account { user_id: string; full_name: string | null; phone: string | null; email?: string | null }

export interface Debtor {
  key: string;
  name: string;
  phone: string | null;
  email: string | null;
  /** Oldest first, paid ones included. */
  sales: CreditSale[];
  open: CreditSale[];
  owed: number;
  /** The first pay-by day of the open sales, as yyyy-MM-dd. */
  due: string | null;
  /** Days since that day; negative while there is still time. */
  late: number;
  lastPayment: PaidLine | null;
}

/** One payment as the customer made it, also when it was spread over several sales. */
export interface PaidLine {
  id: string;
  at: string;
  amount: number;
  method: string;
  reference: string | null;
  note: string | null;
  receivedBy: string | null;
  orders: string[];
}

// ---------------------------------------------------------------- rules

/** Cash on delivery is credit only when it was handed over without the money. */
const paidAtTheDoor = (o: CreditSale) => cashOnTheWay(o) || (o.channel === "online" && o.payment_method === "cash" && o.payment_status === "paid");

/** Sold on credit: a real sale that is not fully paid, or that was paid in parts. Never a cancelled or refunded one. */
export const isCreditSale = (o: CreditSale) => isSale(o) && !paidAtTheDoor(o) && (o.credit_payments.length > 0 || stillOwed(o) > 0);

export function payments(sales: CreditSale[]): PaidLine[] {
  const out = new Map<string, PaidLine>();
  sales.flatMap((s) => s.credit_payments).forEach((p) => {
    const key = p.batch_id ?? p.id;
    const line = out.get(key);
    if (line) {
      line.amount += Number(p.amount);
      line.orders.push(p.order_id);
    } else {
      out.set(key, {
        id: p.id, at: p.created_at, amount: Number(p.amount), method: p.payment_method, reference: p.reference ?? null,
        note: p.note, receivedBy: p.received_by, orders: [p.order_id],
      });
    }
  });
  return [...out.values()].sort((a, b) => b.at.localeCompare(a.at));
}

/** Payments that were taken back, one entry each, also when they were spread over several sales. */
export function removedOnce(rows: RemovedPayment[]): RemovedPayment[] {
  const out = new Map<string, RemovedPayment>();
  rows.forEach((r) => {
    const key = r.batch_id ?? r.id;
    out.set(key, { ...r, amount: Number(r.amount) + (out.get(key)?.amount ?? 0) });
  });
  return [...out.values()];
}

export const DUE_SOON_DAYS = 7;
export const dueDay = (day: string) => format(parseISO(day), "d MMMM");
const daysLate = (due: string, now: Date) => differenceInCalendarDays(now, parseISO(due));
const newestFirst = (a: CreditSale, b: CreditSale) => b.created_at.localeCompare(a.created_at);

/** The same phone number is the same customer, else the account. credit_customer_key in the database does the same. */
export const customerKey = (customerId: string | null | undefined, ...phones: (string | null | undefined)[]) =>
  phones.map(whatsAppNumber).find(Boolean) ?? customerId ?? (phones.find(Boolean) || null);

/** One entry per customer. The same phone number is the same person, however it was typed and with or without an account. */
export function debtors(sales: CreditSale[], accounts: Account[], now: Date): Debtor[] {
  const account = new Map(accounts.map((a) => [a.user_id, a]));
  const groups = new Map<string, CreditSale[]>();
  sales.filter(isCreditSale).forEach((s) => {
    const key = customerKey(s.customer_id, s.guest_phone, s.customer_id ? account.get(s.customer_id)?.phone : null) ?? s.guest_email?.toLowerCase() ?? s.guest_name?.trim().toLowerCase() ?? s.id;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  });
  return [...groups].map(([key, rows]) => {
    const latest = [...rows].sort(newestFirst);
    const known = latest.map((s) => (s.customer_id ? account.get(s.customer_id) : undefined)).find(Boolean);
    const open = rows.filter((s) => stillOwed(s) > 0).sort((a, b) => a.created_at.localeCompare(b.created_at));
    const due = open.map(creditDue).sort()[0] ?? null;
    return {
      key, open,
      name: known?.full_name?.trim() || latest.map((s) => s.guest_name?.trim()).find(Boolean) || "Name not saved",
      phone: known?.phone || latest.map((s) => s.guest_phone).find(Boolean) || null,
      email: known?.email || latest.map((s) => s.guest_email).find(Boolean) || null,
      sales: [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at)),
      owed: open.reduce((sum, s) => sum + stillOwed(s), 0),
      due, late: due ? daysLate(due, now) : 0,
      lastPayment: payments(rows)[0] ?? null,
    };
  });
}

export type CreditFilter = "owing" | "late" | "soon" | "paid";

const isLate = (d: Debtor) => d.owed > 0 && d.late > 0;
const isSoon = (d: Debtor) => d.owed > 0 && d.late <= 0 && d.late >= -DUE_SOON_DAYS;

export function listed(all: Debtor[], filter: CreditFilter, search: string): Debtor[] {
  const words = search.trim().toLowerCase();
  const digits = words.replace(/\D/g, "").replace(/^(250|0)/, "");
  return all
    .filter((d) => ({ owing: d.owed > 0, late: isLate(d), soon: isSoon(d), paid: d.owed === 0 })[filter])
    .filter((d) => !words || d.name.toLowerCase().includes(words) || !!d.email?.toLowerCase().includes(words)
      || (digits.length > 2 && !!d.phone?.replace(/\D/g, "").includes(digits))
      || d.sales.some((s) => String(s.order_number) === words.replace(/^#/, "")))
    .sort((a, b) => (filter === "paid" ? (b.lastPayment?.at ?? "").localeCompare(a.lastPayment?.at ?? "") : b.late - a.late || b.owed - a.owed));
}

export const AGES = [
  { label: "Not yet late", upTo: 0 }, { label: "1 to 30 days late", upTo: 30 }, { label: "31 to 60 days late", upTo: 60 },
  { label: "More than 60 days late", upTo: Infinity },
];

export function summary(all: Debtor[], now: Date) {
  const open = all.flatMap((d) => d.open);
  const sum = (sales: CreditSale[]) => sales.reduce((total, s) => total + stillOwed(s), 0);
  const age = (s: CreditSale) => daysLate(creditDue(s), now);
  const received = payments(all.flatMap((d) => d.sales)).filter((p) => isSameMonth(new Date(p.at), now));
  const late = open.filter((s) => age(s) > 0);
  const soon = open.filter((s) => age(s) <= 0 && age(s) >= -DUE_SOON_DAYS);
  return {
    owed: sum(open), openSales: open.length, customers: all.filter((d) => d.owed > 0).length,
    late: sum(late), lateCustomers: all.filter(isLate).length,
    soon: sum(soon), soonCustomers: all.filter(isSoon).length,
    received: received.reduce((total, p) => total + p.amount, 0), receivedCount: received.length,
    ages: AGES.map(({ label, upTo }, i) => ({
      label, amount: sum(open.filter((s) => age(s) <= upTo && age(s) > (AGES[i - 1]?.upTo ?? -Infinity))),
    })),
  };
}

/** How a payment is spread: the oldest sale first. take_credit_payment in the database does the same. */
export function spread(open: CreditSale[], amount: number) {
  let rest = amount;
  return open.map((sale) => {
    const owed = stillOwed(sale);
    const paid = Math.min(rest, owed);
    rest -= paid;
    return { sale, owed, paid, left: owed - paid };
  });
}

export const saleItems = (s: CreditSale) => {
  const names = s.order_items.map((i) => i.products?.name ?? "deleted product");
  return names.slice(0, 2).join(", ") + (names.length > 2 ? ` and ${names.length - 2} more` : "");
};

export function reminderMessage(d: Debtor, pay?: { ussd: string; name: string }): string {
  const sales = d.open.map((s) => `#${s.order_number}`);
  const which = sales.length === 1 ? `sale ${sales[0]}` : `sales ${sales.slice(0, -1).join(", ")} and ${sales.at(-1)}`;
  // Only the first day counts here: with more sales, just a part may be due on it.
  const first = d.open.filter((s) => creditDue(s) === d.due);
  const part = first.length === d.open.length ? "It" : `${formatRWF(first.reduce((sum, s) => sum + stillOwed(s), 0))} of it`;
  const when = d.due ? ` ${part} ${d.late > 0 ? "was" : "is"} due on ${dueDay(d.due)}.` : "";
  return [
    `Hello ${d.name}, this is DreamNest. A friendly reminder that ${formatRWF(d.owed)} is still open for ${which}.${when}`,
    ...(pay ? ["", `You can pay with MTN MoMo or Airtel Money: dial ${pay.ussd} (${pay.name}).`] : []),
    "", "If you have already paid, please send us the message you received. Thank you!",
  ].join("\n");
}

/** The sales a newly promised day is for: those that are due before it. When a customer will pay sooner, all of them. */
export function salesToMove(d: Debtor, day: string): string[] {
  const earlier = d.open.filter((s) => creditDue(s) < day);
  return (earlier.length ? earlier : d.open).map((s) => s.id);
}

export const inDays = (now: Date, days: number) => format(addDays(now, days), "yyyy-MM-dd");

export function receiptMessage(name: string, amount: number, method: string, left: number): string {
  return [
    `Hello ${name}, thank you for your payment to DreamNest.`, "",
    `Received: ${formatRWF(amount)} (${methodLabel(method)})`,
    left > 0 ? `Still open: ${formatRWF(left)}` : "Everything is paid. Thank you!",
  ].join("\n");
}

// ---------------------------------------------------------------- data

const FIELDS = "id, order_number, created_at, channel, status, payment_status, payment_approved, payment_method, total, location_id, customer_id, "
  + "guest_name, guest_phone, guest_email, served_by, order_items(quantity, products(name))";

/** Read apart, because the table is missing until the database update for returns has been run. */
async function withMoneyBack(sales: CreditSale[]): Promise<CreditSale[]> {
  if (!sales.length) return sales;
  try {
    const rows = await fetchAll<MoneyBack>((a, b) => (supabase.from as any)("order_returns").select("id, order_id, at:created_at, amount:money, method")
      .gt("money", 0).order("id").range(a, b));
    return sales.map((s) => ({ ...s, money_back: rows.filter((r) => r.order_id === s.id) }));
  } catch (e) {
    if (isMissingTable(e)) return sales;
    throw e;
  }
}

/** Every sale that is not fully paid, and every sale that was paid in parts. With a branch: only what is still open there. */
export async function loadCredit(branch?: string): Promise<{ sales: CreditSale[]; accounts: Account[] }> {
  const orders = () => supabase.from("orders");
  const [open, partly] = await Promise.all([
    fetchAll<CreditSale>((a, b) => {
      const all = orders().select(`${FIELDS}, credit_payments(*)`).in("payment_status", ["unpaid", "partial"]).neq("status", "cancelled");
      return (branch ? all.eq("location_id", branch) : all).order("id").range(a, b);
    }),
    branch ? [] : fetchAll<CreditSale>((a, b) => orders().select(`${FIELDS}, credit_payments!inner(*)`)
      .neq("status", "cancelled").order("id").range(a, b)),
  ]);
  const sales = await withMoneyBack(await withCreditDue([...new Map([...open, ...partly].map((s) => [s.id, s])).values()].filter(isCreditSale)));
  const ids = [...new Set(sales.flatMap((s) => s.customer_id ?? []))];
  const parts = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
  const accounts = (await Promise.all(parts.map(async (part) => {
    const { data, error } = await supabase.from("profiles").select("user_id, full_name, phone").in("user_id", part);
    if (error) throw error;
    return data;
  }))).flat();
  return { sales, accounts };
}

/** Null until the credit database update has been run. */
export async function loadRemoved(): Promise<RemovedPayment[] | null> {
  try {
    return await fetchAll<RemovedPayment>((a, b) => (supabase.from as any)("credit_payments_removed").select("*").order("id").range(a, b));
  } catch (e) {
    if (isMissingTable(e)) return null;
    throw e;
  }
}

/** Null until the database update for dates and reminders has been run. */
export async function loadFollowUps(): Promise<FollowUp[] | null> {
  try {
    return await fetchAll<FollowUp>((a, b) => (supabase.from as any)("credit_followups")
      .select("batch_id, order_id, kind, new_due, created_by, created_at").order("id").range(a, b));
  } catch (e) {
    if (isMissingTable(e)) return null;
    throw e;
  }
}

export async function followUp(orders: string[], kind: FollowUp["kind"], due: string | null = null) {
  const { error } = await (supabase.rpc as any)("follow_up_credit", { p_orders: orders, p_kind: kind, p_due: due });
  if (error) throw error;
}

/** The day agreed at the counter, right after the sale. */
export async function setFirstDue(order: string, due: string) {
  const { error } = await (supabase.rpc as any)("set_first_credit_due", { p_order: order, p_due: due });
  if (error) throw error;
}

export async function takePayment(p: { orders: string[]; amount: number; method: CreditMethod; batch: string; reference: string; note: string }) {
  const { error } = await (supabase.rpc as any)("take_credit_payment", {
    p_orders: p.orders, p_amount: p.amount, p_method: p.method, p_batch: p.batch, p_reference: p.reference || null, p_note: p.note || null,
  });
  if (error) throw error;
}

export async function removePayment(id: string, reason: string) {
  const { error } = await (supabase.rpc as any)("remove_credit_payment", { p_payment: id, p_reason: reason });
  if (error) throw error;
}
