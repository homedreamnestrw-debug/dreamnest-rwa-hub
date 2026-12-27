-- Cost prices and supplier invoice numbers were readable by any signed-in shopper.
-- The tables now refuse those columns; the team reads them through functions that check the role.
-- Run this after the website update is live. Safe to run more than once.
-- A column added to products or product_variants later needs its own GRANT SELECT to be readable.

CREATE OR REPLACE FUNCTION public.get_admin_products_with_costs() RETURNS SETOF public.products
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'stock_manager') THEN
    RETURN QUERY SELECT * FROM public.products;
  ELSIF public.has_role(auth.uid(), 'staff') THEN -- someone who only sells gets everything but the costs
    RETURN QUERY SELECT (jsonb_populate_record(p, '{"cost_price": null, "supplier_invoice": null}')).* FROM public.products p;
  ELSE
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.get_admin_variants_with_costs() RETURNS SETOF public.product_variants
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'stock_manager') THEN
    RETURN QUERY SELECT * FROM public.product_variants;
  ELSIF public.has_role(auth.uid(), 'staff') THEN
    RETURN QUERY SELECT (jsonb_populate_record(v, '{"cost_price": null}')).* FROM public.product_variants v;
  ELSE
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.get_admin_products_with_costs(), public.get_admin_variants_with_costs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_products_with_costs(), public.get_admin_variants_with_costs() TO authenticated;

-- Taking back one column does nothing while the whole table is granted, which is how the earlier
-- attempts failed. So take back the table and grant every other column that was readable.
DO $$
DECLARE t text; who text; cols text;
BEGIN
  FOREACH t IN ARRAY ARRAY['products', 'product_variants'] LOOP
    FOREACH who IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      SELECT string_agg(quote_ident(a.attname), ', ') INTO cols FROM pg_attribute a
        WHERE a.attrelid = ('public.' || t)::regclass AND a.attnum > 0 AND NOT a.attisdropped
          AND a.attname NOT IN ('cost_price', 'supplier_invoice')
          AND has_column_privilege(who, a.attrelid, a.attnum, 'SELECT');
      EXECUTE format('REVOKE SELECT ON public.%I FROM PUBLIC, %I', t, who);
      IF cols IS NOT NULL THEN EXECUTE format('GRANT SELECT (%s) ON public.%I TO %I', cols, t, who); END IF;
    END LOOP;
  END LOOP;
END $$;

-- The product history also lists cost changes.
DROP POLICY IF EXISTS "Only stock managers read product history" ON public.product_audit_log;
CREATE POLICY "Only stock managers read product history" ON public.product_audit_log AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'stock_manager'));

NOTIFY pgrst, 'reload schema';
