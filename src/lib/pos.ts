import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type PaymentMethod = Database["public"]["Enums"]["payment_method"];

export interface CartItem {
  product_id: string;
  variant_id: string | null;
  name: string;
  variant_label: string | null;
  price: number; // original price
  selling_price: number; // actual selling price (can be modified)
  quantity: number;
  stock: number;
}

/** One cart line per product and variant. */
export const cartKey = (productId: string, variantId: string | null) => `${productId}::${variantId ?? ""}`;

export interface SalePayment {
  method: PaymentMethod;
  amount: number;
  reference?: string | null;
}

export interface PosCustomer {
  id: string;
  full_name: string | null;
  phone: string | null;
  user_id?: string;
  shipping_address?: string | null;
  email?: string | null;
  tin?: string | null;
  source?: string;
}

/** Everything needed to carry on with an unfinished sale. */
export interface PosDraft {
  locationId: string;
  cart: CartItem[];
  customer: PosCustomer | null;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  customerAddress: string;
  customerTin: string;
  note: string;
  discountType: "none" | "percent" | "amount";
  discountValue: string;
  voucherCode: string;
  isCredit: boolean;
  amountPaid: string;
  /** Agreed day to pay the rest, yyyy-MM-dd; empty means the usual 30 days. */
  creditDue?: string | null;
  source: string | null;
  waRequest: { id: string; ref: string } | null;
  discountRequestId?: string | null;
  creditRequestId?: string | null;
}

export const COUNTER_METHODS = ["cash", "mtn_momo", "airtel_money", "card"] as const;
export type CounterMethod = (typeof COUNTER_METHODS)[number];

const METHOD_LABELS: Record<string, string> = {
  cash: "Cash", mtn_momo: "MTN MoMo", airtel_money: "Airtel Money", card: "Card", bank: "Bank", bank_transfer: "Bank transfer", voucher: "Gift voucher",
};
export const methodLabel = (method: string | null | undefined) =>
  method ? METHOD_LABELS[method] ?? method.replace(/_/g, " ") : "";

export const formatRF = (n: number) =>
  new Intl.NumberFormat("en-RW", { style: "currency", currency: "RWF", minimumFractionDigits: 0 }).format(n);

/** "Cash" for one payment, "Cash 300 + Card 700" when the sale was split. */
export function paymentsLabel(payments: SalePayment[]): string {
  if (payments.length === 1) return methodLabel(payments[0].method);
  return payments.map((p) => `${methodLabel(p.method)} ${p.amount.toLocaleString("en-US")}`).join(" + ");
}

/** Likely notes handed over for a total: the next round 1,000, 5,000, 10,000 and so on. */
export function cashSuggestions(total: number, count = 3): number[] {
  if (total <= 0) return [];
  const rounded = [1000, 5000, 10000, 20000, 50000, 100000].map((note) => Math.ceil(total / note) * note);
  return [...new Set(rounded)].filter((amount) => amount > total).sort((a, b) => a - b).slice(0, count);
}

/** Whole francs typed in a field; blank or invalid counts as 0. */
export const toAmount = (value: string | undefined) => Math.max(0, Math.round(Number(value) || 0));

/** Payment lines of a split sale, and what is still missing (negative when too much). */
export function splitPayments(amounts: Partial<Record<CounterMethod, string>>, total: number, reference: string) {
  const payments: SalePayment[] = COUNTER_METHODS
    .map((method) => ({ method, amount: toAmount(amounts[method]), reference: method === "cash" ? null : reference.trim() || null }))
    .filter((p) => p.amount > 0);
  return { payments, remaining: total - payments.reduce((sum, p) => sum + p.amount, 0) };
}

/** Midnight today in Kigali (UTC+2, no daylight saving). */
export function kigaliDayStart(now = Date.now()): Date {
  const offset = 2 * 3600_000;
  const day = 86_400_000;
  return new Date(Math.floor((now + offset) / day) * day - offset);
}

const draftKey = (userId: string) => `dreamnest-pos-sale:${userId}`;

/** The open sale survives a refresh or a visit to another page, until the browser tab is closed. */
export function loadDraft(userId: string | undefined): PosDraft | null {
  if (!userId) return null;
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey(userId)) ?? "null");
    return Array.isArray(draft?.cart) && draft.cart.length > 0 ? draft : null;
  } catch {
    return null;
  }
}

export function saveDraft(userId: string | undefined, draft: PosDraft) {
  if (!userId) return;
  try {
    if (draft.cart.length === 0) sessionStorage.removeItem(draftKey(userId));
    else sessionStorage.setItem(draftKey(userId), JSON.stringify(draft));
  } catch {
    // Storage full or blocked: the sale still works, it just will not survive a refresh.
  }
}

// These tables are newer than the generated Supabase types.
export const posTable = (name: "pos_sale_payments" | "pos_held_sales" | "pos_day_closings") =>
  (supabase.from as any)(name);

/** How a split or referenced POS sale was paid, or null when the order's own method says it all. */
export async function loadSalePayments(orderId: string): Promise<SalePayment[] | null> {
  const { data, error } = await posTable("pos_sale_payments")
    .select("payment_method, amount, reference")
    .eq("order_id", orderId)
    .order("amount", { ascending: false });
  if (error || !data?.length) return null;
  return data.map((p: any) => ({ method: p.payment_method, amount: Number(p.amount), reference: p.reference }));
}
