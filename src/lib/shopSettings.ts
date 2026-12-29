import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesUpdate } from "@/integrations/supabase/types";
import { whatsAppNumber } from "@/lib/purchasing";
import { hoursProblem } from "@/lib/openingHours";
import { DEFAULT_PHONE, prettyNumber, shopDetails } from "@/lib/shopDetails";
import { TEXT_LABELS } from "@/lib/websiteTexts";

export type SectionId = "shop" | "selling" | "receipts" | "texts" | "referral" | "connections" | "backup" | "usage" | "history" | "devices";

const FIELDS = {
  business_name: { label: "Shop name", section: "shop" },
  email: { label: "Email", section: "shop" },
  phone: { label: "Phone", section: "shop" },
  whatsapp_number: { label: "WhatsApp", section: "shop" },
  address: { label: "Address", section: "shop" },
  city: { label: "City", section: "shop" },
  country: { label: "Country", section: "shop" },
  shop_enabled: { label: "Online shop", section: "selling" },
  vouchers_enabled: { label: "eGift Cards", section: "selling" },
  delivery_fee: { label: "Delivery fee", section: "selling", number: true, max: 1_000_000 },
  free_delivery_from: { label: "Free delivery from", section: "selling", number: true, max: 100_000_000 },
  pay_code: { label: "Pay code", section: "selling" },
  pay_code_name: { label: "Pay code name", section: "selling" },
  opening_hours: { label: "Opening hours", section: "shop" },
  receipt_logo_url: { label: "Receipt logo", section: "receipts" },
  tagline: { label: "Line under the name", section: "receipts" },
  receipt_header: { label: "Text at the top", section: "receipts" },
  receipt_footer: { label: "Text at the bottom", section: "receipts" },
  tin: { label: "TIN", section: "receipts" },
  vat_percentage: { label: "VAT", section: "receipts", number: true, max: 100 },
  referral_points_enabled: { label: "Referral points", section: "referral" },
  referral_points_percent: { label: "Referral reward", section: "referral", number: true, max: 100 },
  smtp_host: { label: "Mail server", section: "connections" },
  smtp_port: { label: "Mail port", section: "connections", number: true, max: 65_535 },
  smtp_user: { label: "Mailbox", section: "connections" },
} as const satisfies Record<string, { label: string; section: SectionId; number?: boolean; max?: number }>;

export type Field = keyof typeof FIELDS;
type Info = { label: string; section: SectionId; number?: boolean; max?: number };
const info = (f: Field): Info => FIELDS[f];
/** A setting by the name it has on the page. */
export const settingLabel = (field: string) => (FIELDS as Record<string, Info>)[field]?.label ?? field.replace(/_/g, " ");
const names = Object.keys(FIELDS) as Field[];
const SHOP_DETAILS: Field[] = ["email", "phone", "whatsapp_number", "address", "city", "country"];

export interface Draft {
  /** Numbers are kept as typed until they are saved, opening hours as JSON. A setting whose database update has not been run is absent. */
  values: Partial<Record<Field, string | boolean>>;
  /** website_content, by key. */
  texts: Record<string, string>;
}
export interface Loaded { id: string; draft: Draft }

export async function loadSettings(): Promise<Loaded> {
  const [settings, texts] = await Promise.all([
    supabase.from("business_settings").select("*").limit(1).single(),
    supabase.from("website_content").select("content_key, content_value"),
  ]);
  if (settings.error) throw settings.error;
  if (texts.error) throw texts.error;
  return toDraft(settings.data, Object.fromEntries(texts.data.map((t) => [t.content_key, t.content_value ?? ""])));
}

export function toDraft(row: Tables<"business_settings">, texts: Record<string, string>): Loaded {
  const known = row as Record<string, unknown>;
  const values = Object.fromEntries(names.filter((f) => f in known).map((f) => {
    const v = known[f];
    return [f, typeof v === "boolean" ? v : v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)];
  })) as Draft["values"];
  // The WhatsApp box of the old page was never used by the website, so what it holds may be wrong.
  // The number the website really opens is the one to show.
  values.whatsapp_number = prettyNumber(shopDetails(texts).whatsapp);
  return { id: row.id, draft: { values, texts } };
}

const text = (d: Draft, f: Field) => String(d.values[f] ?? "").trim();
/** The address as one line, the way the website writes it. */
export const fullAddress = (d: Draft) => (["address", "city", "country"] as const).map((f) => text(d, f)).filter(Boolean).join(", ");

/** The copy of the shop details that the website and the posters read. */
const websiteCopy = (d: Draft): Record<string, string> => ({
  contact_address: fullAddress(d),
  contact_phone: text(d, "phone"),
  contact_email: text(d, "email"),
  contact_whatsapp: whatsAppNumber(text(d, "whatsapp_number")) ?? "",
});

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9@]/g, "");
const samePhone = (a: string, b: string) => (whatsAppNumber(a) ?? plain(a)) === (whatsAppNumber(b) ?? plain(b));

