import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { adminProducts } from "@/lib/adminProducts";
import { shrinkImage } from "@/lib/googleDrive";
import { guessCategory, matchCategoryName } from "@/lib/productDetails";
import type { SupplierOrder } from "@/lib/purchasing";
import { parseDecimal, type Currency } from "@/lib/shipments";
import type { StockLine } from "@/lib/stock";

/** One line of a supplier's list, as it was read. Null where the list does not say it. */
export interface ReadLine {
  /** Row in the sheet, to find its picture. */
  row: number | null;
  /** Who sells it, when the list says so. */
  supplier: string | null;
  code: string | null; supplierName: string | null; name: string | null; size: string | null; color: string | null;
  quantity: number | null; price: number | null;
  /** Of one piece. */
  cbm: number | null;
  /** Of all pieces, when their number is not known yet: a cargo receipt only counts packages. */
  cbmTotal: number | null; category: string | null;
}
export interface ReadList { currency: Currency | null; lines: ReadLine[] }

export interface Photo { id: string; file: File; preview: string; /** Address after the upload. */ url?: string }
/** A line on the screen, before it is saved. */
export interface ListLine {
  id: string;
  /** The seller's name. Empty when it is not known. */
  supplier: string;
  code: string; supplierName: string; name: string; size: string; color: string; quantity: number | null; price: number | null; cbm: number | null;
  /** Of the whole line: gives the CBM of one once the pieces are typed. */
  cbmTotal: number | null;
  category: string;
  /** Product or option the shop has already, by stock line. Null is a new product. */
  match: string | null;
  /** A product with nearly the same name, until somebody decides. */
  maybe: string | null;
  photos: Photo[];
}

// ---------------------------------------------------------------- reading

const text = (v: unknown, max = 200) => (typeof v === "string" || typeof v === "number") && String(v).trim() ? String(v).trim().replace(/\s+/g, " ").slice(0, max) : null;
const number = (v: unknown, max: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseDecimal(v.replace(/[^\d.,]/g, "")) : null;
  return n !== null && Number.isFinite(n) && n > 0 && n <= max ? n : null;
};
const count = (v: unknown) => { const n = number(v, 100_000); return n !== null && Number.isInteger(n) ? n : null; };
/** Six decimals are a cubic centimetre. */
const volume = (n: number | null) => (n !== null && n > 0 && n <= 20 ? Math.round(n * 1e6) / 1e6 || null : null);

/** Volume of the whole line. */
function totalVolume(raw: Record<string, unknown>): number | null {
  const cartons = count(raw.cartons), carton = number(raw.cbm_carton, 100);
  return number(raw.cbm_total, 1000) ?? (cartons && carton ? cartons * carton : null);
}
export const shareVolume = (total: number | null, quantity: number | null) => (total && quantity ? volume(total / quantity) : null);

/** Volume of one piece, from what a packing list gives: of the piece, the carton or the whole line. */
export function pieceVolume(raw: Record<string, unknown>, quantity: number | null): number | null {
  const one = number(raw.cbm_piece, 20);
  if (one) return volume(one);
  const cartons = count(raw.cartons);
  const inCarton = count(raw.pieces_per_carton) ?? (quantity && cartons && quantity % cartons === 0 ? quantity / cartons : null);
  const sides = Array.isArray(raw.carton_size_cm) ? raw.carton_size_cm.map((x) => number(x, 1000)) : [];
  const carton = number(raw.cbm_carton, 100) ?? (sides.length === 3 && sides.every(Boolean) ? sides.reduce<number>((a, b) => a * b!, 1) / 1e6 : null);
  if (carton && inCarton) return volume(carton / inCarton);
  return shareVolume(totalVolume(raw), quantity);
}

