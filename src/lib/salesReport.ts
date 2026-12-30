/**
 * The one set of rules for sales, money received, money still to collect and profit.
 *
 * - Cancelled and refunded orders never count.
 * - A sale counts when the goods were sold: every POS sale (also on credit), and an online order once its
 *   payment is approved or part-paid, or it has been shipped. Until then an online order is only "waiting".
 * - A sale is worth its total plus what an eGift Card paid. Buying an eGift Card is money received, not a sale;
 *   it becomes a sale when the card is used. So nothing is counted twice.
 * - Paying for stock is not a running cost: the goods lower the profit when they are sold, through their cost price.
 * - Goods that came back are off the order itself. The money given back lowers what was received on the day it left.
 * - Money received is dated on the day it came in, also when it pays for an older credit sale.
 */
export interface SaleOrder {
  id: string;
  created_at: string;
  channel: string;
  status: string;
  payment_status: string | null;
  payment_approved: boolean | null;
  payment_approved_at: string | null;
  payment_method: string | null;
  total: number;
  tax_amount: number;
  location_id: string | null;
}
export interface SaleItem {
  order_id: string; product_id: string | null; variant_id: string | null; quantity: number; total: number;
  /** What a piece cost when it was sold. Kept once a shipment changes the cost price; empty means the cost price of today. */
  unit_cost?: number | null;
}
export interface OrderPayment { order_id: string; amount: number; payment_method: string; created_at: string }
export interface VoucherUse { order_id: string; amount_used: number }
export interface EGiftCard { amount: number; payment_method: string; created_at: string; payment_approved_at: string | null; /** The branch that sold it at the POS. */ sold_location_id?: string | null }
export interface Expense { amount: number; expense_date: string; location_id: string | null; category: string }

/** The expense category for paying a supplier for goods to sell. */
export const STOCK_PAYMENT = "Stock payment";
export const isStockPayment = (e: { category: string }) => e.category === STOCK_PAYMENT;

export interface SalesData {
  /** Orders created in the period, plus older ones that got a payment in it. */
  orders: SaleOrder[];
  /** Items of the orders created in the period. */
  items: SaleItem[];
  creditPayments: OrderPayment[];
  posPayments: OrderPayment[];
  voucherUses: VoucherUse[];
  eGiftCards: EGiftCard[];
  expenses: Expense[];
  /** Money given back for returned goods. */
  returns?: OrderPayment[];
}
export const EMPTY_SALES: SalesData = {
  orders: [], items: [], creditPayments: [], posPayments: [], voucherUses: [], eGiftCards: [], expenses: [],
};

export interface Period { from: Date; to: Date }

/** Cost price of a product or option; null when nobody has entered one. */
export type CostLookup = (item: { product_id: string | null; variant_id: string | null }) => number | null;

export function costLookup(
  products: { id: string; cost_price: number | null }[],
  variants: { id: string; cost_price: number | null }[],
): CostLookup {
  const product = new Map(products.map((p) => [p.id, Number(p.cost_price) || 0]));
  const variant = new Map(variants.map((v) => [v.id, Number(v.cost_price) || 0]));
  return (item) => (item.variant_id && variant.get(item.variant_id)) || (item.product_id && product.get(item.product_id)) || null;
}

const PAID = ["paid", "partial"];
const SENT = ["shipped", "delivered"];

export const isCancelled = (o: Pick<SaleOrder, "status" | "payment_status">) =>
  o.status === "cancelled" || o.payment_status === "refunded";

/** Cash on delivery that was not handed over yet: the money is expected, but it is no credit. is_open_credit in the database has the same rule. */
export const cashOnTheWay = (o: Pick<SaleOrder, "status" | "payment_status" | "channel" | "payment_method">) =>
  o.channel === "online" && o.payment_method === "cash" && o.payment_status === "unpaid" && !["delivered", "cancelled"].includes(o.status);

