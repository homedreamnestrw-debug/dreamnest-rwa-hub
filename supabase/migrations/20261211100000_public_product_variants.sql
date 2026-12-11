-- Guests could not pick a size or colour on the product page.
-- Since 20260708080158 anon may not read product_variants.stock_quantity, and
-- anon was never allowed to read variant_stock. The product page asked for both,
-- so for signed-out visitors the variants query failed, no variants loaded, and
-- the option pickers were not shown. Signed-in users still had access.
--
-- Instead of re-opening those columns, the storefront reads variants through
-- this function. It returns only active variants of active products, and one
-- available quantity per variant (the larger of the variant's own count and the
-- sum of its per-location stock, as the page computed before). Cost data and
-- per-branch stock stay private.
CREATE OR REPLACE FUNCTION public.get_product_variants(p_product_id uuid)
RETURNS TABLE(
  id uuid,
  variant_name text,
  sku text,
  price_override bigint,
  attributes jsonb,
  is_active boolean,
  image_url text,
  stock_quantity integer
)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    v.id, v.variant_name, v.sku, v.price_override, v.attributes,
    v.is_active, v.image_url,
    GREATEST(
      COALESCE(v.stock_quantity, 0),
      COALESCE((SELECT SUM(s.quantity) FROM public.variant_stock s WHERE s.variant_id = v.id), 0)
    )::integer AS stock_quantity
  FROM public.product_variants v
  JOIN public.products p ON p.id = v.product_id
  WHERE v.product_id = p_product_id
    AND v.is_active = true
    AND p.is_active = true
  ORDER BY v.created_at;
$$;

REVOKE ALL ON FUNCTION public.get_product_variants(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_product_variants(uuid) TO anon, authenticated;