/** Keeps only what can be right in the answer of the AI. The person checks the rest. */
export function checkList(raw: unknown): ReadList {
  const list = (raw ?? {}) as { currency?: unknown; supplier?: unknown; items?: unknown };
  const currency = String(list.currency ?? "").trim().toUpperCase();
  const items = Array.isArray(list.items) ? list.items.slice(0, 300) : [];
  return {
    currency: currency === "RMB" ? "CNY" : (["CNY", "USD", "RWF"] as const).find((c) => c === currency) ?? null,
    lines: items.flatMap((x): ReadLine[] => {
      if (!x || typeof x !== "object") return [];
      const i = x as Record<string, unknown>;
      const quantity = count(i.quantity), cbm = pieceVolume(i, quantity);
      const line = {
        row: count(i.row), supplier: text(i.supplier) ?? text(list.supplier), code: text(i.code, 80), supplierName: text(i.supplier_name), name: text(i.name), size: text(i.size, 60), color: text(i.color, 60),
        quantity, price: number(i.unit_price, 1e8), cbm, cbmTotal: cbm ? null : totalVolume(i), category: text(i.category, 80),
      };
      return line.name || line.supplierName || line.code ? [line] : [];
    }),
  };
}

/** Columns of the empty list. The other names are those suppliers often use. */
export const COLUMNS = [
  { key: "supplier", title: "Supplier", like: /^(supplier( name)?|vendor|factory|供应商|供货商|厂家|工厂)$/i },
  { key: "name", title: "Product name", like: /^(product( name)?|name|item( name)?|description( of goods)?)$/i },
  { key: "supplierName", title: "Name on the supplier's invoice", like: /supplier'?s? (invoice|name)|chinese name|^(品名|名称|产品名称|商品名称|产品|货品|货物名称)$/i },
  { key: "code", title: "Code", like: /^(code|item (no|code|number)\.?|model( no\.?)?|sku|货号|型号|款号|编号)$/i },
  { key: "size", title: "Size", like: /^(size|尺寸|尺码|规格)$/i },
  { key: "color", title: "Colour", like: /^(colou?r|颜色|花色)$/i },
  { key: "category", title: "Category", like: /^category$/i },
  { key: "quantity", title: "Pieces", like: /^(pieces|quantity|qty|pcs|数量|总数量|件数)( ?\(.*\))?$/i },
  { key: "price", title: "Price of one", like: /^(price( of one)?|unit price|单价|价格)( ?[(（].*[)）])?$/i },
  { key: "cbm", title: "CBM of one", like: /^(cbm of one( piece)?|单件体积)$/i },
  { key: "cbmTotal", title: "CBM in total", like: /^(cbm in total|total cbm|总体积|总方数)$/i },
] as const;
type Column = (typeof COLUMNS)[number]["key"];

/** Reads a sheet whose columns have names we know. Null when they do not, or a name or number of pieces has no column. */
export function readTable(cells: string[][]): ReadList | null {
  const at = cells.slice(0, 20).findIndex((row) => findColumns(row).quantity !== undefined && (findColumns(row).name ?? findColumns(row).supplierName) !== undefined);
  if (at < 0) return null;
  const col = findColumns(cells[at]);
  const head = cells[at].join(" ");
  const lines = cells.slice(at + 1).flatMap((row, i): ReadLine[] => {
    const cell = (k: Column) => (col[k] === undefined ? null : text(row[col[k]!]));
    const quantity = count(cell("quantity")), cbm = volume(number(cell("cbm"), 20)), total = number(cell("cbmTotal"), 1000);
    const line = {
      row: at + i + 2, supplier: cell("supplier"), name: cell("name"), supplierName: cell("supplierName"), code: cell("code"), size: cell("size"), color: cell("color"), category: cell("category"),
      quantity, price: number(cell("price"), 1e8), cbm: cbm ?? shareVolume(total, quantity), cbmTotal: cbm || quantity ? null : total,
    };
    const name = line.name ?? line.supplierName;
    return name && !/^(sub)?total|^(合计|总计|小计)/i.test(name) && (line.quantity || line.price || line.code || isOurList([cells[at]])) ? [line] : [];
  });
  return lines.length ? { currency: /rmb|cny|¥|￥|元/i.test(head) ? "CNY" : /usd|\$/i.test(head) ? "USD" : null, lines: lines.slice(0, 300) } : null;
}
function findColumns(row: string[]): Partial<Record<Column, number>> {
  const out: Partial<Record<Column, number>> = {};
  row.forEach((cell, i) => {
    const c = COLUMNS.find((x) => x.title.toLowerCase() === cell.trim().toLowerCase() || x.like.test(cell.trim()));
    if (c && out[c.key] === undefined) out[c.key] = i;
  });
  return out;
}
/** Our own empty list: nothing in it needs the AI. The first lists had no supplier and no total CBM. */
export const isOurList = (cells: string[][]) => cells.slice(0, 20).some((row) => COLUMNS.every((c) => c.key === "cbmTotal" || c.key === "supplier" || row.some((x) => x.trim() === c.title)));

/** "12|品名|数量": the AI gives the numbers back, so pictures find their line. */
export const tableText = (cells: string[][]) => cells.map((row, i) => (row.some((c) => c.trim()) ? `${i + 1}|${row.map((c) => c.replace(/\s+/g, " ").trim()).join("|").replace(/\|+$/, "")}` : "")).filter(Boolean).join("\n");

export const NOT_READING = "The automatic reader for lists is not switched on yet. Until then, fill in our empty Excel list and choose it here.";
/** Asks the AI to read one photo, one page or a text. It writes supplier names in English, and uses the names the shop has already. */
export async function askReader(input: { image: string } | { text: string }, categories: string[], suppliers: string[]): Promise<ReadList> {
  const { data, error } = await supabase.functions.invoke("gemini-generate", { body: { mode: "supplier_list", categories, suppliers, ...input } });
  if (error) {
    const answer = (error as { context?: Response }).context;
    const said = await answer?.json?.().catch(() => null) as { error?: string } | null;
    // The version before this update does not know the mode, and refuses stock managers.
    if (said?.error === "Invalid mode" || answer?.status === 403) throw new Error(NOT_READING);
    throw new Error(said?.error ?? "The list could not be read. Check the internet and try again.");
  }
  return checkList(data?.list);
}

// ---------------------------------------------------------------- matching

const plain = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const wordsOf = (s: string) => new Set(plain(s).split(" ").filter((w) => w.length > 2 || /[^a-z0-9]/.test(w)).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w)));
export const optionName = (l: Pick<ListLine, "size" | "color">) => [l.size.trim(), l.color.trim()].filter(Boolean).join(" / ");
/** The name kept with the order: what the supplier's invoice says. */
export const invoiceName = (l: Pick<ListLine, "code" | "supplierName">) => {
  const [code, name] = [l.code.trim(), l.supplierName.trim()];
  return code && !name.includes(code) ? `${code} ${name}`.trim() : name;
};

