import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ProductCard, type ProductCardData } from "@/components/product/ProductCard";

interface FeaturedProductsProps {
  excludeId?: string;
  title?: string;
  limit?: number;
}

export function FeaturedProducts({ excludeId, title = "You May Also Like", limit = 4 }: FeaturedProductsProps) {
  const { data: products } = useQuery({
    queryKey: ["featured-products", excludeId, limit],
    queryFn: async () => {
      const { data } = await supabase
        .from("products")
        .select("id, name, slug, price, compare_at_price, images, hidden_images, stock_quantity, low_stock_threshold, variant_attributes, product_variants(price_override, is_active), created_at")
        .eq("is_active", true)
        .eq("is_online", true)
        .eq("featured", true)
        .limit(limit + (excludeId ? 1 : 0));
      return ((data ?? []) as ProductCardData[]).filter((p) => p.id !== excludeId).slice(0, limit);
    },
  });

  if (!products || products.length === 0) return null;

  return (
    <section className="mt-20 border-t pt-12">
      <h2 className="mb-8 text-center font-serif text-2xl md:text-3xl">{title}</h2>
      <div className="grid grid-cols-2 gap-x-3 gap-y-8 md:grid-cols-4 md:gap-x-6">
        {products.map((p) => <ProductCard key={p.id} product={p} />)}
      </div>
    </section>
  );
}
