import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { canCancelSold, eGiftMessage, eGiftProblem, eGiftSummary, eGiftUrl, lastEmail, listedCards, mustSend, stateOf, type EGift, type EGiftEvent } from "./eGift";

const now = new Date("2026-12-28T10:00:00Z");
const card = (id: string, o: Partial<EGift> = {}): EGift => ({
  id, code: `CODE${id}`, amount: 100, balance: 100, status: "active", buyer_name: "Buyer", buyer_email: null, buyer_phone: "+250 780 000 001",
  recipient_name: "Friend", recipient_email: null, recipient_phone: null, personal_message: null, payment_method: "mtn_momo",
  payment_approved: true, payment_approved_at: "2026-12-10T10:00:00Z", payment_approved_by: null,
  expires_at: "2027-12-10T10:00:00Z", created_at: `2026-12-0${id}T10:00:00Z`, ...o,
});
const cards = [
  card("1", { status: "pending", payment_approved: false, balance: 0, payment_approved_at: null }),
  card("2", { balance: 40 }),
  card("3", { status: "redeemed", balance: 0 }),
  card("4", { expires_at: "2026-12-01T10:00:00Z", payment_approved_at: "2025-12-01T10:00:00Z" }),
  card("5", { status: "cancelled", payment_approved: false, balance: 0 }),
  card("6", { expires_at: "2027-01-15T10:00:00Z", payment_approved_at: "2026-01-15T10:00:00Z", buyer_name: "Someone" }),
];

describe("eGift Cards", () => {
  it("knows the state of each card", () => {
    expect(cards.map((g) => stateOf(g, now))).toEqual(["waiting", "usable", "used", "ended", "refused", "usable"]);
  });
  it("says why a card can not pay, and only takes back an unspent card sold at the counter", () => {
    expect(cards.map((g) => eGiftProblem(g, now))).toEqual([
      "This card is not paid yet", null, "Nothing is left on this card", "This card ended on 1 December 2026. An admin can give it more time", "This card was cancelled", null,
    ]);
    const sold = card("7", { sold_location_id: "main" });
    expect([sold, { ...sold, balance: 40 }, card("8"), { ...sold, status: "cancelled" }].map((g) => canCancelSold(g, now))).toEqual([true, false, false, false]);
  });
  it("lists the cards that the customer does not have yet, and works without codes for the sales team", () => {
    const team = cards.map((g) => ({ ...g, code: null, to_send: ["3", "6"].includes(g.id) }));
    expect(team.filter((g) => mustSend(g, now)).map((g) => g.id)).toEqual(["6"]);
    expect(eGiftSummary(team, now).counts.send).toBe(1);
    expect(listedCards(team, "send", "", now).map((g) => g.id)).toEqual(["6"]);
    expect(listedCards(team, "all", "code6", now)).toEqual([]);
  });
  it("links to the private page, not to the number that the team knows", () => {
    expect(eGiftUrl({ id: "team", view_key: "secret" })).toMatch(/\/egift\/confirmation\/secret$/);
  });
  it("leaves ended cards out of what can still be spent", () => {
    const s = eGiftSummary(cards, now);
    expect(s.left).toBe(140);
    expect(s.soon).toEqual({ count: 1, left: 100 });
    expect(s.sold).toEqual({ count: 2, amount: 200 });
    expect(s.waiting).toBe(100);
  });
  it("finds a card by code, name or phone, and puts waiting cards first", () => {
    const ids = (f: Parameters<typeof listedCards>[1], q: string) => listedCards(cards, f, q, now).map((g) => g.id);
    expect(ids("all", "")).toEqual(["1", "6", "5", "4", "3", "2"]);
    expect(ids("all", "code 3")).toEqual(["3"]);
    expect(ids("usable", "0780000001")).toEqual(["6", "2"]);
    expect(ids("all", "someone")).toEqual(["6"]);
    expect(ids("soon", "")).toEqual(["6"]);
    // The code of a card that is not paid yet is not for use, so it is not searched either.
    expect(ids("all", "code1")).toEqual([]);
  });
  it("writes the message for the person who gets it", () => {
    const gift = eGiftMessage(card("2", { amount: 150_000, balance: 90_000, personal_message: "Enjoy!" }), "recipient", "card", "Kigali City Tower");
    expect(gift).toContain("Hello Friend! Buyer sent you a DreamNest eGift Card of Rwf 150,000.");
    expect(gift).toContain('"Enjoy!"');
    expect(gift).toContain("Code: CODE2");
    expect(gift).toContain("in our shop at Kigali City Tower, before 10 December 2027.");
    const reminder = eGiftMessage(card("2", { balance: 90_000 }), "buyer", "reminder", "");
    expect(reminder).toContain("The eGift Card you gave to Friend still has Rwf 90,000 on it");
  });
  it("shows the last email to each person", () => {
    const mail = (id: string, at: string, o: Partial<EGiftEvent> = {}) => ({ id, voucher_id: "2", kind: "email", sent_to: "buyer", ok: true, created_at: at, ...o }) as EGiftEvent;
    const events = [mail("a", "2026-12-01"), mail("b", "2026-12-03", { ok: false }), mail("c", "2026-12-04", { sent_to: "recipient" }), mail("d", "2026-12-05", { voucher_id: "3" })];
    expect(lastEmail(events, "2", "buyer")?.id).toBe("b");
    expect(lastEmail(events, "1", "buyer")).toBeUndefined();
  });
});