/**
 * Finds the product the shop has already. The invoice name of an earlier order, the shop's name or its code are certain;
 * a name that looks alike is only a question. A product with sizes also needs the size: without it the person chooses.
 */
export function findProduct(l: Pick<ListLine, "code" | "supplierName" | "name" | "size" | "color">, stock: StockLine[], orders: SupplierOrder[]): { match: string | null; maybe: string | null } {
  const option = plain(optionName(l));
  const pick = (lines: StockLine[]): string | null => {
    if (lines.length === 1 && (!lines[0].option || !option || plain(lines[0].option.variant_name) === option)) return lines[0].key;
    const wanted = option.split(" ").sort().join(" ");
    return (option && lines.find((s) => s.option && plain(s.option.variant_name).split(" ").sort().join(" ") === wanted)?.key) || null;
  };
  const known = new Set([invoiceName(l), l.supplierName].map(plain).filter(Boolean));
  if (known.size) {
    const used = orders.flatMap((o) => o.purchase_order_items).filter((i) => i.supplier_name && known.has(plain(i.supplier_name)));
    const lines = stock.filter((s) => used.some((i) => i.product_id === s.product.id));
    if (new Set(lines.map((s) => s.product.id)).size === 1) {
      const key = pick(lines);
      return key ? { match: key, maybe: null } : { match: null, maybe: lines[0].key };
    }
  }
  const same = stock.filter((s) => (l.code && s.product.sku && plain(s.product.sku) === plain(l.code)) || (l.name && plain(s.product.name) === plain(l.name)));
  if (new Set(same.map((s) => s.product.id)).size === 1) {
    const key = pick(same);
    return key ? { match: key, maybe: null } : { match: null, maybe: same[0].key };
  }
  const mine = wordsOf(l.name);
  let best: { key: string; score: number } | null = null;
  if (mine.size) for (const s of stock) {
    const theirs = wordsOf(s.product.name);
    const both = [...mine].filter((w) => theirs.has(w)).length;
    const score = (2 * both) / (mine.size + theirs.size);
    if (score >= 0.66 && score > (best?.score ?? 0)) best = { key: s.key, score };
  }
  return { match: null, maybe: best?.key ?? null };
}

