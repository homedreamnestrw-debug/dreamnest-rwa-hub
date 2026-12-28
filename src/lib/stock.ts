import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { movementDelta, type Movement } from "@/lib/inventoryLedger";
import { loadTransfers, type StockTransfer } from "@/lib/stockMoves";

// ---------------------------------------------------------------- changing stock

export type StockCause = "delivery" | "customer_return" | "damaged" | "lost" | "used_in_shop" | "count" | "product_form" | "import" | "direct";

/** What a person can pick when stock changes by hand. "count" sets the number found on the shelf. */
export const STOCK_CAUSES: { key: StockCause; label: string; effect: "in" | "out" | "set" }[] = [
  { key: "delivery", label: "Delivery", effect: "in" },
  { key: "customer_return", label: "Customer return", effect: "in" },
  { key: "damaged", label: "Damaged", effect: "out" },
  { key: "lost", label: "Lost", effect: "out" },
  { key: "used_in_shop", label: "Used in shop", effect: "out" },
  { key: "count", label: "Wrong count", effect: "set" },
];

const CAUSE_LABELS: Record<string, string> = {
  ...Object.fromEntries(STOCK_CAUSES.map((c) => [c.key, c.label])),
  count: "Count corrected", product_form: "Product form", import: "Import", direct: "Changed directly",
};

export interface StockChange {
  productId: string;
  variantId?: string | null;
  locationId: string;
  cause: StockCause;
  /** Adds (+) or takes out (-). Give this or `counted`, not both. */
  change?: number;
  /** The number now on the shelf. */
  counted?: number;
  note?: string | null;
}

/** The only way the admin changes stock: the database does the sum and writes the history line. */
export async function changeStock(c: StockChange): Promise<{ quantity: number | null; error: string | null }> {
  // The generated types do not know this function yet.
  const { data, error } = await (supabase.rpc as any)("change_stock", {
    p_product_id: c.productId, p_location_id: c.locationId, p_cause: c.cause, p_variant_id: c.variantId ?? null,
    p_change: c.change ?? null, p_counted: c.counted ?? null, p_note: c.note ?? null,
  });
  if (error?.code === "PGRST202") return { quantity: null, error: "The stock database update has not been run yet." };
  return { quantity: data ?? null, error: error?.message ?? null };
}

/**
 * Saves the stock typed in the product form. Only numbers the person changed are sent, as a
 * difference, so a sale made while the form was open is kept. Without `loaded` the numbers count as they are.
 */
export async function saveFormStock(
  item: { productId: string; variantId?: string | null }, typed: Record<string, number>, loaded?: Record<string, number>,
): Promise<string | null> {
  for (const change of formStockChanges(typed, loaded)) {
    const { error } = await changeStock({ ...item, ...change, cause: "product_form" });
    if (error) return error;
  }
  return null;
}

export function formStockChanges(typed: Record<string, number>, loaded?: Record<string, number>) {
  return Object.entries(typed).flatMap<{ locationId: string; change?: number; counted?: number }>(([locationId, value]) => {
    const quantity = value || 0;
    if (!loaded) return [{ locationId, counted: quantity }];
    const change = quantity - (loaded[locationId] ?? 0);
    return change ? [{ locationId, change }] : [];
  });
}

// ---------------------------------------------------------------- history

export interface StockMove extends Movement { id: string; reason: string | null; cause?: string | null; performed_by: string | null }

/** What happened, in words, for lines written before and after causes existed. */
export function moveLabel(m: Pick<StockMove, "movement_type" | "reason" | "cause" | "previous_stock" | "new_stock" | "quantity"> & Partial<StockMove>): string {
  if (m.cause) return CAUSE_LABELS[m.cause] ?? m.cause;
  switch (m.movement_type) {
    case "sale": return m.reason?.startsWith("Sale, order") ? m.reason : "Sale";
    case "restock": return "Restock";
    case "return": return "Return";
    // Confirmed moves say in their own words what happened to them.
    case "transfer": return m.reason && /^(Sent to|Arrived from|Did not arrive in|Move cancelled)/.test(m.reason) ? m.reason : movementDelta(m as Movement) < 0 ? "Moved to another branch" : "Moved from another branch";
    default: return "Adjustment";
  }
}

