/** What is printed on a quote, proforma, invoice or receipt. The screen and the PDF draw the same thing. */
import { format, parseISO } from "date-fns";
import type { PublicSettings } from "@/hooks/usePublicSettings";
import { DOC_LABEL, docDate, docName, docPhone, isDocCancelled, isOffer, owedOn, paidLines, type Doc } from "@/lib/documents";
import { payDetails, PAY_CODE_NETWORKS } from "@/lib/payment";
import { formatInt } from "@/lib/reportAggregations";
import { DEFAULT_PHONE } from "@/lib/shopDetails";

export interface PaperLine { label: string; amount: string; look?: "total" | "owed" | "quiet" }
export interface Paper {
  title: string; number: string;
  shop: { name: string; tagline: string; lines: string[]; logo: string | null };
  /** The heading above the customer. */
  forLabel: string; customer: string[];
  facts: { label: string; value: string; strong?: boolean }[];
  items: { description: string; quantity: string; price: string; amount: string }[];
  totals: PaperLine[];
  howToPay: string[]; notes: string; cancelled: string; footer: string;
}

const longDay = (d: Date) => format(d, "d MMMM yyyy");
const minus = (n: number) => `-${formatInt(n)}`;

interface Amounts { goods: number; discount: number; discountLabel?: string; delivery: number; vatMode: string; rate: number; vat: number; total: number }
export function totalLines(a: Amounts, totalLabel: string): PaperLine[] {
  const out: PaperLine[] = [];
  const add = (label: string, n: number, look?: PaperLine["look"]) => out.push({ label, amount: formatInt(n), look });
  const added = a.vatMode === "added" && a.vat > 0;
  const parts = a.discount > 0 || a.delivery > 0;
  if (parts) add("Products", a.goods);
  if (a.discount > 0) out.push({ label: a.discountLabel ?? "Discount", amount: minus(a.discount) });
  if (a.delivery > 0) add("Delivery", a.delivery);
  if (added || !parts) add("Subtotal", added ? a.total - a.vat : a.goods);
  if (added) add(`VAT ${a.rate}%`, a.vat);
  out.push({ label: totalLabel, amount: `${formatInt(a.total)} RWF`, look: "total" });
  if (a.vat > 0 && !added) add(`VAT ${a.rate}%, already in the total`, a.vat, "quiet");
  return out;
}

export function shopBlock(s: PublicSettings): Paper["shop"] {
  return {
    name: s.business_name || "DreamNest", tagline: s.tagline ?? "", logo: s.receipt_logo_url || s.logo_url || null,
    lines: [[s.address, s.city, s.country].filter(Boolean).join(", "), s.phone ?? "", s.email ?? "", s.tin ? `TIN ${s.tin}` : ""].filter(Boolean),
  };
}

export const howToPay = (s: PublicSettings) => {
  const { ussd, name } = payDetails(s);
  // eKash has no place for a reason, so the message the customer gets is what tells the shop who paid.
  return [`${PAY_CODE_NETWORKS}: ${ussd}`, `Name shown: ${name}. After paying, please send us the confirmation message on WhatsApp: ${s.phone || DEFAULT_PHONE}.`];
};

export function documentPaper(d: Doc, s: PublicSettings, preparedBy?: string | null): Paper {
  const owed = owedOn(d), cancelled = isDocCancelled(d);
  const online = d.orders?.channel === "online";
  const money = paidLines(d);
  return {
    title: DOC_LABEL[d.document_type], number: d.document_number, shop: shopBlock(s),
    forLabel: `${DOC_LABEL[d.document_type]} for`,
    customer: [docName(d) === "Name not written" ? "" : docName(d), d.client_tin ? `TIN ${d.client_tin}` : "", docPhone(d) ?? "", d.client_email ?? "", d.client_address ?? ""].filter(Boolean),
    facts: [
      { label: "Date", value: longDay(docDate(d)) },
      ...(d.due_date && !cancelled && (isOffer(d) || owed > 0) ? [{ label: isOffer(d) ? "Valid until" : "Pay before", value: longDay(parseISO(d.due_date)), strong: true }] : []),
      ...(d.orders ? [{ label: online ? "Order" : "Sale", value: `#${d.orders.order_number}` }] : []),
      ...(d.ebm_number ? [{ label: "EBM", value: d.ebm_number }] : []),
      ...(preparedBy ? [{ label: "Prepared by", value: preparedBy }] : []),
    ],
    items: d.invoice_items.map((i) => ({ description: i.description, quantity: formatInt(i.quantity), price: formatInt(Number(i.unit_price)), amount: formatInt(Number(i.total)) })),
    totals: [
      ...totalLines({
        goods: Number(d.subtotal), discount: Number(d.discount), discountLabel: online ? "eGift Card" : undefined, delivery: Number(d.delivery_fee ?? 0),
        vatMode: d.vat_mode ?? (d.order_id ? "included" : "added"), rate: Number(d.tax_rate), vat: Number(d.tax_amount), total: Number(d.total),
      }, owed > 0 ? "Total to pay" : "Total"),
      ...money.map((m) => ({ label: m.label, amount: formatInt(m.amount) })),
      ...(owed > 0 && money.length ? [{ label: "Still to pay", amount: `${formatInt(owed)} RWF`, look: "owed" as const }] : []),
    ],
    howToPay: owed > 0 && !cancelled ? howToPay(s) : [],
    notes: d.notes?.trim() ?? "",
    cancelled: cancelled ? `CANCELLED${d.cancelled_at ? `, ${longDay(new Date(d.cancelled_at))}` : ""}` : "",
    footer: isOffer(d) ? "" : s.receipt_footer || "Thank you for your purchase!",
  };
}

/** The words that go with the document on WhatsApp. */
export function documentMessage(d: Doc, s: PublicSettings): string {
  const owed = owedOn(d), paid = paidOnPaper(d, owed);
  const name = docName(d);
  const last = d.due_date ? longDay(parseISO(d.due_date)) : "";
  return [
    `Hello${name === "Name not written" ? "" : ` ${name}`}, here is your ${s.business_name || "DreamNest"} ${DOC_LABEL[d.document_type].toLowerCase()} ${d.document_number}.`, "",
    `Total: ${formatInt(Number(d.total))} RWF`,
    ...(paid > 0 && owed > 0 ? [`Already paid: ${formatInt(paid)} RWF`, `Still to pay: ${formatInt(owed)} RWF`] : []),
    ...(last && isOffer(d) ? [`Valid until: ${last}`] : last && owed > 0 ? [`Pay before: ${last}`] : []),
    ...(owed > 0 ? ["", "How to pay", ...howToPay(s)] : paid > 0 ? ["Everything is paid. Thank you!"] : []),
  ].join("\n");
}
const paidOnPaper = (d: Doc, owed: number) => (d.document_type === "quote" ? 0 : Number(d.total) - owed);