/** False for a cancelled order and for an online order that nobody has paid for yet. */
export const isSale = (o: Pick<SaleOrder, "status" | "payment_status" | "channel" | "payment_approved">) =>
  !isCancelled(o) && (o.channel !== "online" || !!o.payment_approved || PAID.includes(o.payment_status ?? "") || SENT.includes(o.status));

const sum = <T,>(rows: T[], value: (row: T) => number) => rows.reduce((total, row) => total + (Number(value(row)) || 0), 0);

function sumBy<T>(rows: T[], key: (row: T) => string, value: (row: T) => number): Map<string, number> {
  const out = new Map<string, number>();
  rows.forEach((row) => out.set(key(row), (out.get(key(row)) ?? 0) + (Number(value(row)) || 0)));
  return out;
}

const within = (iso: string, { from, to }: Period) => {
  const time = new Date(iso).getTime();
  return time >= from.getTime() && time <= to.getTime();
};

/** Expense dates have no time; compare them as calendar days. */
const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export interface Receipt { at: string; method: string; amount: number }

/** Every payment for orders that still stand, each on the day it came in. */
function orderReceipts(data: SalesData, orders: SaleOrder[]): Receipt[] {
  const group = (rows: OrderPayment[]) => {
    const out = new Map<string, OrderPayment[]>();
    rows.forEach((p) => out.set(p.order_id, [...(out.get(p.order_id) ?? []), p]));
    return out;
  };
  const credit = group(data.creditPayments);
  const pos = group(data.posPayments);
  const returned = group(data.returns ?? []);
  // An order that came back in full was paid on one day and paid back on another.
  return orders.filter((o) => !isCancelled(o) || (o.status !== "cancelled" && returned.has(o.id))).flatMap((o) => {
    const lines = [...(credit.get(o.id) ?? []), ...(pos.get(o.id) ?? [])];
    const receipts = lines.map((p) => ({ at: p.created_at, method: p.payment_method, amount: Number(p.amount) || 0 }));
    // Older sales and approved online orders have no payment lines: the order itself says how and when.
    const back = returned.get(o.id) ?? [];
    const kept = o.payment_status === "paid" ? Number(o.total) || 0 : 0;
    const rest = o.payment_status === "paid" || back.length ? kept + sum(back, (p) => p.amount) - sum(receipts, (r) => r.amount) : 0;
    if (rest > 0) receipts.push({ at: o.payment_approved_at ?? o.created_at, method: o.payment_method ?? "other", amount: rest });
    return [...receipts, ...back.map((p) => ({ at: p.created_at, method: p.payment_method, amount: -(Number(p.amount) || 0) }))];
  });
}

export interface SalesSummary {
  /** Orders that count as sales, with what each is worth. */
  sales: { order: SaleOrder; value: number; owed: number }[];
  items: SaleItem[];
  salesTotal: number;
  orderCount: number;
  itemCount: number;
  averageSale: number;
  vat: number;
  received: number;
  receivedByMethod: { method: string; amount: number }[];
  creditOwed: number;
  creditCount: number;
  waitingAmount: number;
  waitingCount: number;
  toCollect: number;
  productCosts: number;
  missingCosts: number;
  grossProfit: number;
  margin: number;
  /** Running costs, without payments for stock. */
  expenses: number;
  stockPayments: number;
  netProfit: number;
  cancelledTotal: number;
  cancelledCount: number;
  eGiftSold: number;
}