/** The note, unless the label already says it. */
export function moveNote(m: Parameters<typeof moveLabel>[0]): string | null {
  if (!m.reason || m.reason === moveLabel(m)) return null;
  if (/^(Order item created|Payment approved|Transfer (in|out)|Variant transfer (in|out))/.test(m.reason)) return null;
  return m.reason;
}

// ---------------------------------------------------------------- the stock list

export type StockStatus = "good" | "not_selling" | "empty_main" | "low" | "sold_out" | "inactive";
export const STATUS_LABELS: Record<Exclude<StockStatus, "empty_main">, string> = {
  good: "Good", not_selling: "Not selling", low: "Low", sold_out: "Sold out", inactive: "Not active",
};

export interface StockBranch { id: string; name: string }
export interface StockProduct {
  id: string; name: string; sku: string | null; is_active: boolean; low_stock_threshold: number; created_at: string;
  images: string[] | null; hidden_images?: string[] | null; category_id?: string | null;
}
export interface StockOption { id: string; product_id: string; variant_name: string; sku: string | null }

/** One size or colour, or a product without options. */
export interface StockLine {
  key: string; product: StockProduct; option: StockOption | null;
  /** Quantity by branch id. */
  at: Record<string, number>;
  total: number; sold30: number; daysLeft: number | null; status: StockStatus;
  /** Pieces between two branches: gone from one, not yet confirmed in the other. */
  moving: number;
}
export interface StockGroup { product: StockProduct; lines: StockLine[]; total: number; sold30: number; at: Record<string, number> }

export interface StockData {
  products: StockProduct[]; options: StockOption[]; branches: StockBranch[];
  productStock: { product_id: string; location_id: string; quantity: number }[];
  optionStock: { variant_id: string; location_id: string; quantity: number }[];
  /** Sales and returns of the last 30 days. */
  moves: Movement[];
  /** Moves between branches that nobody has confirmed yet. */
  transfers?: StockTransfer[];
}

const DAY = 86_400_000;

/** `main` is the branch customers walk into: stock that is only elsewhere is worth bringing over. */
export function buildStockGroups(d: StockData, main: string | null, now = Date.now()): StockGroup[] {
  const open = new Set(d.branches.map((b) => b.id));
  const at = new Map<string, Record<string, number>>();
  const put = (key: string, loc: string, q: number) => {
    if (!open.has(loc)) return;
    const row = at.get(key) ?? {};
    row[loc] = (row[loc] ?? 0) + q;
    at.set(key, row);
  };
  d.productStock.forEach((s) => put(s.product_id, s.location_id, s.quantity));
  d.optionStock.forEach((s) => put(s.variant_id, s.location_id, s.quantity));

  const sold = new Map<string, number>();
  d.moves.forEach((m) => {
    const key = m.variant_id ?? m.product_id;
    if (key && (m.movement_type === "sale" || m.movement_type === "return")) sold.set(key, (sold.get(key) ?? 0) - movementDelta(m));
  });

  const moving = new Map<string, number>();
  d.transfers?.forEach((t) => t.stock_transfer_lines.forEach((l) => {
    const key = l.variant_id ?? l.product_id;
    moving.set(key, (moving.get(key) ?? 0) + l.quantity);
  }));

  const options = new Map<string, StockOption[]>();
  d.options.forEach((o) => options.set(o.product_id, [...(options.get(o.product_id) ?? []), o]));

  return d.products.map((product) => {
    const age = Math.max(1, Math.min(30, Math.floor((now - new Date(product.created_at).getTime()) / DAY)));
    const line = (option: StockOption | null): StockLine => {
      const key = option?.id ?? product.id;
      const here = at.get(key) ?? {};
      const total = Object.values(here).reduce((a, b) => a + b, 0);
      const sold30 = Math.max(0, sold.get(key) ?? 0);
      const status: StockStatus = !product.is_active ? "inactive"
        : total <= 0 ? "sold_out"
        : total <= product.low_stock_threshold ? "low"
        : main && d.branches.length > 1 && (here[main] ?? 0) <= 0 ? "empty_main"
        : sold30 === 0 && age >= 30 ? "not_selling" : "good";
      return { key, product, option, at: here, total, sold30, moving: moving.get(key) ?? 0, daysLeft: sold30 > 0 && total > 0 ? Math.round(total / (sold30 / age)) : null, status };
    };
    const own = options.get(product.id);
    const lines = own?.length ? own.map(line) : [line(null)];
    const sum: Record<string, number> = {};
    lines.forEach((l) => Object.entries(l.at).forEach(([loc, q]) => { sum[loc] = (sum[loc] ?? 0) + q; }));
    return { product, lines, at: sum, total: lines.reduce((s, l) => s + l.total, 0), sold30: lines.reduce((s, l) => s + l.sold30, 0) };
  });
}

