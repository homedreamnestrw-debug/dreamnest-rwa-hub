import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { isMissingTable } from "@/lib/salesReportData";
import { formatRwf, SITE_URL } from "@/lib/whatsapp";
import { format } from "date-fns";

/** eGift Cards. The database (egift_cards_safe) is the only one that makes, approves and refunds them. */
export interface EGift {
  id: string;
  /** Only for admins, or when the customer has just said it. Empty for the sales team. */
  code: string | null;
  /** Opens the customer's private page. Only admins get it. Not there until the private codes update has been run. */
  view_key?: string | null;
  /** Sold by the sales team, and not sent to the customer yet. */
  to_send?: boolean;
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
  /** Not there until the database update of step 2 has been run. */
  reminded_at?: string | null;
  /** The branch that sold it at the POS. Not there until the database update of step 3 has been run. */
  sold_location_id?: string | null;
  expires_at: string;
  created_at: string;
}
export type EGiftPerson = "buyer" | "recipient";
export interface EGiftEvent {
  id: string;
  voucher_id: string;
  kind: "email" | "whatsapp" | "reminder" | "more_time" | "print";
  sent_to: EGiftPerson | null;
  ok: boolean;
  old_end: string | null;
  new_end: string | null;
  note: string | null;
  created_by: string | null;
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
export type EGiftFilter = EGiftState | "all" | "soon" | "send";

export const ENDS_SOON_DAYS = 30;
const DAY = 86_400_000;

export function stateOf(g: Pick<EGift, "status" | "payment_approved" | "balance" | "expires_at">, now: Date): EGiftState {
  if (g.status === "cancelled") return "refused";
  if (!g.payment_approved) return "waiting";
  if (g.balance <= 0) return "used";
  return new Date(g.expires_at) <= now ? "ended" : "usable";
}
/** Why a card can't pay for a sale, or null when it can. */
export function eGiftProblem(g: EGift, now: Date): string | null {
  switch (stateOf(g, now)) {
    case "waiting": return "This card is not paid yet";
    case "refused": return "This card was cancelled";
    case "used": return "Nothing is left on this card";
    case "ended": return `This card ended on ${format(new Date(g.expires_at), "d MMMM yyyy")}. An admin can give it more time`;
    default: return null;
  }
}
/** A card sold at the counter can be taken back while nothing was spent. */
export const canCancelSold = (g: EGift, now: Date) => !!g.sold_location_id && ["usable", "ended"].includes(stateOf(g, now)) && g.balance === g.amount;

/** The team sold it at the counter, and an admin still has to send the code to the customer. */
export const mustSend = (g: EGift, now: Date) => !!g.to_send && stateOf(g, now) === "usable";

/** Whole days until the card ends, 0 = within a day. */
export const daysLeft = (g: Pick<EGift, "expires_at">, now: Date) => Math.floor((new Date(g.expires_at).getTime() - now.getTime()) / DAY);

export const endsSoon = (g: EGift, now: Date) => stateOf(g, now) === "usable" && daysLeft(g, now) < ENDS_SOON_DAYS;

const sum = (list: EGift[], of: (g: EGift) => number) => list.reduce((t, g) => t + of(g), 0);

export function eGiftSummary(cards: EGift[], now: Date) {
  const by = (s: EGiftState) => cards.filter((g) => stateOf(g, now) === s);
  const [waiting, usable] = [by("waiting"), by("usable")];
  const soon = usable.filter((g) => endsSoon(g, now));
  const sold = cards.filter((g) => {
    const at = g.payment_approved && g.status !== "cancelled" ? new Date(g.payment_approved_at ?? g.created_at) : null;
    return !!at && at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth();
  });
  return {
    counts: { all: cards.length, waiting: waiting.length, usable: usable.length, used: by("used").length, ended: by("ended").length, refused: by("refused").length, soon: soon.length, send: cards.filter((g) => mustSend(g, now)).length } as Record<EGiftFilter, number>,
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
  const fits = (g: EGift) => !text || (g.payment_approved && !!g.code?.toLowerCase().includes(code))
    || [g.buyer_name, g.recipient_name, g.buyer_email, g.recipient_email].some((v) => v?.toLowerCase().includes(text))
    || (number.length >= 3 && [g.buyer_phone, g.recipient_phone].some((p) => digits(p).includes(number)));
  const first = (g: EGift) => (stateOf(g, now) === "waiting" || mustSend(g, now) ? 0 : 1);
  return cards.filter((g) => (filter === "all" || (filter === "soon" ? endsSoon(g, now) : filter === "send" ? mustSend(g, now) : stateOf(g, now) === filter)) && fits(g))
    .sort((a, b) => first(a) - first(b) || b.created_at.localeCompare(a.created_at));
}

/** The database gives the sales team the cards without their codes. */
const teamCards = () => fetchAll<EGift>((a, b) => (supabase.rpc as any)("team_egift_cards").select("*").order("id").range(a, b)) // eslint-disable-line @typescript-eslint/no-explicit-any
  .catch((e) => {
    if (e?.code !== "PGRST202") throw e;
    // Until the private codes update has been run.
    return fetchAll<EGift>((a, b) => supabase.from("gift_vouchers").select("*").order("id").range(a, b));
  });

/** `events` is null until the database update of step 2 has been run. */
export async function loadEGifts(): Promise<{ cards: EGift[]; ready: boolean; events: EGiftEvent[] | null }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const events = await fetchAll<EGiftEvent>((a, b) => (supabase.from as any)("egift_events").select("*").order("id").range(a, b))
    .catch((e) => { if (isMissingTable(e)) return null; throw e; });
  const cards = await teamCards();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase.from as any)("gift_vouchers").select("refused_reason").limit(1);
  if (error && !["42703", "PGRST204"].includes(error.code)) throw error;
  return { cards, ready: !error, events };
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

export const cancelSoldEGift = (id: string, reason: string) => call<void>("cancel_sold_egift_card", { p_id: id, p_reason: reason });

/** The card with this code, for the team at the counter. Spaces and small letters are fine. */
export async function findEGift(code: string): Promise<EGift | null> {
  const typed = code.replace(/[\s-]/g, "").toUpperCase();
  try {
    return (await call<EGift[]>("check_egift_code", { p_code: typed }))[0] ?? null;
  } catch (e) {
    if ((e as { code?: string }).code !== "PGRST202") throw e;
  }
  // Until the private codes update has been run.
  const { data, error } = await supabase.from("gift_vouchers").select("*").eq("code", typed).maybeSingle();
  if (error) throw error;
  return data;
}
/** False until the database update of step 3 has been run. */
export async function canSellEGift(): Promise<boolean> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase.from as any)("gift_vouchers").select("sold_location_id").limit(1);
  if (error && !["42703", "PGRST204"].includes(error.code)) throw error;
  return !error;
}
/** `id` is made by the page and kept for a second try, so a lost answer never makes two cards. */
export const sellEGift = (id: string, location: string, card: Omit<NewEGift, "buyer_email" | "recipient_email"> & { payment_reference: string }) =>
  call<EGift>("sell_egift_card", { p_id: id, p_location: location, p_card: card });

