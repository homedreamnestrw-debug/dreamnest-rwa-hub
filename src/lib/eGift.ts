import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";

/** eGift Cards. The database (egift_cards_safe) is the only one that makes, approves and refunds them. */
export interface EGift {
  id: string;
  code: string;
  amount: number;
  balance: number;
  status: string;
  buyer_name: string;
  buyer_email: string | null;
  buyer_phone: string | null;
  recipient_name: string;
  recipient_email: string | null;
  recipient_phone: string | null;
  personal_message: string | null;
  payment_method: string;
  payment_approved: boolean;
  payment_approved_at: string | null;
  payment_approved_by: string | null;
  payment_reference?: string | null;
  refused_reason?: string | null;
  refused_by?: string | null;
  refused_at?: string | null;
  expires_at: string;
  created_at: string;
}
export interface EGiftUse {
  id: string;
  amount_used: number;
  created_at: string;
  returned_at?: string | null;
  orders: { id: string; order_number: number; channel: string } | null;
}
export type EGiftState = "waiting" | "usable" | "used" | "ended" | "refused";
export type EGiftFilter = EGiftState | "all";

export const ENDS_SOON_DAYS = 30;
const DAY = 86_400_000;

export function stateOf(g: Pick<EGift, "status" | "payment_approved" | "balance" | "expires_at">, now: Date): EGiftState {
  if (g.status === "cancelled") return "refused";
  if (!g.payment_approved) return "waiting";
  if (g.balance <= 0) return "used";
  return new Date(g.expires_at) <= now ? "ended" : "usable";
}
/** Whole days until the card ends, 0 = within a day. */
export const daysLeft = (g: Pick<EGift, "expires_at">, now: Date) => Math.floor((new Date(g.expires_at).getTime() - now.getTime()) / DAY);

const sum = (list: EGift[], of: (g: EGift) => number) => list.reduce((t, g) => t + of(g), 0);

export function eGiftSummary(cards: EGift[], now: Date) {
  const by = (s: EGiftState) => cards.filter((g) => stateOf(g, now) === s);
  const [waiting, usable] = [by("waiting"), by("usable")];
  const soon = usable.filter((g) => daysLeft(g, now) < ENDS_SOON_DAYS);
  const sold = cards.filter((g) => {
    const at = g.payment_approved && g.status !== "cancelled" ? new Date(g.payment_approved_at ?? g.created_at) : null;
    return !!at && at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth();
  });
  return {
    counts: { all: cards.length, waiting: waiting.length, usable: usable.length, used: by("used").length, ended: by("ended").length, refused: by("refused").length } as Record<EGiftFilter, number>,
    waiting: sum(waiting, (g) => g.amount),
    left: sum(usable, (g) => g.balance),
    soon: { count: soon.length, left: sum(soon, (g) => g.balance) },
    sold: { count: sold.length, amount: sum(sold, (g) => g.amount) },
  };
}

const digits = (s: string | null) => (s ?? "").replace(/\D/g, "").replace(/^(00)?250/, "").replace(/^0/, "");

/** Cards that wait for approval come first, then the newest. */
export function listedCards(cards: EGift[], filter: EGiftFilter, search: string, now: Date): EGift[] {
  const text = search.trim().toLowerCase();
  const code = text.replace(/\s/g, "");
  const number = /^[\d\s+()-]+$/.test(text) ? digits(text) : "";
  const fits = (g: EGift) => !text || (g.payment_approved && g.code.toLowerCase().includes(code))
    || [g.buyer_name, g.recipient_name, g.buyer_email, g.recipient_email].some((v) => v?.toLowerCase().includes(text))
    || (number.length >= 3 && [g.buyer_phone, g.recipient_phone].some((p) => digits(p).includes(number)));
  const first = (g: EGift) => (stateOf(g, now) === "waiting" ? 0 : 1);
  return cards.filter((g) => (filter === "all" || stateOf(g, now) === filter) && fits(g))
    .sort((a, b) => first(a) - first(b) || b.created_at.localeCompare(a.created_at));
}

export async function loadEGifts(): Promise<{ cards: EGift[]; ready: boolean }> {
  const cards = await fetchAll<EGift>((a, b) => supabase.from("gift_vouchers").select("*").order("id").range(a, b));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase.from as any)("gift_vouchers").select("refused_reason").limit(1);
  if (error && !["42703", "PGRST204"].includes(error.code)) throw error;
  return { cards, ready: !error };
}

export async function loadEGiftUses(id: string): Promise<EGiftUse[]> {
  const { data, error } = await supabase.from("voucher_redemptions").select("*, orders(id, order_number, channel)")
    .eq("voucher_id", id).order("created_at");
  if (error) throw error;
  return data as unknown as EGiftUse[];
}

// The generated database types do not know these functions yet.
async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase.rpc as any)(name, args);
  if (error) throw error;
  return data as T;
}

export const approveEGift = (id: string, reference: string) => call<string>("decide_egift_card", { p_id: id, p_approve: true, p_note: reference });
export const refuseEGift = (id: string, reason: string) => call<string>("decide_egift_card", { p_id: id, p_approve: false, p_note: reason });

export type EmailResult = "sent" | "none" | "failed" | "unknown";
/** Emails the card after its approval. "unknown": the email service is still the version that does not say what failed. */
export async function emailEGift(card: Pick<EGift, "code" | "buyer_email" | "recipient_email">): Promise<EmailResult> {
  const { data, error } = await supabase.functions.invoke("send-voucher-emails", { body: { voucher_code: card.code, type: "approved" } });
  if (error) return "failed";
  if (!Array.isArray(data?.failed)) return "unknown";
  if (data.failed.length) return "failed";
  return card.buyer_email || card.recipient_email ? "sent" : "none";
}

export interface NewEGift {
  amount: number;
  buyer_name: string;
  buyer_email: string;
  buyer_phone: string;
  recipient_name: string;
  recipient_email: string;
  recipient_phone: string;
  personal_message: string;
  payment_method: string;
}
/** `id` is made by the page and kept for a second try, so a lost answer never makes two cards. */
export async function buyEGift(id: string, card: NewEGift): Promise<void> {
  await call("buy_egift_card", { p_id: id, p_card: card });
  // Tells the shop by email. The admin also gets a notification, so a failure here changes nothing for the buyer.
  void supabase.functions.invoke("send-voucher-emails", { body: { voucher_id: id, type: "purchased" } }).catch(() => undefined);
}

export interface MyEGift {
  status: "pending" | "active" | "redeemed" | "expired" | "cancelled";
  code: string | null;
  amount: number;
  balance: number;
  buyer_name: string;
  recipient_name: string;
  personal_message: string | null;
  expires_at: string;
}
export const myEGift = async (ref: string) => (await call<MyEGift[]>("my_egift_card", { p_ref: ref }))[0] ?? null;
