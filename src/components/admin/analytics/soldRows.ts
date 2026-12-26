import type { Catalog, ProductStock, SaleItem } from "@/lib/salesReport";

export interface SoldRow { name: string; sales: number; quantity: number; stockQuantity: number; stockValue: number }

/** What was sold next to what is in stock, per product and per category. */
export function soldRows(items: SaleItem[], stock: ProductStock[], catalog: Catalog) {
  const products = new Map(catalog.products.map((p) => [p.id, p]));
  const byProduct = new Map<string, SoldRow>();
  const byCategory = new Map<string, SoldRow>();
  const add = (map: Map<string, SoldRow>, key: string, name: string, change: Partial<SoldRow>) => {
    const row = map.get(key) ?? { name, sales: 0, quantity: 0, stockQuantity: 0, stockValue: 0 };
    row.sales += change.sales ?? 0;
    row.quantity += change.quantity ?? 0;
    row.stockQuantity += change.stockQuantity ?? 0;
    row.stockValue += change.stockValue ?? 0;
    map.set(key, row);
  };
  items.forEach((i) => {
    const product = products.get(i.product_id ?? "");
    const change = { sales: Number(i.total) || 0, quantity: i.quantity };
    add(byProduct, product?.id ?? "deleted", product?.name ?? "Deleted products", change);
    add(byCategory, product?.category ?? "Uncategorized", product?.category ?? "Uncategorized", change);
  });
  stock.forEach((s) => {
    const change = { stockQuantity: s.quantity, stockValue: s.value };
    add(byProduct, s.product.id, s.product.name, change);
    add(byCategory, s.product.category, s.product.category, change);
  });
  return { products: [...byProduct.values()], categories: [...byCategory.values()] };
}
