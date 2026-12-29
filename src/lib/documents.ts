/** Quotes, proformas, invoices and receipts: the rules, the money on them and how they are saved. */
import { format, parseISO } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { stillOwed } from "@/lib/dayBoard";
import type { GoodsLeft } from "@/lib/documentSale";
import { fetchAll } from "@/lib/fetchAll";
import { withAccounts, type CustomerAccount } from "@/lib/orderCustomer";
import { methodLabel } from "@/lib/pos";
import { isMissingTable } from "@/lib/salesReportData";
import type { DateBounds } from "@/lib/timelineFilter";

// The generated database types do not know the new columns and functions yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

export type DocType = Tables<"invoices">["document_type"];
export type VatMode = "added" | "included" | "none";
export const VAT_MODES: { id: VatMode; label: string; hint: string }[] = [
  { id: "added", label: "Add to subtotal", hint: "VAT comes on top of the prices you type. Shop prices already have VAT in them." },
  { id: "included", label: "Already in prices", hint: "The total stays the same and the VAT in it is shown." },
  { id: "none", label: "No VAT", hint: "No VAT is written on the document." },
];
export const DOC_LABEL: Record<DocType, string> = { quote: "Quote", proforma: "Proforma", invoice: "Invoice", receipt: "Receipt" };

export interface DocItem { id?: string; description: string; quantity: number; unit_price: number; total: number; product_id?: string | null; variant_id?: string | null; created_at?: string }
export interface DocPayment {
  id: string; location_id?: string | null; amount: number; payment_method: string; reference: string | null; received_by: string | null; created_at: string;
  removed_at?: string | null; removed_by?: string | null; remove_reason?: string | null;
}
/** What was sold. `to_give` of them are not handed over yet. */
export interface OrderGoods { id: string; to_give: number; products: { name: string } | null; product_variants: { variant_name: string | null } | null }
export interface DocOrder {
  id: string; order_number: number; channel: string; status: string; payment_status: string | null; payment_approved: boolean | null; payment_method: string | null; stock_reverted: boolean | null;
  created_at: string; total: number; guest_name: string | null; guest_phone: string | null; customer_id: string | null;
  payment_approved_at: string | null; order_items?: OrderGoods[]; credit_payments: DocPayment[]; pos_sale_payments: { payment_method: string; amount: number; created_at: string }[];
}
/** The private page of a document, and what happened with it. */
export interface DocLink { token: string; first_opened_at: string | null; last_opened_at: string | null; reminded_at: string | null }
/** The columns with a question mark arrive with the database update for documents. */
export type Doc = Tables<"invoices"> & {
  deposit?: number; document_links?: DocLink | null;
  vat_mode?: VatMode; delivery_fee?: number; document_date?: string; client_tin?: string | null; ebm_number?: string | null; private_note?: string | null;
  invoice_items: DocItem[]; invoice_payments?: DocPayment[]; orders: DocOrder | null; account?: CustomerAccount | null;
};
/** A sale or online order nobody made a document for yet. */
export type BareOrder = Pick<DocOrder, "id" | "order_number" | "channel" | "created_at" | "total" | "guest_name" | "guest_phone" | "customer_id" | "status" | "payment_status"> & {
  location_id: string | null; account?: CustomerAccount | null; order_items: { quantity: number; products: { name: string } | null }[]; credit_payments: { amount: number }[];
};

// ---------------------------------------------------------------- rules

/** save_document in the database works it out the same way. */
export function documentTotals(items: { quantity: number; unit_price: number }[], discount: number, delivery: number, mode: VatMode, rate: number) {
  const goods = items.reduce((sum, i) => sum + i.quantity * i.unit_price, 0);
  const base = goods - discount + delivery;
  const vat = mode === "added" ? Math.round((base * rate) / 100) : mode === "included" ? Math.round((base * rate) / (100 + rate)) : 0;
  return { goods, base, vat, total: mode === "added" ? base + vat : base };
}

export const isOffer = (d: Pick<Doc, "document_type">) => d.document_type === "quote" || d.document_type === "proforma";
export const isDocCancelled = (d: Doc) => d.status === "cancelled" || d.orders?.status === "cancelled";
/** Everything came back and was settled, so nothing is open and nothing counts as paid. */
export const isReturned = (d: Doc) => d.orders?.payment_status === "refunded";
export const docPayments = (d: Doc) => (d.invoice_payments ?? []).filter((p) => !p.removed_at);