export const logEGiftMessage = (id: string, kind: "whatsapp" | "reminder", to: EGiftPerson) => call<void>("log_egift_message", { p_id: id, p_kind: kind, p_to: to });
/** An admin saved the card as a file, to print it or hand it over. */
export const logEGiftPrint = (id: string) => call<void>("log_egift_message", { p_id: id, p_kind: "print", p_to: null });
export const extendEGift = (id: string, until: string, note: string) => call<string>("extend_egift_card", { p_id: id, p_until: until, p_note: note });

/** The last email to this person, if the email service has told us. */
export const lastEmail = (events: EGiftEvent[], card: string, to: EGiftPerson) =>
  events.filter((e) => e.voucher_id === card && e.kind === "email" && e.sent_to === to).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];

/** The customer's private page, where the card can be seen and downloaded. */
export const eGiftUrl = (g: Pick<EGift, "id" | "view_key">) => `${SITE_URL}/egift/confirmation/${g.view_key ?? g.id}`;

export function eGiftMessage(g: EGift, to: EGiftPerson, kind: "card" | "reminder", address: string): string {
  const until = format(new Date(g.expires_at), "d MMMM yyyy");
  const where = `Use it at ${SITE_URL.replace("https://", "")} or in our shop${address ? ` at ${address}` : ""}, before ${until}.`;
  const code = [`Code: ${g.code}`, `See and download the card: ${eGiftUrl(g)}`];
  const left = formatRwf(g.balance);
  if (kind === "reminder") {
    return to === "recipient"
      ? [`Hello ${g.recipient_name}, this is DreamNest.`, "", `Your eGift Card from ${g.buyer_name} still has ${left} on it, and it ends on ${until}.`, "", ...code, "", "We would love to help you choose something beautiful!"].join("\n")
      : [`Hello ${g.buyer_name}, this is DreamNest.`, "", `The eGift Card you gave to ${g.recipient_name} still has ${left} on it, and it ends on ${until}. Would you let them know?`, "", ...code].join("\n");
  }
  return to === "recipient"
    ? [`Hello ${g.recipient_name}! ${g.buyer_name} sent you a DreamNest eGift Card of ${formatRwf(g.amount)}.`, ...(g.personal_message ? ["", `"${g.personal_message}"`] : []), "", ...code, "", where].join("\n")
    : [`Hello ${g.buyer_name}, thank you! Your eGift Card of ${formatRwf(g.amount)} for ${g.recipient_name} is active.`, "", ...code, "", where].join("\n");
}

export type EmailResult = "sent" | "none" | "failed" | "unknown";
/** Emails the card after its approval, or again to one person. "unknown": the email service is still the version that does not say what failed. */
export async function emailEGift(card: Pick<EGift, "code" | "buyer_email" | "recipient_email">, only?: EGiftPerson): Promise<EmailResult> {
  const { data, error } = await supabase.functions.invoke("send-voucher-emails", { body: { voucher_code: card.code, type: "approved", ...(only && { only }) } });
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
/** `id` is made by the page and kept for a second try, so a lost answer never makes two cards. It is also the key of the buyer's page. */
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
