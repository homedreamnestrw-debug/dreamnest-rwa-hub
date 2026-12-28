import { format, isValid, parseISO, subYears } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { toDataUrl } from "@/lib/imageDataUrl";

/** What could be read from a receipt photo. Null where it was not clear. */
export interface ReceiptDetails { amount: number | null; date: string | null; shop: string | null; what: string | null; category: string | null }

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ").slice(0, max) : null);

/** Keeps only what can be right: an amount in francs, a day in the past year and a category from the list. */
export function checkReceipt(raw: Record<string, unknown>, today: string, categories: readonly string[]): ReceiptDetails {
  const francs = !raw.currency || /^(rwf|frw|rf|fr)$/i.test(String(raw.currency).trim());
  const amount = Math.round(typeof raw.amount === "number" ? raw.amount : Number(String(raw.amount ?? "").replace(/[^\d.]/g, "")));
  const date = typeof raw.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) && isValid(parseISO(raw.date)) ? raw.date : null;
  const oldest = format(subYears(parseISO(today), 1), "yyyy-MM-dd");
  return {
    amount: francs && amount > 0 && amount < 1e9 ? amount : null,
    date: date && date <= today && date >= oldest ? date : null,
    shop: text(raw.shop, 120), what: text(raw.what, 200),
    category: categories.find((c) => c.toLowerCase() === String(raw.category ?? "").trim().toLowerCase()) ?? null,
  };
}

export async function readReceipt(photo: File, today: string, categories: readonly string[]): Promise<ReceiptDetails> {
  const image = await toDataUrl(photo, 1600);
  const { data, error } = await supabase.functions.invoke("gemini-generate", { body: { mode: "receipt_from_image", image, categories } });
  if (error) throw error;
  if (!data?.receipt) throw new Error("No answer");
  return checkReceipt(data.receipt, today, categories);
}