export function owedOn(d: Doc): number {
  if (isDocCancelled(d) || isReturned(d) || d.status === "paid" || d.document_type === "quote") return 0;
  // A quote or proforma that became a sale: the invoice asks for the money.
  if (isOffer(d) && d.orders) return 0;
  if (d.orders) return Math.min(Number(d.total), stillOwed(d.orders));
  return d.document_type === "receipt" ? 0 : Math.max(0, Number(d.total) - docPayments(d).reduce((sum, p) => sum + Number(p.amount), 0));
}
/** What is still missing of the deposit that was asked. */
export const depositOpen = (d: Doc) => (owedOn(d) > 0 ? Math.max(0, Number(d.deposit ?? 0) - (Number(d.total) - owedOn(d))) : 0);
export const paidOn = (d: Doc) => (isDocCancelled(d) || isReturned(d) || d.document_type === "quote" || (isOffer(d) && !!d.orders) ? 0 : Number(d.total) - owedOn(d));

/** Sold goods the customer still has to get. Only the invoice of a sale asks for them. */
export const goodsLeft = (d: Doc): GoodsLeft[] => (d.document_type !== "invoice" || isDocCancelled(d) ? [] : d.orders?.order_items ?? []).filter((i) => i.to_give > 0)
  .map((i) => ({ id: i.id, to_give: i.to_give, name: [i.products?.name ?? "Deleted product", i.product_variants?.variant_name].filter(Boolean).join(", ") }));

export type DocStage = "send" | "money" | "answer" | "accepted" | "goods" | "done" | "cancelled";
/** `done` needs nothing more here. What is open on an order is followed on Orders and Credit. */
export function docStage(d: Doc): DocStage {
  if (isDocCancelled(d)) return "cancelled";
  if (goodsLeft(d).length) return "goods";
  if (d.order_id || d.document_type === "receipt" || (d.status === "paid" && !isOffer(d)) || d.status === "declined") return "done";
  // The customer said yes, or paid the deposit or everything: the sale can be made.
  if (isOffer(d) && (d.status === "accepted" || d.status === "paid" || (Number(d.deposit ?? 0) > 0 && paidOn(d) > 0 && depositOpen(d) === 0))) return "accepted";
  if (isOffer(d) && !docPayments(d).length) return d.status === "draft" ? "send" : "answer";
  return d.status === "draft" ? "send" : "money";
}

/** After its last day, as yyyy-MM-dd. */
export const isLate = (d: Doc, now: Date) => ["money", "answer"].includes(docStage(d)) && !!d.due_date && d.due_date < format(now, "yyyy-MM-dd");

export function docTag(d: Doc, now: Date): { look: "green" | "amber" | "blue" | "grey" | "red"; text: string } {
  const day = d.due_date ? format(parseISO(d.due_date), "d MMM") : "";
  const stage = docStage(d);
  if (stage === "cancelled") return { look: "grey", text: "Cancelled" };
  if (isReturned(d)) return { look: "grey", text: "Returned" };
  if (stage === "send") return { look: "amber", text: "Not sent yet" };
  if (isOffer(d) && d.orders) return { look: "green", text: `Became sale #${d.orders.order_number}` };
  if (stage === "accepted") return { look: "green", text: d.status === "paid" ? "Paid" : paidOn(d) > 0 ? "Partly paid" : "Accepted" };
  if (stage === "goods" && owedOn(d) <= 0) return { look: "amber", text: "Goods to hand over" };
  if (d.status === "declined") return { look: "grey", text: "Refused" };
  if (stage === "answer") return isLate(d, now) ? { look: "red", text: `Ended ${day}` } : { look: "blue", text: day ? `Valid until ${day}` : "Waiting for an answer" };
  if (stage === "money" && isLate(d, now)) return { look: "red", text: `Late since ${day}` };
  if (stage === "money" && depositOpen(d) > 0) return { look: "blue", text: "Waiting for the deposit" };
  if (owedOn(d) > 0) return paidOn(d) > 0 ? { look: "blue", text: "Partly paid" } : { look: stage === "money" ? "blue" : "amber", text: day ? `Pay by ${day}` : "Not paid" };
  return { look: "green", text: "Paid" };
}

/** Only the customer's details, EBM number and private note can still change. */
export const amountsLocked = (d: Doc) => !!d.order_id || d.status === "paid";

export const docName = (d: Pick<Doc, "client_name" | "orders" | "account">) => d.client_name?.trim() || d.orders?.guest_name?.trim() || d.account?.full_name?.trim() || "Name not written";
export const docPhone = (d: Pick<Doc, "client_phone" | "orders" | "account">) => d.client_phone?.trim() || d.orders?.guest_phone?.trim() || d.account?.phone?.trim() || null;
export const docDate = (d: Doc) => parseISO(d.document_date ?? d.orders?.created_at ?? d.created_at);
export const docItemsText = (items: { description: string; quantity: number }[]) =>
  items.slice(0, 2).map((i) => `${i.quantity} × ${i.description}`).join(" · ") + (items.length > 2 ? ` and ${items.length - 2} more` : "");

