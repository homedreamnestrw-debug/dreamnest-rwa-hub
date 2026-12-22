import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { CartItemData } from "@/hooks/useCart";
import { checkCartLine, productIdOf, type ShopSnapshot } from "@/lib/cartAvailability";

async function fetchShopSnapshot(productIds: string[], withVariants: string[]): Promise<ShopSnapshot> {
  const [{ data: products, error }, ...variantResults] = await Promise.all([
    supabase
      .from("products")
      .select("id, price, stock_quantity, is_active, is_online, product_variants(is_active)")
      .in("id", productIds),
    ...withVariants.map((id) => supabase.rpc("get_product_variants", { p_product_id: id })),
  ]);
  if (error) throw error;

  const snapshot: ShopSnapshot = { checkedProductIds: productIds, products: {}, variants: {} };
  for (const { product_variants, ...p } of products ?? []) {
    snapshot.products[p.id] = {
      ...p,
      stock_quantity: p.stock_quantity ?? 0,
      hasVariants: (product_variants ?? []).some((v) => v.is_active),
    };
  }
  for (const { data, error: variantError } of variantResults) {
    if (variantError) throw variantError;
    for (const v of data ?? []) snapshot.variants[v.id] = v;
  }
  return snapshot;
}

/**
 * Every cart line compared with the shop right now: still online, in stock, and
 * at which price. Re-checked on each visit and when the shopper returns to the tab.
 */
export function useCartAvailability(cartItems: CartItemData[]) {
  const productIds = [...new Set(cartItems.map(productIdOf))].sort();
  const withVariants = [...new Set(cartItems.filter((i) => i.variant_id).map(productIdOf))].sort();

  const { data, isError, refetch } = useQuery({
    queryKey: ["cart-availability", productIds, withVariants],
    queryFn: () => fetchShopSnapshot(productIds, withVariants),
    enabled: productIds.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    retry: 1,
  });

  const lines = useMemo(() => cartItems.map((item) => checkCartLine(item, data)), [cartItems, data]);
  // If the shop can't be reached, don't hold the shopper up: the server checks again.
  const isChecking = !isError && lines.some((l) => l.status === "unchecked");

  return { lines, isChecking, recheck: refetch };
}
