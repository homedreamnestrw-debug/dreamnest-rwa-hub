import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { posTable } from "@/lib/pos";
import { adminProducts, adminVariants } from "@/lib/adminProducts";
import { fetchAll } from "@/lib/fetchAll";
import type { Catalog, CatalogProduct, OrderPayment, Period, SaleItem, SaleOrder, SalesData } from "@/lib/salesReport";

const ORDER_FIELDS =
  "id, created_at, channel, status, payment_status, payment_approved, payment_approved_at, payment_method, total, tax_amount, location_id";

/** Everything `summarizeSales` needs for a period. Throws when any part can't be read, so a report never shows half the numbers. */
export async function loadSales({ from, to }: Period): Promise<SalesData> {
  const [start, end] = [from.toISOString(), to.toISOString()];
  const [orders, approvedLater, items, credit, posPayments, voucherUses, eGiftCards, expenses, returns] = await Promise.all([
    fetchAll<SaleOrder>((a, b) => supabase.from("orders").select(ORDER_FIELDS)
      .gte("created_at", start).lte("created_at", end).order("id").range(a, b)),
    fetchAll<SaleOrder>((a, b) => supabase.from("orders").select(ORDER_FIELDS)
      .lt("created_at", start).gte("payment_approved_at", start).lte("payment_approved_at", end).order("id").range(a, b)),
    loadItems(start, end),
    // No end date: a later payment still lowers what is owed on a sale of this period.
    fetchAll<any>((a, b) => supabase.from("credit_payments")
      .select(`order_id, amount, payment_method, created_at, orders!inner(${ORDER_FIELDS})`)
      .gte("created_at", start).order("id").range(a, b)),
    loadPosPayments(start),
    fetchAll<any>((a, b) => supabase.from("voucher_redemptions").select("order_id, amount_used, orders!inner(created_at)")
      .gte("orders.created_at", start).lte("orders.created_at", end).order("id").range(a, b)),
    fetchAll<any>((a, b) => supabase.from("gift_vouchers").select("*") // sold_location_id is there only after its database update
      .eq("payment_approved", true).neq("status", "cancelled").order("id").range(a, b)),
    fetchAll<any>((a, b) => supabase.from("expenses").select("amount, expense_date, location_id, category")
      .gte("expense_date", format(from, "yyyy-MM-dd")).lte("expense_date", format(to, "yyyy-MM-dd")).order("id").range(a, b)),
    // No end date: a later return still changed the total of a sale of this period.
    loadMoneyBack(start),
  ]);
  const byId = new Map<string, SaleOrder>();
  [...returns.map((p) => p.orders), ...credit.map((p) => p.orders as SaleOrder), ...approvedLater, ...orders].forEach((o) => byId.set(o.id, o));
  return { orders: [...byId.values()], items, creditPayments: credit, posPayments, voucherUses, eGiftCards, expenses, returns };
}

/** With the cost kept on each sale, once the database update for landed costs has been run. */
async function loadItems(start: string, end: string): Promise<SaleItem[]> {
  const read = (columns: string) => fetchAll<any>((a, b) => supabase.from("order_items")
    .select(`order_id, product_id, variant_id, quantity, total, orders!inner(created_at)${columns}` as "*")
    .gte("orders.created_at", start).lte("orders.created_at", end).order("id").range(a, b));
  try {
    return (await read(", order_item_costs(unit_cost)")).map(({ order_item_costs, ...i }) => ({ ...i, unit_cost: order_item_costs?.unit_cost ?? null }));
  } catch (error) {
    if ((error as { code?: string } | null)?.code === "PGRST200" || isMissingTable(error)) return read("");
    throw error;
  }
}

/** Empty until the December 2026 POS database update has been run; the order's own payment method is used then. */
async function loadPosPayments(start: string) {
  try {
    return await fetchAll<any>((a, b) => posTable("pos_sale_payments")
      .select("order_id, amount, payment_method, created_at").gte("created_at", start).order("id").range(a, b));
  } catch (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
}

/** Empty until the database update for returns has been run. */
async function loadMoneyBack(start: string): Promise<(OrderPayment & { orders: SaleOrder })[]> {
  try {
    return await fetchAll<any>((a, b) => (supabase.from as any)("order_returns")
      .select(`order_id, amount:money, payment_method:method, created_at, orders!inner(${ORDER_FIELDS})`)
      .gt("money", 0).gte("created_at", start).order("id").range(a, b));
  } catch (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
}

export const isMissingTable = (error: unknown) =>
  ["42P01", "PGRST205"].includes((error as { code?: string } | null)?.code ?? "");

export async function loadCatalog(): Promise<Catalog> {
  const [products, variants, productStock, variantStock] = await Promise.all([
    fetchAll<any>((a, b) => adminProducts("id, name, price, cost_price, low_stock_threshold, category_id, is_active, categories(name)").order("id").range(a, b)),
    fetchAll<any>((a, b) => adminVariants("id, product_id, variant_name, price_override, cost_price, is_active", (q) => q.order("id").range(a, b))),
    fetchAll<any>((a, b) => supabase.from("product_stock").select("product_id, location_id, quantity").order("id").range(a, b)),
    fetchAll<any>((a, b) => supabase.from("variant_stock").select("variant_id, location_id, quantity").order("id").range(a, b)),
  ]);
  return {
    products: products.map(({ categories, ...p }): CatalogProduct => ({ ...p, category: categories?.name ?? "Uncategorized" })),
    variants, productStock, variantStock,
  };
}