/** @param branch a stock location id, or null for the whole business (shared expenses, eGift Cards bought online and unassigned orders included) */
export function summarizeSales(data: SalesData, period: Period, costOf: CostLookup, branch: string | null = null): SalesSummary {
  const branchOrders = data.orders.filter((o) => !branch || o.location_id === branch);
  const orders = branchOrders.filter((o) => within(o.created_at, period));
  const voucher = sumBy(data.voucherUses, (v) => v.order_id, (v) => v.amount_used);
  const paidOnCredit = sumBy(data.creditPayments, (p) => p.order_id, (p) => p.amount);
  const owed = (o: SaleOrder) =>
    o.payment_status === "paid" ? 0 : Math.max(0, (Number(o.total) || 0) - (paidOnCredit.get(o.id) ?? 0));

  const sales = orders.filter(isSale).map((order) => ({
    order, value: (Number(order.total) || 0) + (voucher.get(order.id) ?? 0), owed: owed(order),
  }));
  const saleIds = new Set(sales.map((s) => s.order.id));
  const items = data.items.filter((i) => saleIds.has(i.order_id));
  // Online orders whose money has yet to come: not checked, or paid at the door.
  const waiting = orders.filter((o) => !isCancelled(o) && (!isSale(o) || cashOnTheWay(o)));
  const cancelled = orders.filter(isCancelled);
  const credit = sales.filter((s) => s.owed > 0 && !cashOnTheWay(s.order));

  // A card sold at the POS belongs to that branch, one bought online to the whole business.
  const eGift: Receipt[] = data.eGiftCards.filter((g) => !branch || g.sold_location_id === branch).map((g) => ({
    at: g.payment_approved_at ?? g.created_at, method: g.payment_method, amount: Number(g.amount) || 0,
  })).filter((r) => within(r.at, period));
  const receipts = [...orderReceipts(data, branchOrders).filter((r) => within(r.at, period)), ...eGift];

  const missing = new Set<string>();
  const productCosts = sum(items, (i) => {
    const cost = i.unit_cost ?? costOf(i);
    if (cost === null) missing.add(i.variant_id ?? i.product_id ?? "deleted product");
    return (cost ?? 0) * i.quantity;
  });
  const [firstDay, lastDay] = [dayKey(period.from), dayKey(period.to)];
  const spent = data.expenses.filter((e) => (!branch || e.location_id === branch) && e.expense_date >= firstDay && e.expense_date <= lastDay);
  const stockPayments = sum(spent.filter(isStockPayment), (e) => e.amount);
  const expenses = sum(spent, (e) => e.amount) - stockPayments;

  const salesTotal = sum(sales, (s) => s.value);
  const grossProfit = salesTotal - productCosts;
  const creditOwed = sum(credit, (s) => s.owed);
  const waitingAmount = sum(waiting, owed);
  return {
    sales, items, salesTotal,
    orderCount: sales.length,
    itemCount: sum(items, (i) => i.quantity),
    averageSale: sales.length ? salesTotal / sales.length : 0,
    vat: sum(sales, (s) => s.order.tax_amount),
    received: sum(receipts, (r) => r.amount),
    receivedByMethod: [...sumBy(receipts, (r) => r.method, (r) => r.amount)]
      .map(([method, amount]) => ({ method, amount })).sort((a, b) => b.amount - a.amount),
    creditOwed, creditCount: credit.length,
    waitingAmount, waitingCount: waiting.length,
    toCollect: creditOwed + waitingAmount,
    productCosts, missingCosts: missing.size, grossProfit,
    margin: salesTotal ? (grossProfit / salesTotal) * 100 : 0,
    expenses, stockPayments, netProfit: grossProfit - expenses,
    cancelledTotal: sum(cancelled, (o) => o.total), cancelledCount: cancelled.length,
    eGiftSold: sum(eGift, (r) => r.amount),
  };
}

// ---------- Stock ----------

export interface CatalogProduct {
  id: string; name: string; price: number | null; cost_price: number | null;
  low_stock_threshold: number | null; category_id: string | null; is_active: boolean; category: string;
}
export interface CatalogVariant {
  id: string; product_id: string; variant_name: string; price_override: number | null; cost_price: number | null; is_active: boolean;
}
export interface Catalog {
  products: CatalogProduct[];
  variants: CatalogVariant[];
  productStock: { product_id: string; location_id: string; quantity: number }[];
  variantStock: { variant_id: string; location_id: string; quantity: number }[];
}
export const EMPTY_CATALOG: Catalog = { products: [], variants: [], productStock: [], variantStock: [] };