export function toListLine(r: ReadLine, stock: StockLine[], orders: SupplierOrder[], categories: { id: string; name: string }[], photos: Photo[] = []): ListLine {
  const line = {
    supplier: r.supplier ?? "", code: r.code ?? "", supplierName: r.supplierName ?? "", name: r.name ?? "", size: r.size ?? "", color: r.color ?? "",
    quantity: r.quantity, price: r.price, cbm: r.cbm, cbmTotal: r.cbmTotal,
  };
  return {
    ...line, id: crypto.randomUUID(), photos, ...findProduct(line, stock, orders),
    category: matchCategoryName(r.category, categories) ?? guessCategory({ title: line.name, description: "", key_features: [], whats_included: [] }, categories) ?? "",
  };
}

/** What is still wrong with a line. Empty when it can be saved. */
export function lineProblems(l: ListLine, all: ListLine[]): string[] {
  const out: string[] = [];
  if (l.maybe) out.push("Say if this is a product you have");
  if (!l.match && !l.maybe) {
    if (!l.name.trim()) out.push("Write the shop name");
    if (!l.category) out.push("Choose the category");
    const same = all.filter((x) => !x.match && !x.maybe && plain(x.name) && plain(x.name) === plain(l.name));
    if (same.length > 1) {
      if (same.some((x) => !!x.size.trim() !== !!l.size.trim() || !!x.color.trim() !== !!l.color.trim()) || !optionName(l)) out.push("Write the size or colour of each one with this name");
      else if (same.some((x) => x !== l && plain(optionName(x)) === plain(optionName(l)))) out.push("This is in the list twice");
    }
  }
  if (!l.quantity) out.push("Write the pieces");
  if (l.price === null || l.price <= 0) out.push("Price is missing");
  return out;
}

/** The new line a photo belongs to, by the name of its file: the code, the shop's name or the supplier's. "Bath towel 2.jpg" is a second photo. */
export function lineForPhoto(fileName: string, lines: ListLine[]): string | null {
  const file = plain(fileName.replace(/\.[a-z0-9]+$/i, ""));
  if (!file) return null;
  const names = lines.filter((l) => !l.match).flatMap((l) =>
    [l.code, l.supplierName, l.name, `${l.name} ${optionName(l)}`, `${l.name} ${l.color}`, `${l.supplierName} ${l.color}`].map(plain).filter((n) => n.length > 1).map((n) => ({ id: l.id, n })));
  const score = (n: string) => (file === n ? 1000 : file.startsWith(`${n} `) || file.endsWith(` ${n}`) || file.includes(` ${n} `) || (/[^\p{ASCII}]/u.test(n) && file.includes(n)) ? n.length : 0);
  let best: { id: string; score: number } | null = null;
  names.forEach((x) => { const s = score(x.n); if (s > (best?.score ?? 0)) best = { id: x.id, score: s }; });
  return (best as { id: string } | null)?.id ?? null;
}

// ---------------------------------------------------------------- database

type Failure = { code?: string; message: string };
const missing = (code?: string) => ["PGRST205", "42P01", "PGRST202"].includes(code ?? "");
const NOT_READY = "The database update for new products has not been run yet.";
const NO_SUPPLIERS = "The database update for lists with several suppliers has not been run yet.";

const bucket = () => supabase.storage.from("product-images");
/** Puts the photos online. One that is there already is not sent again. */
export async function uploadPhotos(photos: Photo[], done?: () => void): Promise<string | null> {
  for (const p of photos) {
    if (!p.url) {
      const body = await shrinkImage(p.file);
      const type = body.type || "image/jpeg";
      const path = `${crypto.randomUUID()}.${/png|webp|gif/.exec(type)?.[0] ?? "jpg"}`;
      const { error } = await bucket().upload(path, body, { contentType: type });
      if (error) return `${p.file.name}: ${error.message}`;
      p.url = bucket().getPublicUrl(path).data.publicUrl;
    }
    done?.();
  }
  return null;
}

