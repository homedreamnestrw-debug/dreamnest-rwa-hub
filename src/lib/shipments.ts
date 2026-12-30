import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Expense } from "@/lib/expenses";
import { fetchAll } from "@/lib/fetchAll";
import { shrinkImage } from "@/lib/googleDrive";
import { formatRwfPrice } from "@/lib/money";
import { hasArrivals, isOpen, type SupplierOrder } from "@/lib/purchasing";

/** The road of a shipment. The same list as in shipment_steps. "In stock" comes by itself when the orders are received. */
export const STEPS = [
  { key: "ordered", label: "Ordered", ask: "Ordered" },
  { key: "paid", label: "Paid", ask: "Supplier is paid" },
  { key: "at_cargo", label: "At the cargo", ask: "It is at the cargo" },
  { key: "loaded", label: "Loaded", ask: "It is loaded" },
  { key: "departed", label: "Departed", ask: "It departed" },
  { key: "arrived", label: "Arrived", ask: "It arrived" },
  { key: "cleared", label: "Cleared", ask: "It is cleared" },
  { key: "in_stock", label: "In stock", ask: "" },
] as const;
export type StepKey = (typeof STEPS)[number]["key"];

export type Currency = "RWF" | "USD" | "CNY";
export const CURRENCIES: Currency[] = ["RWF", "USD", "CNY"];
export const currencyName = (c: string | null | undefined) => (c === "CNY" ? "RMB" : c || "RWF");

export interface Shipment {
  id: string; shipment_number: string; cargo_company: string | null; tracking_number: string | null; expected_arrival: string | null;
  cbm: number | null; usd_rate: number | null; cny_rate: number | null; notes: string | null; created_at: string;
  shipment_steps: { step: StepKey; happened_on: string }[];
}
export interface ShipmentFile { id: string; path: string; name: string; mime: string | null; created_at: string }

/** An expense with a shipment. */
export type ShipmentCost = Expense & {
  shipment_id: string; shipment_part: ShipmentPart; currency: Currency; foreign_amount: number | null; own_rate: boolean | null;
};
export type ShipmentPart = "supplier" | "source" | "landed";
export const PARTS: { key: ShipmentPart; label: string; examples: string[] }[] = [
  { key: "supplier", label: "Supplier", examples: ["Payment to the supplier", "Deposit to the supplier", "Rest to the supplier"] },
  { key: "source", label: "At source", examples: ["Transport to the cargo", "Cargo freight", "Packing", "Agent in China"] },
  { key: "landed", label: "After landing", examples: ["Customs taxes", "Clearing agent", "Storage", "Transport to the shop"] },
];

// ---------------------------------------------------------------- rules

export const stepDay = (s: Pick<Shipment, "shipment_steps">, key: StepKey) => s.shipment_steps.find((x) => x.step === key)?.happened_on ?? null;
/** Position of the furthest status that was marked, -1 for none. */
export const reached = (s: Pick<Shipment, "shipment_steps">) => STEPS.reduce((last, x, i) => (stepDay(s, x.key) ? i : last), -1);
export const nextStep = (s: Pick<Shipment, "shipment_steps">) => STEPS[reached(s) + 1] ?? null;
export const isDone = (s: Pick<Shipment, "shipment_steps">) => !!stepDay(s, "in_stock");
export const isLate = (s: Pick<Shipment, "shipment_steps" | "expected_arrival">, today: string) =>
  !!s.expected_arrival && s.expected_arrival < today && reached(s) < STEPS.findIndex((x) => x.key === "arrived");

export const rateOf = (s: Pick<Shipment, "usd_rate" | "cny_rate"> | null | undefined, c: string) =>
  (c === "USD" ? s?.usd_rate : c === "CNY" ? s?.cny_rate : null) ?? null;

/** The rate used last, as a start for a new shipment or order. */
export const lastRate = (shipments: Shipment[], c: string) => shipments.map((s) => rateOf(s, c)).find((r) => r) ?? null;