export function docFits(d: Doc, search: string): boolean {
  const words = search.trim().toLowerCase();
  const digits = words.replace(/\D/g, "").replace(/^(250|0)/, "");
  return d.document_number.toLowerCase().includes(words) || String(d.orders?.order_number ?? "") === words.replace(/^#/, "")
    || [docName(d), d.client_email, d.client_tin, d.ebm_number, ...d.invoice_items.map((i) => i.description)].some((t) => t?.toLowerCase().includes(words))
    || (/^[\d\s+]+$/.test(words) && digits.length > 3 && !!docPhone(d)?.replace(/\D/g, "").includes(digits));
}

/** The money on a document as lines to print, oldest first. */
export function paidLines(d: Doc): { label: string; amount: number }[] {
  const paid = paidOn(d);
  if (paid <= 0) return [];
  const rows = d.orders ? [...d.orders.pos_sale_payments, ...d.orders.credit_payments] : docPayments(d);
  const day = (at: string) => format(new Date(at), "d MMM yyyy");
  // A return, or money that was only ticked off, has no lines that add up to what is on the paper.
  if (rows.length && rows.reduce((sum, r) => sum + Number(r.amount), 0) === paid) {
    return [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((r) => ({ label: `Paid ${day(r.created_at)}, ${methodLabel(r.payment_method)}`, amount: Number(r.amount) }));
  }
  const at = d.paid_at ?? d.orders?.payment_approved_at;
  const method = rows.length ? null : methodLabel(d.orders?.payment_method ?? null);
  return [{ label: ["Paid", at ? ` ${day(at)}` : "", method ? `, ${method}` : ""].join(""), amount: paid }];
}

// ---------------------------------------------------------------- data

const PAYMENT = "id, amount, payment_method, reference, received_by, created_at";
const FIELDS = `*, invoice_items(*), orders(id, order_number, channel, status, payment_status, payment_approved, payment_approved_at, payment_method, stock_reverted, created_at, total,
  guest_name, guest_phone, customer_id, credit_payments(${PAYMENT.replace("reference, ", "")}), pos_sale_payments(payment_method, amount, created_at))`.replace(/\s+/g, " ");

/** False until the database update for documents has been run: then nothing can be saved here. */
export async function documentsReady(): Promise<boolean> {
  const { error } = await (supabase.from as Loose)("invoice_payments").select("id").limit(1);
  if (error && !isMissingTable(error)) throw error;
  return !error;
}

let linksFound = false;
/** False until the database update for sending documents has been run. */
export async function linksReady(): Promise<boolean> {
  if (linksFound) return true;
  const { error } = await (supabase.from as Loose)("document_links").select("invoice_id").limit(1);
  if (error && !isMissingTable(error)) throw error;
  linksFound = !error;
  return linksFound;
}

let salesFound = false;
/** False until the database update that turns documents into sales has been run. */
export async function salesReady(): Promise<boolean> {
  if (salesFound) return true;
  const { error } = await (supabase.from as Loose)("order_items").select("to_give").limit(1);
  if (error && error.code !== "42703" && !isMissingTable(error)) throw error;
  salesFound = !error;
  return salesFound;
}

type Query = Loose;
async function read(narrow: (q: Query) => Query): Promise<Doc[]> {
  const [ready, links, sales] = await Promise.all([documentsReady(), linksReady(), salesReady()]);
  const fields = [sales ? FIELDS.replace("credit_payments(", "order_items(id, to_give, products(name), product_variants(variant_name)), credit_payments(") : FIELDS, ready && "invoice_payments(*)", links && "document_links(token, first_opened_at, last_opened_at, reminded_at)"].filter(Boolean).join(", ");
  const rows = await fetchAll<Doc>((a, b) => narrow((supabase.from as Loose)("invoices").select(fields)).order("created_at", { ascending: false }).order("id").range(a, b));
  const full = await withAccounts(rows.map((d) => ({ ...d, guest_name: d.client_name, guest_phone: d.client_phone })));
  return full.map((d) => ({ ...d, invoice_items: [...d.invoice_items].sort((x, y) => (x.created_at ?? "").localeCompare(y.created_at ?? "") || (x.id ?? "").localeCompare(y.id ?? "")) }));
}

/** Every document somebody still has to do something for, whatever day it is from. */
export async function loadOpenDocs(): Promise<Doc[]> {
  const [open, goods] = await Promise.all([
    read((q) => q.is("order_id", null).or("status.in.(draft,sent,overdue,accepted,expired),and(document_type.eq.proforma,status.eq.paid)")), loadGoodsToGive(),
  ]);
  return [...open, ...goods].filter((d) => !["done", "cancelled"].includes(docStage(d)));
}
async function loadGoodsToGive(): Promise<Doc[]> {
  if (!(await salesReady())) return [];
  const rows = await fetchAll<{ order_id: string }>((a, b) => (supabase.from("order_items") as Loose).select("order_id, orders!inner(status)").gt("to_give", 0).neq("orders.status", "cancelled").order("id").range(a, b));
  const ids = [...new Set(rows.map((r) => r.order_id))];
  const parts = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
  return (await Promise.all(parts.map((part) => read((q) => q.eq("document_type", "invoice").in("order_id", part))))).flat();
}

export const loadDocs = ({ from, to }: DateBounds) => read((q) => {
  let out = q;
  if (from) out = out.gte("created_at", from.toISOString());
  if (to) out = out.lte("created_at", to.toISOString());
  return out;
});

export async function loadDoc(id: string): Promise<Doc> {
  const [doc] = await read((q) => q.eq("id", id));
  if (!doc) throw new Error("This document no longer exists.");
  return doc;
}

/** Newest first. */
export async function loadBareOrders({ from, to }: DateBounds): Promise<BareOrder[]> {
  return withAccounts(await fetchAll<BareOrder>((a, b) => {
    let q = (supabase.from("orders") as Loose).select(`id, order_number, channel, status, payment_status, created_at, total, guest_name, guest_phone, customer_id, location_id,
      order_items(quantity, products(name)), credit_payments(amount), invoices()`.replace(/\s+/g, " ")).is("invoices", null).neq("status", "cancelled").neq("payment_status", "refunded");
    if (from) q = q.gte("created_at", from.toISOString());
    if (to) q = q.lte("created_at", to.toISOString());
    return q.order("created_at", { ascending: false }).order("id").range(a, b);
  }));
}

export interface DocChange { id: string; field_name: string; old_value: string | null; new_value: string | null; changed_by: string | null; created_at: string }
export async function loadDocChanges(id: string): Promise<DocChange[]> {
  const { data, error } = await (supabase.from as Loose)("invoice_audit_log").select("*").eq("invoice_id", id).order("created_at");
  if (error) throw error;
  return data;
}

export interface PickProduct { id: string; name: string; price: number; sku: string | null; product_variants: { id: string; variant_name: string; price_override: number | null; is_active: boolean }[] }
export const loadPickProducts = () => fetchAll<PickProduct>((a, b) => supabase.from("products")
  .select("id, name, price, sku, product_variants(id, variant_name, price_override, is_active)").eq("is_active", true).order("name").order("id").range(a, b));

// ---------------------------------------------------------------- saving

async function call<T = void>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await (supabase.rpc as Loose)(name, args);
  if (error) throw error;
  return data;
}

export interface Draft {
  document_type: DocType; client_name: string; client_phone: string; client_email: string; client_address: string; client_tin: string;
  delivery_fee: number; discount: number; deposit: number; vat_mode: VatMode; tax_rate: number; due_date: string; notes: string; private_note: string; ebm_number: string;
}
/** `seen` is the updated_at of the version that was opened, or null for a new document. */
export const saveDocument = (id: string, doc: Draft, items: Omit<DocItem, "total">[], seen: string | null) =>
  call<string>("save_document", { p_id: id, p_doc: doc, p_items: items, p_seen: seen });
export const makeOrderDocument = (order: string, type: "invoice" | "receipt") => call<string>("make_order_document", { p_order: order, p_type: type });
export const setDocumentStatus = (id: string, status: "sent" | "accepted" | "declined") => call("set_document_status", { p_id: id, p_status: status });
/** `id` is the same for every try, so the money is saved once. Gives back what is still open. */
export const takeDocumentPayment = (id: string, doc: string, amount: number, method: string, reference: string) =>
  call<number>("take_invoice_payment", { p_id: id, p_invoice: doc, p_amount: amount, p_method: method, p_reference: reference || null });
export const removeDocumentPayment = (id: string, reason: string) => call("remove_invoice_payment", { p_payment: id, p_reason: reason });
/** Keeps that the document or a reminder went out. A new document counts as sent from then on. */
export async function logDocumentMessage(d: Doc, kind: "whatsapp" | "email", reminder: boolean) {
  if (d.document_links) return call("log_document_message", { p_id: d.id, p_kind: kind, p_reminder: reminder });
  if (docStage(d) === "send") await setDocumentStatus(d.id, "sent");
}