/** One row per product or option and branch, each with its own price and cost. */
export interface StockRow {
  product: CatalogProduct;
  variant: CatalogVariant | null;
  location_id: string;
  quantity: number;
  value: number;
  cost: number;
}

/** Active products only. A product with options is counted through its options, never through its own placeholder row. */
export function stockRows(catalog: Catalog, activeLocations: Set<string>): StockRow[] {
  const products = new Map(catalog.products.filter((p) => p.is_active).map((p) => [p.id, p]));
  const variants = new Map(catalog.variants.filter((v) => v.is_active).map((v) => [v.id, v]));
  const withVariants = new Set([...variants.values()].map((v) => v.product_id));
  const cost = costLookup(catalog.products, catalog.variants);
  const row = (product: CatalogProduct | undefined, variant: CatalogVariant | null, location_id: string, quantity: number): StockRow[] =>
    !product || !activeLocations.has(location_id) ? [] : [{
      product, variant, location_id, quantity: quantity || 0,
      value: (quantity || 0) * (Number(variant?.price_override ?? product.price) || 0),
      cost: (quantity || 0) * (cost({ product_id: product.id, variant_id: variant?.id ?? null }) ?? 0),
    }];
  return [
    ...catalog.productStock.flatMap((s) => withVariants.has(s.product_id) ? [] : row(products.get(s.product_id), null, s.location_id, s.quantity)),
    ...catalog.variantStock.flatMap((s) => {
      const variant = variants.get(s.variant_id);
      return variant ? row(products.get(variant.product_id), variant, s.location_id, s.quantity) : [];
    }),
  ];
}

export interface ProductStock { product: CatalogProduct; quantity: number; value: number; cost: number }

export function stockByProduct(rows: StockRow[]): ProductStock[] {
  const out = new Map<string, ProductStock>();
  rows.forEach((r) => {
    const entry = out.get(r.product.id) ?? { product: r.product, quantity: 0, value: 0, cost: 0 };
    entry.quantity += r.quantity; entry.value += r.value; entry.cost += r.cost;
    out.set(r.product.id, entry);
  });
  return [...out.values()];
}

export interface RunningOut { name: string; quantity: number; daysLeft: number; sold: number }

/** Products and options that sell regularly and will be gone within `withinDays` at the speed of the last `soldOverDays` days. */
export function runningOut(rows: StockRow[], sold: SaleItem[], soldOverDays = 30, withinDays = 7, minimumSold = 3): RunningOut[] {
  const key = (productId: string | null, variantId: string | null | undefined) => variantId ?? productId ?? "";
  const soldBy = sumBy(sold, (i) => key(i.product_id, i.variant_id), (i) => i.quantity);
  const stock = new Map<string, { name: string; quantity: number }>();
  rows.forEach((r) => {
    const k = key(r.product.id, r.variant?.id);
    const entry = stock.get(k) ?? { name: r.variant ? `${r.product.name}, ${r.variant.variant_name}` : r.product.name, quantity: 0 };
    entry.quantity += r.quantity;
    stock.set(k, entry);
  });
  return [...stock].flatMap(([k, s]) => {
    const units = soldBy.get(k) ?? 0;
    if (units < minimumSold) return [];
    const daysLeft = Math.floor(Math.max(0, s.quantity) / (units / soldOverDays));
    return daysLeft <= withinDays ? [{ ...s, daysLeft, sold: units }] : [];
  }).sort((a, b) => b.sold - a.sold);
}

/** Active products, or active options, that nobody has entered a cost price for. Counted per product. */
export function productsWithoutCost(catalog: Catalog): CatalogProduct[] {
  const cost = costLookup(catalog.products, catalog.variants);
  return catalog.products.filter((p) => {
    if (!p.is_active) return false;
    const options = catalog.variants.filter((v) => v.is_active && v.product_id === p.id);
    return options.length
      ? options.some((v) => cost({ product_id: p.id, variant_id: v.id }) === null)
      : cost({ product_id: p.id, variant_id: null }) === null;
  });
}
