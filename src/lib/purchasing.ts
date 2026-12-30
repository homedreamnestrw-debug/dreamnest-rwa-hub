import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { adminProducts, adminVariants } from "@/lib/adminProducts";
import { fetchAll } from "@/lib/fetchAll";
import { buildStockGroups, loadStock, STOCK_QUERY, type StockData, type StockLine } from "@/lib/stock";

export type Supplier = Pick<Tables<"suppliers">, "id" | "name" | "phone" | "contact_person">;
export type OrderItem = Pick<Tables<"purchase_order_items">, "id" | "product_id" | "variant_id" | "quantity" | "unit_cost" | "total"> & {
  received_quantity: number;
  /** In the currency of the order. Empty for RWF. */
  unit_price?: number | null;
  /** What the supplier calls it on the invoice. */
  supplier_name?: string | null;
  products: { name: string; images: string[] | null; hidden_images: string[] | null } | null;
  product_variants: { variant_name: string } | null;
};
/** Currency, rate and shipment come with a later database update. */
export type SupplierOrder = Omit<Tables<"purchase_orders">, "currency" | "exchange_rate" | "shipment_id"> & {
  currency?: string; exchange_rate?: number | null; shipment_id?: string | null; suppliers: Supplier | null; purchase_order_items: OrderItem[];
};

export interface Purchasing {
  stock: StockData;
  suppliers: Supplier[];
  orders: SupplierOrder[];
  /** Cost by option id or product id. */
  costs: Record<string, number>;
  supplierOf: Record<string, string | null>;
}

// ---------------------------------------------------------------- orders

export const isOpen = (o: Pick<SupplierOrder, "status">) => o.status === "draft" || o.status === "sent";
export const missing = (i: Pick<OrderItem, "quantity" | "received_quantity">) => Math.max(0, i.quantity - i.received_quantity);
export const hasArrivals = (o: Pick<SupplierOrder, "purchase_order_items">) => o.purchase_order_items.some((i) => i.received_quantity > 0);
/** Goods from an uploaded list may come from a supplier nobody wrote down. */
export const supplierOf = (o: Pick<SupplierOrder, "suppliers">) => o.suppliers?.name ?? "No supplier yet";
/** Chinese invoice names are kept, to know the product again and for the message to the supplier, but the shop does not want to see them. */
export const isChinese = (name: string | null | undefined) => /\p{Script=Han}/u.test(name ?? "");
export const itemName = (i: Pick<OrderItem, "products" | "product_variants">) =>
  [i.products?.name ?? "Deleted product", i.product_variants?.variant_name].filter(Boolean).join(", ");

export function orderStatus(o: Pick<SupplierOrder, "status" | "purchase_order_items">): string {
  if (o.status === "cancelled") return "Cancelled";
  // Orders closed before deliveries were counted have no arrivals at all; nothing is known to be missing there.
  if (o.status === "received") return hasArrivals(o) && o.purchase_order_items.some(missing) ? "Received, part missing" : "Received";
  if (hasArrivals(o)) return "Part arrived";
  return o.status === "draft" ? "Not sent yet" : "On the way";
}

/** Digits for a WhatsApp link. Rwandan numbers may be written 078..., 78... or +250 78...; null when there is no usable number. */
export function whatsAppNumber(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "").replace(/^00/, "");
  if (/^07\d{8}$/.test(digits)) return `25${digits}`;
  if (/^7\d{8}$/.test(digits)) return `250${digits}`;
  return digits.length >= 10 && !digits.startsWith("0") ? digits : null;
}

/** What the supplier gets. No prices: those are ours to compare with the answer. */
export function orderMessage(o: Pick<SupplierOrder, "po_number" | "suppliers" | "purchase_order_items">): string {
  const lines = o.purchase_order_items.filter(missing).map((i) => `• ${itemName(i)}${i.supplier_name ? ` (${i.supplier_name})` : ""} × ${missing(i)}`);
  return [
    `Hello${o.suppliers?.contact_person ? ` ${o.suppliers.contact_person}` : ""},`, "",
    `${hasArrivals(o) ? "These pieces of our order are still missing" : "DreamNest would like to order"} (${o.po_number}):`, ...lines, "",
    hasArrivals(o) ? "When can you deliver them?" : "Please confirm the price and the delivery date.",
  ].join("\n");
}
export const orderMessageUrl = (o: Parameters<typeof orderMessage>[0]) =>
  `https://wa.me/${whatsAppNumber(o.suppliers?.phone) ?? ""}?text=${encodeURIComponent(orderMessage(o))}`;

// ---------------------------------------------------------------- what to order

export interface OrderLine { line: StockLine; onTheWay: number; suggested: number; cost: number; supplierId: string | null }

const DAY = 86_400_000;

/** How many pieces cover the coming `days` at the pace of the last 30, less what is here and on the way. */
export function suggestOrder(l: Pick<StockLine, "sold30" | "total">, createdAt: string, onTheWay: number, days: number, now = Date.now()): number {
  // A product of a few days old would otherwise be ordered on the pace of its first day.
  const age = Math.max(7, Math.min(30, Math.floor((now - new Date(createdAt).getTime()) / DAY)));
  return Math.max(0, Math.ceil((l.sold30 * days) / age - Math.max(0, l.total) - onTheWay));
}