/** Case and spaces make no other supplier. The database compares names in the same way. */
const sameName = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
export const findSupplier = <T extends { name: string }>(name: string, suppliers: T[]) => suppliers.find((s) => sameName(s.name) === sameName(name)) ?? null;
/** The orders a list becomes: one for each supplier, and one for what has none. */
export function ordersOf<T extends { name: string }>(lines: ListLine[], suppliers: T[]) {
  const out = new Map<string, { name: string | null; isNew: boolean; lines: number }>();
  lines.forEach((l) => {
    const key = sameName(l.supplier), known = findSupplier(l.supplier, suppliers);
    const order = out.get(key) ?? { name: known?.name ?? (l.supplier.trim() || null), isNew: !!key && !known, lines: 0 };
    order.lines++;
    out.set(key, order);
  });
  return [...out.values()];
}

export async function saveList(input: { shipmentId: string; currency: Currency; rate: number | null; lines: ListLine[]; stock: StockLine[] }): Promise<string | null> {
  const lines = input.lines.map((l) => {
    const known = input.stock.find((s) => s.key === l.match);
    const attributes = Object.fromEntries([["Size", l.size.trim()], ["Color", l.color.trim()]].filter(([, v]) => v));
    return {
      ...(known ? { product_id: known.product.id, variant_id: known.option?.id ?? null }
        : { name: l.name, category_id: l.category, images: l.photos.flatMap((p) => p.url ?? []), ...(optionName(l) && { variant_name: optionName(l), attributes }) }),
      supplier: l.supplier.trim() || null, supplier_name: invoiceName(l) || null, quantity: l.quantity, cbm: l.cbm,
      ...(input.currency === "RWF" ? { unit_cost: Math.round(l.price ?? 0) } : { unit_price: l.price }),
    };
  });
  // The generated types do not know this function yet.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase.rpc as any)("add_shipment_list", { p_shipment: input.shipmentId, p_supplier: null, p_lines: lines, p_currency: input.currency, p_rate: input.rate });
  // The version before this update wants one supplier for the whole list.
  return error ? (missing(error.code) ? NOT_READY : error.message === "Choose the supplier" ? NO_SUPPLIERS : error.message) : null;
}

/** A product that is hidden until its shipment is approved. */
export interface NewProduct {
  id: string; name: string; slug: string; sku: string | null; description: string | null; category_id: string | null; images: string[] | null; hidden_images: string[] | null;
  key_features: string[] | null; whats_included: string[] | null; is_active: boolean;
}
/** Empty while the database update has not been run. */
export const useNewProducts = (shipmentId: string) => useQuery({
  queryKey: ["admin-new-products", shipmentId], refetchOnMount: "always",
  queryFn: async (): Promise<NewProduct[]> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase.from as any)("pending_products").select("product_id").eq("shipment_id", shipmentId).is("live_at", null);
    if (error) { if (missing((error as Failure).code)) return []; throw error; }
    const ids = (data as { product_id: string }[]).map((x) => x.product_id);
    if (!ids.length) return [];
    const found = await adminProducts("id, name, slug, sku, description, category_id, images, hidden_images, key_features, whats_included, is_active").in("id", ids).order("name");
    if (found.error) throw found.error;
    // Somebody may have switched one on by hand.
    return (found.data as unknown as NewProduct[]).filter((p) => !p.is_active);
  },
});

/** What makes a product ready for the shop. Its price comes with the approval. */
export const stillToDo = (p: Pick<NewProduct, "images" | "hidden_images" | "description" | "category_id">) => [
  !p.category_id && "category", !(p.images ?? []).some((i) => !p.hidden_images?.includes(i)) && "photo", !p.description?.trim() && "description",
].filter((x): x is string => !!x);

export async function saveNewProduct(p: NewProduct): Promise<string | null> {
  const { id, name, slug, category_id, description, images, hidden_images, key_features, whats_included } = p;
  const row = { name: name.trim(), slug, category_id, description, images: images ?? [], hidden_images: hidden_images ?? [], key_features: key_features ?? [], whats_included: whats_included ?? [] };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase.from as any)("products").update(row).eq("id", id).select("id");
  if (error) return error.code === "23505" ? "Another product has this name already." : error.message;
  return data?.length ? null : "This product no longer exists, or you may not change it.";
}
