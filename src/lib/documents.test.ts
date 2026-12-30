import { describe, expect, it } from "vitest";
import type { PublicSettings } from "@/hooks/usePublicSettings";
import { documentMessage, documentPaper, receiptLogo } from "./documentPaper";
import { documentEmailHtml } from "./documentEmail";
import { depositOpen, docFits, docStage, docTag, documentTotals, isLate, owedOn, paidOn, type Doc } from "./documents";

const now = new Date("2026-12-29T10:00:00");
const doc = (d: Partial<Doc>) => ({
  id: "1", document_number: "INV-0012", document_type: "invoice", status: "sent", subtotal: 100000, discount: 0, delivery_fee: 0, vat_mode: "included", tax_rate: 18, tax_amount: 15254, total: 100000,
  client_name: "Sample Hotel", client_phone: "0780000021", created_at: "2026-12-29T08:00:00Z", document_date: "2026-12-29", order_id: null, orders: null, invoice_payments: [],
  invoice_items: [{ description: "Bathrobe with logo", quantity: 2, unit_price: 50000, total: 100000 }], ...d,
} as unknown as Doc);
const shop = { business_name: "DreamNest", phone: "+250 788 742 122", tin: "123" } as PublicSettings;
const pay = (amount: number, removed = false) => ({ id: String(amount), amount, payment_method: "mtn_momo", created_at: "2026-12-29T09:00:00Z", removed_at: removed ? "2026-12-29T09:30:00Z" : null }) as never;

describe("documentTotals", () => {
  const items = [{ quantity: 10, unit_price: 85000 }, { quantity: 60, unit_price: 20000 }];
  it("adds VAT to the subtotal, shows it in the prices, or leaves it out", () => {
    expect(documentTotals(items, 0, 0, "added", 18)).toEqual({ goods: 2050000, base: 2050000, vat: 369000, total: 2419000 });
    expect(documentTotals([{ quantity: 1, unit_price: 118000 }], 0, 0, "included", 18)).toMatchObject({ vat: 18000, total: 118000 });
    expect(documentTotals(items, 0, 0, "none", 18)).toMatchObject({ vat: 0, total: 2050000 });
  });
  it("counts VAT after the discount and on the delivery", () => {
    expect(documentTotals([{ quantity: 1, unit_price: 100000 }], 10000, 5000, "added", 18)).toMatchObject({ base: 95000, vat: 17100, total: 112100 });
  });
});

describe("what is still to pay", () => {
  it("follows the payments, without the removed ones", () => {
    const d = doc({ invoice_payments: [pay(30000), pay(50000, true)] });
    expect([owedOn(d), paidOn(d), docStage(d)]).toEqual([70000, 30000, "money"]);
  });
  it("follows the order when there is one", () => {
    const orders = { channel: "in_store", status: "pending", payment_status: "partial", total: 100000, credit_payments: [{ amount: 40000 }], pos_sale_payments: [] } as never;
    expect(owedOn(doc({ order_id: "o", orders }))).toBe(60000);
  });
  it("asks nothing for an order that came back", () => {
    const orders = { channel: "online", status: "delivered", payment_status: "refunded", total: 100000, credit_payments: [], pos_sale_payments: [] } as never;
    const d = doc({ order_id: "o", orders });
    expect([owedOn(d), paidOn(d)]).toEqual([0, 0]);
    expect(documentPaper(d, shop)).toMatchObject({ howToPay: [], cancelled: "RETURNED, all goods came back" });
    expect(documentMessage(d, shop)).not.toMatch(/pay/i);
  });
  it("never asks money for a quote or a cancelled document", () => {
    expect(owedOn(doc({ document_type: "quote" }))).toBe(0);
    expect(owedOn(doc({ status: "cancelled" }))).toBe(0);
  });
});

it("is late only after the last day", () => {
  expect(isLate(doc({ due_date: "2026-12-29" }), now)).toBe(false);
  expect(isLate(doc({ due_date: "2026-12-28" }), now)).toBe(true);
  expect(docTag(doc({ document_type: "quote", due_date: "2026-12-28" }), now).text).toBe("Ended 28 Dec");
});

it("searches by name, phone, number and product", () => {
  for (const s of ["hotel", "078 000 0021", "+250780000021", "inv-0012", "bathrobe"]) expect(docFits(doc({}), s)).toBe(true);
  expect(docFits(doc({}), "0789")).toBe(false);
});

it("prints the VAT, the payment and how to pay, never the private note", () => {
  const d = doc({ private_note: "Give no discount", due_date: "2027-01-12", invoice_payments: [pay(30000)] });
  const paper = documentPaper(d, shop), text = JSON.stringify(paper);
  expect(paper.totals.map((t) => [t.label, t.amount])).toEqual([
    ["Subtotal", "100,000"], ["Total to pay", "100,000 RWF"], ["VAT 18%, already in the total", "15,254"], ["Paid 29 Dec 2026, MTN MoMo", "30,000"], ["Still to pay", "70,000 RWF"],
  ]);
  expect(text).toContain("*182*8*1*23001518#");
  expect(text).toContain("12 January 2027");
  expect(text).not.toContain("discount");
  expect(text).not.toMatch(/reason/i);
  expect(documentMessage(d, shop)).toContain("Still to pay: 70,000 RWF");
});

describe("deposit and messages", () => {
  const link = "https://www.dreamnestrw.com/document/abc";
  it("asks for what is missing of the deposit, then for the rest", () => {
    const d = doc({ deposit: 50000, invoice_payments: [pay(20000)] });
    expect(depositOpen(d)).toBe(30000);
    expect(docTag(d, now).text).toBe("Waiting for the deposit");
    expect(documentMessage(d, shop)).toContain("Rest of the deposit, to pay first: 30,000 RWF");
    expect(depositOpen(doc({ deposit: 50000, invoice_payments: [pay(60000)] }))).toBe(0);
    expect(depositOpen(doc({ deposit: 50000, status: "paid" }))).toBe(0);
  });
  it("reminds politely, with the link", () => {
    const late = documentMessage(doc({ due_date: "2026-12-01" }), shop, { link, reminder: true, now });
    expect(late).toContain("friendly reminder that your DreamNest invoice INV-0012 is still open");
    expect(late).toContain(link);
    expect(documentMessage(doc({ document_type: "quote", due_date: "2026-12-01" }), shop, { reminder: true, now })).toContain("has ended");
  });
  it("makes the link a button in the email and escapes the rest", () => {
    const html = documentEmailHtml(`Hello <b>\n\nSee the document here:\n${link}`, link, "Open the invoice");
    expect(html).toContain("Hello &lt;b&gt;");
    expect(html).toContain(`href="${link}"`);
  });
});

describe("The logo on receipts and invoices", () => {
  it("is the one of the website, unless Settings has another", () => {
    expect(receiptLogo({ receipt_logo_url: null }).logo).toContain("logo-dreamnest");
    expect(receiptLogo({ receipt_logo_url: "https://x/own.png" })).toEqual({ logo: "https://x/own.png", logoHasName: false });
  });
});