/** "12,560", "12 560.50" and "12,5": a comma counts as a decimal sign unless three digits follow it. Null when it is no number. */
export function parseDecimal(text: string): number | null {
  let t = text.replace(/\s/g, "");
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  else t = t.replace(/,/, ".");
  return /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null;
}

export const formatForeign = (n: number, c: string) => `${currencyName(c)} ${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
export const formatMoney = (n: number, c: string) => (c === "RWF" ? formatRwfPrice(n) : formatForeign(n, c));
export const formatRate = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** What a supplier order comes to in its own currency. */
export function orderAmount(o: Pick<SupplierOrder, "currency" | "total" | "tax" | "purchase_order_items">): number {
  if (!o.currency || o.currency === "RWF") return o.total;
  const goods = o.purchase_order_items.reduce((sum, i) => sum + i.quantity * Number(i.unit_price ?? 0), 0);
  return Math.round(goods * (o.tax > 0 ? 1.18 : 1) * 100) / 100;
}

/** Ordered and paid to suppliers, for each currency. */
export function supplierBalance(orders: SupplierOrder[], costs: Pick<ShipmentCost, "shipment_part" | "currency" | "foreign_amount" | "amount">[]) {
  return CURRENCIES.map((currency) => ({
    currency,
    ordered: orders.filter((o) => o.status !== "cancelled" && (o.currency ?? "RWF") === currency).reduce((s, o) => s + orderAmount(o), 0),
    paid: costs.filter((c) => c.shipment_part === "supplier" && c.currency === currency).reduce((s, c) => s + Number(currency === "RWF" ? c.amount : c.foreign_amount), 0),
  })).filter((b) => b.ordered || b.paid);
}

export const costRate = (c: Pick<ShipmentCost, "amount" | "foreign_amount">) => (c.foreign_amount ? Number(c.amount) / Number(c.foreign_amount) : null);

/** Orders that can still be put in a shipment. */
export const canShip = (o: SupplierOrder) => !o.shipment_id && isOpen(o) && !hasArrivals(o);
export const piecesOf = (orders: SupplierOrder[]) => orders.reduce((s, o) => s + o.purchase_order_items.reduce((n, i) => n + i.quantity, 0), 0);

// ---------------------------------------------------------------- database

// The generated types do not know these tables yet.
const table = (name: "shipments" | "shipment_files" | "expenses") => (supabase.from as any)(name);
const bucket = () => supabase.storage.from("shipments");
const SHIPMENTS_QUERY = ["admin-shipments"];
const NOT_READY = "The database update for shipments has not been run yet.";
const missingTable = (code?: string) => ["PGRST205", "42P01", "PGRST200", "PGRST202", "PGRST204", "42703"].includes(code ?? "");
const text = (e: { code?: string; message: string }) => (missingTable(e.code) ? NOT_READY : e.message);

export function useShipments() {
  const query = useQuery({
    queryKey: SHIPMENTS_QUERY, refetchOnMount: "always",
    queryFn: () => fetchAll<Shipment>((a, b) => table("shipments").select("*, shipment_steps(step, happened_on)").order("created_at", { ascending: false }).order("id").range(a, b)),
    retry: (count, e) => !missingTable((e as { code?: string }).code) && count < 2,
  });
  const code = (query.error as { code?: string } | null)?.code;
  return { ...query, problem: !query.error ? null : missingTable(code) ? NOT_READY : "The shipments could not be loaded." };
}

/** Payments and expenses of one shipment. Only admins get them. */
export const useShipmentCosts = (id: string, enabled: boolean) => useQuery({
  queryKey: ["admin-shipment-costs", id], enabled, refetchOnMount: "always",
  queryFn: () => fetchAll<ShipmentCost>((a, b) => table("expenses").select("*").eq("shipment_id", id).order("expense_date").order("created_at").order("id").range(a, b)),
});

/** The papers and photos, each with a link that works for an hour. */
export const useShipmentFiles = (id: string) => useQuery({
  queryKey: ["admin-shipment-files", id], refetchOnMount: "always", staleTime: 30 * 60_000,
  queryFn: async () => {
    const { data, error } = await table("shipment_files").select("id, path, name, mime, created_at").eq("shipment_id", id).order("created_at");
    if (error) throw error;
    const files = data as ShipmentFile[];
    if (!files.length) return [];
    const { data: links, error: failed } = await bucket().createSignedUrls(files.map((f) => f.path), 3600);
    if (failed) throw failed;
    return files.map((f) => ({ ...f, url: links.find((l) => l.path === f.path)?.signedUrl ?? null }));
  },
});

/** After any change: orders, stock and expenses show the same. */
export function useRefreshShipments() {
  const cache = useQueryClient();
  return () => Promise.all([
    ...["admin-shipments", "admin-shipment-costs", "admin-shipment-files", "admin-purchasing"].map((key) => cache.invalidateQueries({ queryKey: [key] })),
    // Also while that page is closed: it compares the pieces that arrived with the stock.
    cache.invalidateQueries({ queryKey: ["admin-shipment-costing"], refetchType: "all" }),
  ]);
}

export type ShipmentInput = Pick<Shipment, "cargo_company" | "tracking_number" | "expected_arrival" | "cbm" | "usd_rate" | "cny_rate" | "notes">;

async function call(name: string, args: Record<string, unknown>): Promise<{ data: string | null; error: string | null }> {
  const { data, error } = await (supabase.rpc as any)(name, args);
  return { data: data ?? null, error: error ? text(error) : null };
}
/** `orders` are all supplier orders the shipment carries. Answers with its id. */
export const saveShipment = (s: ShipmentInput, orders: string[], id: string | null) => call("save_shipment", { p_shipment: s, p_orders: orders, p_id: id });
/** A day marks the status, null takes the mark off. */
export const setStep = (id: string, step: StepKey, day: string | null) => call("set_shipment_step", { p_shipment: id, p_step: step, p_day: day });

export async function deleteShipment(id: string, files: Pick<ShipmentFile, "path">[]): Promise<string | null> {
  const { error } = await call("delete_shipment", { p_id: id });
  // The list is gone with the shipment; a file that stays behind can no longer be opened from anywhere.
  if (!error && files.length) await bucket().remove(files.map((f) => f.path));
  return error;
}

export type CostInput = Pick<ShipmentCost, "shipment_id" | "shipment_part" | "currency" | "foreign_amount" | "own_rate" | "amount" | "description"
  | "expense_date" | "payment_method" | "paid_to" | "receipt_url" | "receipt_drive_file_id">;
export async function saveCost(input: CostInput, id: string | null): Promise<string | null> {
  // The database sets the category too.
  const row = { ...input, category: "Stock payment" };
  const { data, error } = await (id ? table("expenses").update(row).eq("id", id) : table("expenses").insert(row)).select("id");
  if (error) return text(error);
  return data?.length ? null : "This expense no longer exists, or you may not change it.";
}

export const MAX_FILE = 15 * 1024 * 1024;
export async function addFile(shipmentId: string, file: File): Promise<string | null> {
  const body = await shrinkImage(file);
  const type = body.type || file.type || "application/octet-stream";
  // Names from China cannot be used as an address, so the file gets its own and the name is kept beside it.
  const ending = body === file ? file.name.match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toLowerCase() : "jpg";
  const path = `${shipmentId}/${crypto.randomUUID()}${ending ? `.${ending}` : ""}`;
  const { error } = await bucket().upload(path, body, { contentType: type });
  if (error) return error.message;
  const saved = await table("shipment_files").insert({ shipment_id: shipmentId, path, name: file.name.slice(-200) || "File", mime: type });
  if (!saved.error) return null;
  await bucket().remove([path]);
  return text(saved.error);
}
export async function removeFile(f: ShipmentFile): Promise<string | null> {
  const { error } = await table("shipment_files").delete().eq("id", f.id);
  if (error) return error.message;
  await bucket().remove([f.path]);
  return null;
}
