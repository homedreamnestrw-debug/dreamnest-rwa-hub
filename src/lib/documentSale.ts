/** An accepted quote or proforma, or an invoice written by hand, becomes a sale. make_document_sale in the database does the writing. */
import { supabase } from "@/integrations/supabase/client";
import type { Doc, DocItem, PickProduct } from "@/lib/documents";

// The generated database types do not know these functions yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

/** What the person chose for one product of the document. Without a product it is new. */
export interface SaleLine { item: DocItem & { id: string }; product_id: string | null; variant_id: string | null; cost: string; inShop: string }

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const kinds = (p: PickProduct) => p.product_variants.filter((v) => v.is_active);

/** A typed name that is already in the products is that product, so nothing is added twice. */
export function startLines(items: DocItem[], products: PickProduct[]): SaleLine[] {
  return items.map((i) => {
    let product_id = i.product_id ?? null, variant_id = i.variant_id ?? null;
    if (!product_id) {
      for (const p of products) {
        const kind = kinds(p).find((v) => same(`${p.name}, ${v.variant_name}`, i.description));
        if (kind || (!kinds(p).length && same(p.name, i.description))) { product_id = p.id; variant_id = kind?.id ?? null; break; }
      }
    }
    return { item: i as SaleLine["item"], product_id, variant_id, cost: "", inShop: "" };
  });
}

export const needsKind = (l: SaleLine, products: PickProduct[]) => !!l.product_id && !l.variant_id && products.some((p) => p.id === l.product_id && kinds(p).length > 0);

/** How many of each line are here, by item id. Two lines of one product share its stock. */
export function hereFor(lines: SaleLine[], stock: Record<string, number>): Record<string, number> {
  const left = { ...stock };
  return Object.fromEntries(lines.map((l) => {
    const key = l.variant_id ?? l.product_id;
    const have = key ? Math.max(0, left[key] ?? 0) : Number(l.inShop || 0);
    const here = Math.min(l.item.quantity, have);
    if (key) left[key] = have - here;
    return [l.item.id, here];
  }));
}

/** What is in stock at one branch, by option id or product id. */
export async function loadBranchStock(location: string, products: string[], variants: string[]): Promise<Record<string, number>> {
  const [p, v] = await Promise.all([
    products.length ? supabase.from("product_stock").select("product_id, quantity").eq("location_id", location).in("product_id", products) : { data: [], error: null },
    variants.length ? supabase.from("variant_stock").select("variant_id, quantity").eq("location_id", location).in("variant_id", variants) : { data: [], error: null },
  ]);
  if (p.error || v.error) throw p.error ?? v.error;
  return Object.fromEntries([...p.data!.map((r) => [r.product_id, r.quantity]), ...v.data!.map((r) => [r.variant_id, r.quantity])]);
}

export interface SaleMade { order_id: string; order_number: number; invoice_id: string; to_give: number }
/** Safe to send again: a document becomes a sale once. */
export async function makeSale(d: Doc, s: { location: string; lines: SaleLine[]; give: boolean; method: string | null; reference: string; due: string | null }): Promise<SaleMade> {
  const { data, error } = await (supabase.rpc as Loose)("make_document_sale", {
    p_id: d.id, p_seen: d.updated_at, p_location: s.location, p_give: s.give, p_method: s.method, p_reference: s.reference || null, p_due: s.due,
    p_lines: s.lines.map((l) => ({ item_id: l.item.id, product_id: l.product_id, variant_id: l.variant_id, cost: l.product_id ? null : Number(l.cost || 0), in_shop: l.product_id ? null : Number(l.inShop || 0) })),
  });
  if (error) throw error;
  return data;
}

export interface GoodsLeft { id: string; name: string; to_give: number }
/** Gives back how many pieces are left. `arrived` adds the pieces that are missing in the stock first. */
export async function handOver(order: string, goods: GoodsLeft[], now: Record<string, number>, arrived: boolean): Promise<number> {
  const { data, error } = await (supabase.rpc as Loose)("hand_over_goods", {
    p_order: order, p_arrived: arrived, p_lines: goods.filter((g) => now[g.id]).map((g) => ({ item_id: g.id, quantity: now[g.id], was: g.to_give })),
  });
  if (error) throw error;
  return data;
}
