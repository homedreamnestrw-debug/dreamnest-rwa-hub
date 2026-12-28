/** Rules for the stock and product files that are imported and exported in the Stock Hub. */

type Cells = Record<string, string | undefined>;
const empty = (cell: string | undefined) => String(cell ?? "").trim() === "";

/** Product columns that an empty cell must leave alone when the product already exists. */
export function blankCells(row: Cells, batch: Cells = {}): string[] {
  const columns: [column: string, cell: string][] = [
    ["price", "price"], ["cost_price", "cost_price"], ["low_stock_threshold", "low_stock_threshold"], ["category_id", "category_name"],
    ["is_active", "is_active"], ["featured", "featured"], ["tax_enabled", "tax_enabled"], ["description", "description"],
    ["country_of_origin", "country_of_origin"], ["supplier_invoice", "supplier_invoice"],
  ];
  return columns.filter(([, cell]) => empty(row[cell]) && empty(batch[cell])).map(([column]) => column);
}

/**
 * Where an imported number goes. `current` is the total an existing product or option has now, null for a new one.
 * The exported file holds totals without a branch: an unchanged total changes nothing, and a changed one needs a branch.
 */
export function importedStock(cell: string | undefined, location: string | undefined, branches: string[], current: number | null): { locationId: string; counted: number } | null {
  if (empty(cell)) return null;
  const counted = Number(cell);
  if (!Number.isInteger(counted) || counted < 0) throw new Error(`stock must be a whole number, not "${cell}"`);
  if (!location) {
    if (current === counted) return null;
    if (!branches.length) throw new Error("stock needs at least one active location");
    if (branches.length > 1 && current !== null) throw new Error("fill in location_name to say which branch this stock is in");
  }
  return { locationId: location ?? branches[0], counted };
}

interface Product { id: string; name: string; sku: string | null; price: number; cost_price: number | null; category_id: string | null; low_stock_threshold: number; is_active: boolean }
interface Option { id: string; product_id: string; variant_name: string; sku: string | null; price_override: number | null; cost_price: number | null }

/** One line per product or option and open branch. A product with options is counted by its options only. */
export function stockByPlace(d: {
  products: Product[]; options: Option[]; branches: { id: string; name: string; is_active: boolean }[];
  productStock: { product_id: string; location_id: string; quantity: number }[];
  optionStock: { variant_id: string; location_id: string; quantity: number }[];
}) {
  const products = new Map(d.products.map((p) => [p.id, p]));
  const options = new Map(d.options.map((o) => [o.id, o]));
  const withOptions = new Set(d.options.map((o) => o.product_id));
  const open = new Map(d.branches.filter((b) => b.is_active).map((b) => [b.id, b.name]));
  const line = (product: Product | undefined, option: Option | null, location: string, quantity: number) => {
    const branch = open.get(location);
    if (!product || branch === undefined) return [];
    return [{ product, option, branch, quantity, price: option?.price_override ?? product.price ?? 0, cost: option?.cost_price ?? product.cost_price ?? 0 }];
  };
  // Something that never had stock in any open branch has no row, but it is sold out all the same.
  const stocked = new Set<string>();
  d.productStock.forEach((s) => { if (open.has(s.location_id)) stocked.add(s.product_id); });
  d.optionStock.forEach((s) => { if (open.has(s.location_id)) stocked.add(s.variant_id); });
  const [firstOpen] = open.keys();
  return [
    ...d.productStock.flatMap((s) => (withOptions.has(s.product_id) ? [] : line(products.get(s.product_id), null, s.location_id, s.quantity))),
    ...d.optionStock.flatMap((s) => {
      const option = options.get(s.variant_id);
      return option ? line(products.get(option.product_id), option, s.location_id, s.quantity) : [];
    }),
    ...d.products.flatMap((p) => (withOptions.has(p.id) || stocked.has(p.id) ? [] : line(p, null, firstOpen, 0))),
    ...d.options.flatMap((o) => (stocked.has(o.id) ? [] : line(products.get(o.product_id), o, firstOpen, 0))),
  ].sort((a, b) => a.product.name.localeCompare(b.product.name) || (a.option?.variant_name ?? "").localeCompare(b.option?.variant_name ?? "") || a.branch.localeCompare(b.branch));
}