/** Where the website still says something else than the shop details: two places held them before. */
export function websiteDiffers(d: Draft): { label: string; website: string }[] {
  const site = shopDetails(d.texts), shop = websiteCopy(d);
  return [
    { label: "Address", website: site.address, same: plain(site.address) === plain(shop.contact_address) },
    { label: "Phone", website: site.phone, same: samePhone(site.phone, shop.contact_phone || DEFAULT_PHONE) },
    { label: "Email", website: site.email, same: !shop.contact_email || plain(site.email) === plain(shop.contact_email) },
  ].filter((x) => !x.same).map(({ label, website }) => ({ label, website }));
}

const changedFields = (from: Draft, to: Draft) => names.filter((f) => from.values[f] !== to.values[f]);
const changedTexts = (from: Draft, to: Draft) =>
  Object.keys(TEXT_LABELS).filter((k) => (from.texts[k] ?? "") !== (to.texts[k] ?? ""));

export const changes = (from: Draft, to: Draft): { label: string; section: SectionId }[] => [
  ...changedFields(from, to).map((f) => ({ label: info(f).label, section: info(f).section })),
  ...changedTexts(from, to).map((k) => ({ label: TEXT_LABELS[k], section: "texts" as const })),
];

/** What has to be corrected before saving, by field. */
export function problems(d: Draft): Partial<Record<Field, string>> {
  const found: Partial<Record<Field, string>> = {};
  if (!text(d, "business_name")) found.business_name = "Write the shop name";
  if (!text(d, "address")) found.address = "Write the address";
  if (!/^\S+@\S+\.\S+$/.test(text(d, "email"))) found.email = "Write a full email address";
  if (!whatsAppNumber(text(d, "phone"))) found.phone = "Write a full phone number";
  if (!whatsAppNumber(text(d, "whatsapp_number"))) found.whatsapp_number = "Write a full phone number";
  for (const f of names) {
    const { number, max = Infinity } = info(f);
    if (!number || !(f in d.values)) continue;
    const typed = text(d, f);
    // Empty: the usual mail port, or never free delivery.
    if ((f === "smtp_port" || f === "free_delivery_from") && !typed) continue;
    const n = Number(typed);
    if (!typed || !Number.isFinite(n) || n < 0 || n > max) found[f] = `Write a number from 0 to ${max.toLocaleString("en-US")}`;
    else if ((f === "delivery_fee" || f === "smtp_port" || f === "free_delivery_from") && !Number.isInteger(n)) found[f] = "Write a whole number";
  }
  if ("pay_code" in d.values) {
    if (!/^\d{3,12}$/.test(text(d, "pay_code"))) found.pay_code = "Write the pay code, digits only";
    if (text(d, "pay_code_name").length < 2) found.pay_code_name = "Write the name customers see";
    if (text(d, "free_delivery_from") === "0") found.free_delivery_from = "For always free delivery, set the fee to 0";
  }
  const hours = text(d, "opening_hours");
  const wrongHours = hours ? hoursProblem(JSON.parse(hours)) : null;
  if (wrongHours) found.opening_hours = wrongHours;
  return found;
}

/** Only what changed is written, so two admins working at once do not undo each other. */
export function toSave(from: Draft, to: Draft, copyDetails = false) {
  const fields = changedFields(from, to);
  const row: Record<string, unknown> = {};
  for (const f of fields) {
    const v = to.values[f];
    row[f] = typeof v === "boolean" ? v : v === undefined ? null : f === "opening_hours" ? (v ? JSON.parse(v) : null) : info(f).number ? (v.trim() ? Number(v) : null) : v.trim() || null;
  }
  // The shop's emails sign in with the shop email when no mailbox is given. Keep signing in with the old
  // one, or a new address here would stop every email.
  if (fields.includes("email") && !text(to, "smtp_user") && text(from, "email")) row.smtp_user = text(from, "email");
  const texts: Record<string, string> = Object.fromEntries(changedTexts(from, to).map((k) => [k, to.texts[k].trim()]));
  if (copyDetails || fields.some((f) => SHOP_DETAILS.includes(f))) Object.assign(texts, websiteCopy(to));
  return { row: row as TablesUpdate<"business_settings">, texts };
}

export async function saveSettings(id: string, { row, texts }: ReturnType<typeof toSave>) {
  if (Object.keys(row).length) {
    // Asking for the row back shows when nothing was written, which is not an error by itself.
    const { data, error } = await supabase.from("business_settings").update(row).eq("id", id).select("id");
    if (error) throw error;
    if (!data.length) throw new Error("Only an admin can change the settings.");
  }
  const rows = Object.entries(texts).map(([content_key, content_value]) => ({ content_key, content_value }));
  if (rows.length) {
    const { error } = await supabase.from("website_content").upsert(rows, { onConflict: "content_key" });
    if (error) throw error;
  }
}
