-- Discount display: an optional "original price before discount" on products
-- and variants. When it is higher than the selling price, the shop shows the
-- old price struck through and a -% badge. Selling price (price /
-- price_override) is unchanged, so checkout, POS and invoices are unaffected.
-- Safe to re-run.

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS compare_at_price bigint
  CHECK (compare_at_price IS NULL OR compare_at_price >= 0);

ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS compare_at_price bigint
  CHECK (compare_at_price IS NULL OR compare_at_price >= 0);

-- Guests read products through column-level grants.
GRANT SELECT (compare_at_price) ON public.products TO anon;

-- The product page reads variants through this function. Its result columns
-- change, so it has to be dropped and recreated.
DROP FUNCTION IF EXISTS public.get_product_variants(uuid);

CREATE FUNCTION public.get_product_variants(p_product_id uuid)
RETURNS TABLE(
  id uuid,
  variant_name text,
  sku text,
  price_override bigint,
  compare_at_price bigint,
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
    v.id, v.variant_name, v.sku, v.price_override, v.compare_at_price, v.attributes,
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
