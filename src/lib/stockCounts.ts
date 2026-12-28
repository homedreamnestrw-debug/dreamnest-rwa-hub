import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { STOCK_QUERY, type StockGroup, type StockLine } from "@/lib/stock";
import { callStock, NOT_READY, notReady } from "@/lib/stockMoves";

export interface CountLine {
  product_id: string; variant_id: string | null; counted: number; system_quantity: number;
  products: { name: string } | null; product_variants: { variant_name: string } | null;
}
export interface StockCount {
  id: string; location_id: string; category_id: string | null; title: string; status: "open" | "done" | "cancelled";
  started_by: string | null; started_at: string; finished_by: string | null; finished_at: string | null; stock_count_lines: CountLine[];
}

/** What belongs on this shelf: the active products of the category, and anything that still has stock there. */
export const linesToCount = (groups: StockGroup[], count: Pick<StockCount, "location_id" | "category_id" | "title">): StockLine[] =>
  groups
    // A category that was deleted meanwhile leaves an empty shelf, not the whole shop.
    .filter((g) => (count.category_id ? g.product.category_id === count.category_id : count.title === "Everything"))
    .flatMap((g) => g.lines).filter((l) => l.product.is_active || (l.at[count.location_id] ?? 0) !== 0);

export function countResult(lines: Pick<CountLine, "counted" | "system_quantity">[]) {
  const differences = lines.filter((l) => l.counted !== l.system_quantity).length;
  return { counted: lines.length, matching: lines.length - differences, differences };
}
export const keyOf = (l: Pick<CountLine, "product_id" | "variant_id">) => l.variant_id ?? l.product_id;

const COUNTS_QUERY = ["admin-stock-counts"];

/** The open counts and the last finished ones. Two people can count at once, so an open page keeps looking. */
export function useStockCounts() {
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: COUNTS_QUERY, refetchOnMount: "always", refetchInterval: 20_000,
    retry: (n, e) => !notReady(e as { code?: string }) && n < 2,
    queryFn: async () => {
      const table = () => (supabase.from as any)("stock_counts")
        .select("*, stock_count_lines(product_id, variant_id, counted, system_quantity, products(name), product_variants(variant_name))");
      const [open, done] = await Promise.all([
        fetchAll<StockCount>((a, b) => table().eq("status", "open").order("started_at", { ascending: false }).order("id").range(a, b)),
        table().eq("status", "done").order("finished_at", { ascending: false }).limit(30),
      ]);
      if (done.error) throw done.error;
      return { open, done: done.data as StockCount[] };
    },
  });
  return {
    ...query,
    problem: !query.error ? null : notReady(query.error as { code?: string }) ? NOT_READY : "The counts could not be loaded.",
    refresh: () => cache.invalidateQueries({ queryKey: COUNTS_QUERY }),
    refreshStock: () => cache.invalidateQueries({ queryKey: STOCK_QUERY }),
  };
}

export const startCount = (locationId: string, categoryId: string | null) => callStock<string>("start_stock_count", { p_location_id: locationId, p_category_id: categoryId });
/** `counted` null takes the line out of the count again. */
export const saveCountLine = (countId: string, l: StockLine, counted: number | null) =>
  callStock("count_stock_line", { p_count_id: countId, p_product_id: l.product.id, p_variant_id: l.option?.id ?? null, p_counted: counted });
export const finishCount = (id: string) => callStock<number>("finish_stock_count", { p_count_id: id });
export const cancelCount = (id: string) => callStock("cancel_stock_count", { p_count_id: id });
