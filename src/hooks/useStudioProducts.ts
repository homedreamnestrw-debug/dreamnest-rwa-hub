import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import type { ProductData } from "@/components/admin/studio/templates/productCardRenderers";

export interface StudioProduct extends ProductData {
  id: string;
  categoryId: string | null;
}

interface VariantRow {
  product_id: string;
  price_override: number | null;
  compare_at_price: number | null;
  stock_quantity: number | null;
}

/** Active products with what customers pay for them today, option by option. */
export function useStudioProducts() {
  return useQuery({
    queryKey: ["studio-products"],
    queryFn: async (): Promise<StudioProduct[]> => {
      const [products, variants] = await Promise.all([
        supabase
          .from("products")
          .select(
            "id, name, description, price, compare_at_price, sku, stock_quantity, low_stock_threshold, images, category_id, categories(name)",
          )
          .eq("is_active", true)
          .order("name")
          .limit(500),
        fetchAll<VariantRow>((from, to) =>
          supabase
            .from("product_variants")
            .select("product_id, price_override, compare_at_price, stock_quantity")
            .eq("is_active", true)
            .order("id")
            .range(from, to),
        ),
      ]);
      if (products.error) throw products.error;
      const byProduct = new Map<string, VariantRow[]>();
      for (const v of variants)
        byProduct.set(v.product_id, [...(byProduct.get(v.product_id) ?? []), v]);

      return (products.data ?? []).map((p) => {
        const options = byProduct.get(p.id) ?? [];
        const images = Array.isArray(p.images) ? p.images : [];
        return {
          id: p.id,
          name: p.name,
          description: p.description,
          price: p.price,
          // Same rule as the product page: an option without its own price sells at the
          // product's price and discount.
          prices: options.length
            ? options.map((v) => ({
                price: v.price_override ?? p.price,
                compareAt: v.compare_at_price ?? (v.price_override == null ? p.compare_at_price : null),
              }))
            : [{ price: p.price, compareAt: p.compare_at_price }],
          sku: p.sku,
          stock: options.length ? options.reduce((sum, v) => sum + (v.stock_quantity ?? 0), 0) : p.stock_quantity,
          lowStockThreshold: p.low_stock_threshold,
          imageUrl: images[0] ?? "",
          images,
          categoryId: p.category_id,
          categoryName: p.categories?.name ?? null,
        };
      });
    },
  });
}

export interface StudioProductDetails {
  key_features?: string[];
  whats_included?: string[];
  is_online?: boolean;
  description_fr?: string | null;
  description_rw?: string | null;
}

/** Lists and translations of the chosen product, fetched on their own so the product list stays light. */
export function useStudioProductDetails(productId: string | undefined) {
  return useQuery({
    queryKey: ["studio-caption-details", productId],
    queryFn: async () => {
      const row = (columns: string) => supabase.from("products").select(columns).eq("id", productId!).maybeSingle();
      // Translations are asked for separately: if the database doesn't let us read
      // them, the lists must still load.
      const [lists, translations] = await Promise.all([
        row("key_features, whats_included, is_online"),
        row("description_fr, description_rw"),
      ]);
      if (lists.error) throw lists.error;
      return { ...(lists.data as object), ...(translations.data as object) } as StudioProductDetails;
    },
    enabled: !!productId,
  });
}