/** Every active product or option, with what to order of it. */
export function orderPlan(d: Purchasing, days: number, now = Date.now()): OrderLine[] {
  const coming = new Map<string, number>();
  d.orders.filter(isOpen).forEach((o) => o.purchase_order_items.forEach((i) => {
    const key = i.variant_id ?? i.product_id;
    if (key) coming.set(key, (coming.get(key) ?? 0) + missing(i));
  }));
  return buildStockGroups(d.stock, null, now).filter((g) => g.product.is_active).flatMap((g) => g.lines.map((line) => {
    const onTheWay = (coming.get(line.key) ?? 0) + line.moving;
    return {
      line, onTheWay, suggested: suggestOrder(line, g.product.created_at, onTheWay, days, now),
      cost: costOf(d, line), supplierId: d.supplierOf[g.product.id] ?? null,
    };
  }));
}

/** What the supplier asks for one piece, as a start for a new order. */
export function costOf(d: Pick<Purchasing, "costs" | "orders">, l: Pick<StockLine, "key" | "product">): number {
  // The cost price of goods from a shipment holds transport and taxes too, so the last order says what was paid for them.
  const last = d.orders.find((o) => o.shipment_id && o.status === "received" && o.purchase_order_items.some((i) => (i.variant_id ?? i.product_id) === l.key));
  return last?.purchase_order_items.find((i) => (i.variant_id ?? i.product_id) === l.key)?.unit_cost ?? d.costs[l.key] ?? d.costs[l.product.id] ?? 0;
}

// ---------------------------------------------------------------- database

const PURCHASING_QUERY = ["admin-purchasing"];
const NOT_READY = "The database update for orders and deliveries has not been run yet.";
/** Unknown function, column of the products function, or column in a query. */
const notReady = (code?: string) => code === "PGRST202" || code === "42703" || code === "PGRST204";

async function loadPurchasing(): Promise<Purchasing> {
  const [stock, products, options, suppliers, orders] = await Promise.all([
    loadStock(),
    // The generated types do not know supplier_id and received_quantity yet.
    fetchAll<{ id: string; cost_price: number | null; supplier_id: string | null }>((a, b) =>
      adminProducts("id, cost_price, supplier_id" as "id, cost_price").order("id").range(a, b)),
    fetchAll<{ id: string; cost_price: number | null }>((a, b) => adminVariants("id, cost_price", (q) => q.order("id").range(a, b))),
    fetchAll<Supplier>((a, b) => supabase.from("suppliers").select("id, name, phone, contact_person").order("name").order("id").range(a, b)),
    fetchAll<SupplierOrder>((a, b) => supabase.from("purchase_orders")
      .select("*, suppliers(id, name, phone, contact_person), purchase_order_items(*, products(name, images, hidden_images), product_variants(variant_name))" as "*")
      .order("created_at", { ascending: false }).order("id").range(a, b)),
  ]);
  const costs: Record<string, number> = {};
  [...products, ...options].forEach((p) => { if (p.cost_price != null) costs[p.id] = p.cost_price; });
  return { stock, suppliers, orders, costs, supplierOf: Object.fromEntries(products.map((p) => [p.id, p.supplier_id])) };
}

export function usePurchasing() {
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: PURCHASING_QUERY, queryFn: loadPurchasing, refetchOnMount: "always",
    retry: (count, e) => !notReady((e as { code?: string }).code) && count < 2,
  });
  return {
    ...query,
    problem: !query.error ? null : notReady((query.error as { code?: string }).code) ? NOT_READY : "The orders could not be loaded.",
    /** After any change here: the stock list shows the same numbers. */
    refresh: () => Promise.all([cache.invalidateQueries({ queryKey: PURCHASING_QUERY }), cache.invalidateQueries({ queryKey: STOCK_QUERY })]),
  };
}

type Answer<T> = { data: T | null; error: string | null };
async function call<T>(name: string, args: Record<string, unknown>): Promise<Answer<T>> {
  const { data, error } = await (supabase.rpc as any)(name, args);
  return { data: data ?? null, error: error ? (notReady(error.code) ? NOT_READY : error.message) : null };
}

export interface OrderDraft {
  id?: string; supplierId: string | null; vat: boolean; expected: string | null; notes: string | null;
  /** `unit_price` for an order in USD or RMB, `unit_cost` for one in RWF. */
  items: { product_id: string; variant_id: string | null; quantity: number; unit_cost?: number; unit_price?: number; supplier_name?: string }[];
  /** Only for an order that is not in RWF. */
  foreign?: { currency: string; rate: number } | null;
}
/** Makes or changes an order; answers with its id. */
export const saveOrder = (o: OrderDraft) => call<string>("save_purchase_order", {
  p_supplier_id: o.supplierId, p_items: o.items, p_order_id: o.id ?? null, p_vat: o.vat, p_expected_delivery: o.expected, p_notes: o.notes,
  // Left out for RWF, so that this also works before the shipments update.
  ...(o.foreign && { p_currency: o.foreign.currency, p_rate: o.foreign.rate }),
});

/** Adds what arrived to the stock of one branch. `close` ends the order although pieces are missing. */
export const receiveDelivery = (orderId: string, locationId: string | null, lines: { item_id: string; quantity: number; before: number }[], close: boolean) =>
  call<string>("receive_delivery", { p_order_id: orderId, p_location_id: locationId, p_lines: lines, p_close: close });

export async function setOrderStatus(id: string, status: "sent" | "cancelled"): Promise<string | null> {
  const { error } = await supabase.from("purchase_orders").update({ status }).eq("id", id);
  return error?.message ?? null;
}

export async function setSupplier(productIds: string[], supplierId: string): Promise<string | null> {
  const { error } = await supabase.from("products").update({ supplier_id: supplierId } as never).in("id", productIds);
  return error?.message ?? null;
}