export const statusCount = (groups: StockGroup[], status: StockStatus) =>
  groups.reduce((n, g) => n + g.lines.filter((l) => l.status === status).length, 0);

/** The groups that match, each with only its matching options. */
export function filterGroups(groups: StockGroup[], search: string, statuses: ReadonlySet<StockStatus>): StockGroup[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return groups.flatMap((g) => {
    const lines = g.lines.filter((l) => {
      if (statuses.size && !statuses.has(l.status)) return false;
      const text = [g.product.name, g.product.sku, l.option?.variant_name, l.option?.sku].filter(Boolean).join(" ").toLowerCase();
      return words.every((w) => text.includes(w));
    });
    return lines.length ? [{ ...g, lines }] : [];
  });
}

/** "3 options, 1 sold out, 1 low" */
export function groupSummary(g: StockGroup): string {
  const n = (s: StockStatus) => g.lines.filter((l) => l.status === s).length;
  return [`${g.lines.length} option${g.lines.length === 1 ? "" : "s"}`, n("sold_out") && `${n("sold_out")} sold out`, n("low") && `${n("low")} low`].filter(Boolean).join(", ");
}

// ---------------------------------------------------------------- loading

/** Every stock row of the open products and options, however many there are. */
export const loadProductStock = () =>
  fetchAll<{ product_id: string; location_id: string; quantity: number }>((a, b) =>
    supabase.from("product_stock").select("product_id, location_id, quantity").order("id").range(a, b));
export const loadOptionStock = () =>
  fetchAll<{ variant_id: string; location_id: string; quantity: number }>((a, b) =>
    supabase.from("variant_stock").select("variant_id, location_id, quantity").order("id").range(a, b));
export const loadOptions = () =>
  fetchAll<StockOption>((a, b) =>
    supabase.from("product_variants").select("id, product_id, variant_name, sku").eq("is_active", true).order("id").range(a, b));

/** The cache entry of the stock list. */
export const STOCK_QUERY = ["admin-stock"];

export async function loadStock(): Promise<StockData> {
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const [products, options, branches, productStock, optionStock, moves, transfers] = await Promise.all([
    fetchAll<StockProduct>((a, b) => supabase.from("products")
      .select("id, name, sku, is_active, low_stock_threshold, created_at, images, hidden_images, category_id").order("name").order("id").range(a, b)),
    loadOptions(),
    supabase.from("stock_locations").select("id, name").eq("is_active", true).order("created_at"),
    loadProductStock(),
    loadOptionStock(),
    fetchAll<Movement>((a, b) => supabase.from("stock_movements")
      .select("product_id, variant_id, location_id, movement_type, quantity, previous_stock, new_stock, created_at")
      .in("movement_type", ["sale", "return"]).gte("created_at", since).order("created_at").order("id").range(a, b)),
    loadTransfers(),
  ]);
  if (branches.error) throw branches.error;
  return { products, options, branches: branches.data ?? [], productStock, optionStock, moves, transfers };
}
