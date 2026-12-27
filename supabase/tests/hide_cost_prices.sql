-- Run with a migration-capable connection. Everything is rolled back.
BEGIN;
DO $tests$
DECLARE
  boss uuid := gen_random_uuid(); keeper uuid := gen_random_uuid(); seller uuid := gen_random_uuid(); shopper uuid := gen_random_uuid();
  v_product uuid; v_variant uuid; q text; blocked boolean; who uuid;
BEGIN
  INSERT INTO auth.users(id, email) SELECT u, u || '@example.invalid' FROM unnest(ARRAY[boss, keeper, seller, shopper]) u;
  INSERT INTO public.user_roles(user_id, role) VALUES (boss, 'admin'), (keeper, 'stock_manager'), (seller, 'staff');
  INSERT INTO public.products(name, slug, price, cost_price, supplier_invoice) VALUES ('Cost test', 'cost-test-x', 1000, 600, 'INV-1') RETURNING id INTO v_product;
  INSERT INTO public.product_variants(product_id, variant_name, cost_price) VALUES (v_product, 'King', 700) RETURNING id INTO v_variant;

  SET LOCAL ROLE authenticated;
  FOREACH who IN ARRAY ARRAY[shopper, seller, keeper, boss] LOOP
    PERFORM set_config('request.jwt.claim.sub', who::text, true);
    FOREACH q IN ARRAY ARRAY['SELECT cost_price FROM public.products', 'SELECT supplier_invoice FROM public.products',
      'SELECT cost_price FROM public.product_variants', 'SELECT count(*) FROM public.products WHERE cost_price > 500'] LOOP
      blocked := false;
      BEGIN EXECUTE q; EXCEPTION WHEN insufficient_privilege THEN blocked := true; END;
      ASSERT blocked, 'the table must refuse: ' || q;
    END LOOP;
    PERFORM id, name, price, stock_quantity, description_fr FROM public.products;
    PERFORM id, variant_name, price_override, stock_quantity FROM public.product_variants;
  END LOOP;

  PERFORM set_config('request.jwt.claim.sub', shopper::text, true);
  FOREACH q IN ARRAY ARRAY['SELECT * FROM public.get_admin_products_with_costs()', 'SELECT * FROM public.get_admin_variants_with_costs()'] LOOP
    blocked := false;
    BEGIN EXECUTE q; EXCEPTION WHEN insufficient_privilege THEN blocked := true; END;
    ASSERT blocked, 'a shopper must be refused: ' || q;
  END LOOP;

  PERFORM set_config('request.jwt.claim.sub', seller::text, true);
  ASSERT (SELECT name = 'Cost test' AND price = 1000 AND cost_price IS NULL AND supplier_invoice IS NULL
    FROM public.get_admin_products_with_costs() WHERE id = v_product), 'a seller gets the product without its cost';
  ASSERT (SELECT variant_name = 'King' AND cost_price IS NULL FROM public.get_admin_variants_with_costs() WHERE id = v_variant), 'same for a size or colour';
  ASSERT NOT EXISTS (SELECT 1 FROM public.product_audit_log), 'a seller cannot read cost changes in the history';

  FOREACH who IN ARRAY ARRAY[keeper, boss] LOOP
    PERFORM set_config('request.jwt.claim.sub', who::text, true);
    UPDATE public.products SET cost_price = 650 WHERE id = v_product;
    ASSERT (SELECT cost_price = 650 AND supplier_invoice = 'INV-1' FROM public.get_admin_products_with_costs() WHERE id = v_product), 'costs are read and saved';
    ASSERT (SELECT cost_price = 700 FROM public.get_admin_variants_with_costs() WHERE id = v_variant), 'cost of a size or colour';
    ASSERT EXISTS (SELECT 1 FROM public.product_audit_log), 'history is readable';
  END LOOP;

  RESET ROLE;
  SET LOCAL ROLE anon;
  PERFORM id, name, price FROM public.products;
  blocked := false;
  BEGIN PERFORM cost_price FROM public.products; EXCEPTION WHEN insufficient_privilege THEN blocked := true; END;
  ASSERT blocked, 'a visitor sees no costs';
  RESET ROLE;
  RAISE NOTICE 'hide_cost_prices tests passed';
END $tests$;
ROLLBACK;
