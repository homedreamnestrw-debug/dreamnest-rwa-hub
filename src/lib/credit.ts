/** Customer credit: who owes what, how old it is, and the payments that came in. */
import { differenceInCalendarDays, isSameMonth } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { LATE_CREDIT_DAYS, stillOwed } from "@/lib/dayBoard";
import { fetchAll } from "@/lib/fetchAll";
import { methodLabel } from "@/lib/pos";
import { whatsAppNumber } from "@/lib/purchasing";
import { formatRWF } from "@/lib/reportAggregations";
import { isSale } from "@/lib/salesReport";
import { isMissingTable } from "@/lib/salesReportData";

export { LATE_CREDIT_DAYS };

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
  "id" | "order_number" | "created_at" | "channel" | "status" | "payment_status" | "payment_approved" | "total" | "location_id"
  | "customer_id" | "guest_name" | "guest_phone" | "guest_email" | "served_by"> & {
  credit_payments: CreditPayment[];
  order_items: { quantity: number; products: { name: string } | null }[];
};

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
  /** Days since the oldest sale that is still open. */
  age: number;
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

/** Sold on credit: a real sale that is not fully paid, or that was paid in parts. Never a cancelled or refunded one. */
export const isCreditSale = (o: CreditSale) => isSale(o) && (o.credit_payments.length > 0 || stillOwed(o) > 0);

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

const daysSince = (iso: string, now: Date) => differenceInCalendarDays(now, new Date(iso));
const newestFirst = (a: CreditSale, b: CreditSale) => b.created_at.localeCompare(a.created_at);

/** One entry per customer. The same phone number is the same person, however it was typed and with or without an account. */
export function debtors(sales: CreditSale[], accounts: Account[], now: Date): Debtor[] {
  const account = new Map(accounts.map((a) => [a.user_id, a]));
  const groups = new Map<string, CreditSale[]>();
  sales.filter(isCreditSale).forEach((s) => {
    const phone = whatsAppNumber(s.guest_phone) ?? whatsAppNumber(s.customer_id ? account.get(s.customer_id)?.phone : null);
    const key = phone ?? s.customer_id ?? s.guest_phone ?? s.guest_email?.toLowerCase() ?? s.guest_name?.trim().toLowerCase() ?? s.id;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  });
  return [...groups].map(([key, rows]) => {
    const latest = [...rows].sort(newestFirst);
    const known = latest.map((s) => (s.customer_id ? account.get(s.customer_id) : undefined)).find(Boolean);
    const open = rows.filter((s) => stillOwed(s) > 0).sort((a, b) => a.created_at.localeCompare(b.created_at));
    return {
      key, open,
      name: known?.full_name?.trim() || latest.map((s) => s.guest_name?.trim()).find(Boolean) || "Name not saved",
      phone: known?.phone || latest.map((s) => s.guest_phone).find(Boolean) || null,
      email: known?.email || latest.map((s) => s.guest_email).find(Boolean) || null,
      sales: [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at)),
      owed: open.reduce((sum, s) => sum + stillOwed(s), 0),
      age: open.length ? daysSince(open[0].created_at, now) : 0,
      lastPayment: payments(rows)[0] ?? null,
    };
  });
}

export type CreditFilter = "owing" | "late" | "paid";

export function listed(all: Debtor[], filter: CreditFilter, search: string): Debtor[] {
  const words = search.trim().toLowerCase();
  const digits = words.replace(/\D/g, "").replace(/^(250|0)/, "");
  return all
    .filter((d) => (filter === "paid" ? d.owed === 0 : d.owed > 0 && (filter === "owing" || d.age > LATE_CREDIT_DAYS)))
    .filter((d) => !words || d.name.toLowerCase().includes(words) || !!d.email?.toLowerCase().includes(words)
      || (digits.length > 2 && !!d.phone?.replace(/\D/g, "").includes(digits))
      || d.sales.some((s) => String(s.order_number) === words.replace(/^#/, "")))
    .sort((a, b) => (filter === "paid" ? (b.lastPayment?.at ?? "").localeCompare(a.lastPayment?.at ?? "") : b.age - a.age || b.owed - a.owed));
}

export const AGES = [
  { label: "Up to 30 days", upTo: 30 }, { label: "31 to 60 days", upTo: 60 }, { label: "61 to 90 days", upTo: 90 },
  { label: "More than 90 days", upTo: Infinity },
];

export function summary(all: Debtor[], now: Date) {
  const open = all.flatMap((d) => d.open);
  const sum = (sales: CreditSale[]) => sales.reduce((total, s) => total + stillOwed(s), 0);
  const age = (s: CreditSale) => daysSince(s.created_at, now);
  const received = payments(all.flatMap((d) => d.sales)).filter((p) => isSameMonth(new Date(p.at), now));
  const late = open.filter((s) => age(s) > LATE_CREDIT_DAYS);
  return {
    owed: sum(open), openSales: open.length, customers: all.filter((d) => d.owed > 0).length,
    late: sum(late), lateCustomers: all.filter((d) => d.age > LATE_CREDIT_DAYS).length,
    received: received.reduce((total, p) => total + p.amount, 0), receivedCount: received.length,
    ages: AGES.map(({ label, upTo }, i) => ({
      label, amount: sum(open.filter((s) => age(s) <= upTo && age(s) > (AGES[i - 1]?.upTo ?? -1))),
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

export function receiptMessage(name: string, amount: number, method: string, left: number): string {
  return [
    `Hello ${name}, thank you for your payment to DreamNest.`, "",
    `Received: ${formatRWF(amount)} (${methodLabel(method)})`,
    left > 0 ? `Still open: ${formatRWF(left)}` : "Everything is paid. Thank you!",
  ].join("\n");
}

// ---------------------------------------------------------------- data

const FIELDS = "id, order_number, created_at, channel, status, payment_status, payment_approved, total, location_id, customer_id, "
  + "guest_name, guest_phone, guest_email, served_by, order_items(quantity, products(name))";

/** Every sale that is not fully paid, and every sale that was paid in parts. */
export async function loadCredit(): Promise<{ sales: CreditSale[]; accounts: Account[] }> {
  const orders = () => supabase.from("orders");
  const [open, partly] = await Promise.all([
    fetchAll<CreditSale>((a, b) => orders().select(`${FIELDS}, credit_payments(*)`)
      .in("payment_status", ["unpaid", "partial"]).neq("status", "cancelled").order("id").range(a, b)),
    fetchAll<CreditSale>((a, b) => orders().select(`${FIELDS}, credit_payments!inner(*)`)
      .neq("status", "cancelled").order("id").range(a, b)),
  ]);
  const sales = [...new Map([...open, ...partly].map((s) => [s.id, s])).values()].filter(isCreditSale);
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
