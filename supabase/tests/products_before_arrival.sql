-- Run with a migration-capable connection. Everything is rolled back.
BEGIN;
DO $tests$
DECLARE
  boss uuid := gen_random_uuid(); keeper uuid := gen_random_uuid(); seller uuid := gen_random_uuid(); buyer uuid := gen_random_uuid();
  store uuid; sup uuid; cat uuid; towel uuid; sheet uuid; king uuid; old uuid; po uuid; s uuid; quilt uuid; lamp uuid; q_big uuid; list jsonb; n bigint; blocked boolean; q text; code text;
BEGIN
  INSERT INTO auth.users(id, email, email_confirmed_at) VALUES
    (boss, 'boss@example.invalid', now()), (keeper, 'keeper@example.invalid', now()), (seller, 'seller@example.invalid', now()), (buyer, 'buyer@example.invalid', now());
  INSERT INTO public.user_roles(user_id, role) VALUES (boss, 'admin'), (keeper, 'stock_manager'), (seller, 'staff');
  INSERT INTO public.stock_locations(name, is_active) VALUES ('Store room test', true) RETURNING id INTO store;
  INSERT INTO public.suppliers(name) VALUES ('Supplier test') RETURNING id INTO sup;
  INSERT INTO public.categories(name, slug) VALUES ('Zzbedding', 'zzbedding-test') RETURNING id INTO cat;
  INSERT INTO public.products(name, slug, price, cost_price, is_active, is_online) VALUES ('Towel', 'cloud-quilt', 26000, 10000, true, true) RETURNING id INTO towel;
  INSERT INTO public.products(name, slug, price, cost_price, is_active) VALUES ('Sheet', 'sheet-pa-test', 50000, 20000, true) RETURNING id INTO sheet;
  INSERT INTO public.product_variants(product_id, variant_name) VALUES (sheet, 'King') RETURNING id INTO king;
  INSERT INTO public.products(name, slug, price, cost_price, is_active) VALUES ('Old vase', 'vase-pa-test', 9000, 3000, false) RETURNING id INTO old;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', keeper, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', keeper::text, true);
  SET LOCAL ROLE authenticated;
  s := public.save_shipment('{"cny_rate":200,"expected_arrival":"2030-01-05"}', ARRAY[]::uuid[]);

  list := jsonb_build_array(
    jsonb_build_object('product_id', towel, 'quantity', 10, 'unit_price', 12.5, 'supplier_name', '毛巾'),
    jsonb_build_object('product_id', sheet, 'variant_id', king, 'quantity', 4, 'unit_price', 90),
    jsonb_build_object('product_id', old, 'quantity', 2, 'unit_price', 20),
    jsonb_build_object('name', ' Cloud  Quilt ', 'category_id', cat, 'variant_name', 'Queen / Beige', 'attributes', '{"Size":"Queen","Color":"Beige"}'::jsonb, 'quantity', 5, 'unit_price', 80, 'cbm', 0.03, 'images', '["https://img.test/a.jpg"]'::jsonb, 'supplier_name', '云朵被'),
    jsonb_build_object('name', 'cloud quilt', 'category_id', cat, 'variant_name', 'King / Beige', 'attributes', '{"Size":"King","Color":"Beige"}'::jsonb, 'quantity', 5, 'unit_price', 95, 'cbm', 0.04, 'images', '["https://img.test/a.jpg","https://img.test/b.jpg"]'::jsonb),
    jsonb_build_object('name', '台灯', 'category_id', cat, 'quantity', 3, 'unit_price', 40));
  po := public.add_shipment_list(s, sup, list, 'CNY', 999);

  SELECT count(*), sum(quantity) INTO n FROM public.purchase_order_items WHERE purchase_order_id = po;
  IF n <> 6 THEN RAISE EXCEPTION 'Wrong number of lines: %', n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.purchase_orders WHERE id = po AND shipment_id = s AND currency = 'CNY' AND exchange_rate = 200 AND expected_delivery = '2030-01-05') THEN RAISE EXCEPTION 'Order is wrong'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.purchase_order_items WHERE purchase_order_id = po AND product_id = towel AND unit_cost = 2500 AND supplier_name = '毛巾') THEN RAISE EXCEPTION 'Existing product line is wrong'; END IF;
  SELECT count(*) INTO n FROM public.pending_products WHERE shipment_id = s AND live_at IS NULL;
  IF n <> 3 THEN RAISE EXCEPTION 'Pending products: %', n; END IF;
  RESET ROLE;
  SELECT id INTO quilt FROM public.products WHERE name = 'Cloud Quilt' AND slug = 'cloud-quilt-2' AND sku = 'DN-ZZB-001' AND NOT is_active AND NOT is_online AND cardinality(images) = 2
    AND variant_attributes = '{"Size":["King","Queen"],"Color":["Beige"]}'::jsonb;
  SELECT id INTO lamp FROM public.products WHERE name = '台灯' AND slug = 'dn-zzb-002';
  IF quilt IS NULL OR lamp IS NULL THEN RAISE EXCEPTION 'New products are wrong: %', (SELECT jsonb_agg(to_jsonb(p)) FROM public.products p WHERE category_id = cat); END IF;
  SELECT id INTO q_big FROM public.product_variants WHERE product_id = quilt AND variant_name = 'King / Beige';
  IF (SELECT settings->'lines'->(q_big::text)->>'cbm' FROM public.shipment_costing WHERE shipment_id = s) IS DISTINCT FROM '0.04' THEN RAISE EXCEPTION 'Volume not kept'; END IF;

  -- Shoppers do not see them, and the list of hidden products is for the stock team.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', buyer::text, true);
  SET LOCAL ROLE authenticated;
  IF EXISTS (SELECT 1 FROM public.products WHERE id IN (quilt, lamp)) THEN RAISE EXCEPTION 'A shopper sees a hidden product'; END IF;
  IF EXISTS (SELECT 1 FROM public.pending_products) THEN RAISE EXCEPTION 'A shopper sees the pending list'; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', seller::text, true);
  SET LOCAL ROLE authenticated;
  blocked := false;
  BEGIN PERFORM public.add_shipment_list(s, sup, list, 'CNY'); EXCEPTION WHEN insufficient_privilege THEN blocked := true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Sales staff added a list'; END IF;
  RESET ROLE;

  -- A list with a mistake leaves nothing behind.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', boss, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', boss::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.products;
  FOREACH q IN ARRAY ARRAY[
    '[{"name":"Rug","quantity":1,"unit_price":5}]',
    jsonb_build_array(jsonb_build_object('name', 'Rug', 'category_id', cat, 'quantity', 1, 'unit_price', 5), jsonb_build_object('name', 'rug', 'category_id', cat, 'quantity', 1, 'unit_price', 5))::text,
    jsonb_build_array(jsonb_build_object('name', 'Rug', 'category_id', cat, 'quantity', 0, 'unit_price', 5))::text,
    jsonb_build_array(jsonb_build_object('name', 'Rug', 'category_id', cat, 'quantity', 1))::text,
    jsonb_build_array(jsonb_build_object('product_id', sheet, 'quantity', 1, 'unit_price', 5))::text, '[]'] LOOP
    blocked := false;
    BEGIN PERFORM public.add_shipment_list(s, sup, q::jsonb, 'CNY'); EXCEPTION WHEN raise_exception THEN blocked := true; END;
    IF NOT blocked THEN RAISE EXCEPTION 'This list was accepted: %', q; END IF;
  END LOOP;
  IF n <> (SELECT count(*) FROM public.products) THEN RAISE EXCEPTION 'A refused list left products'; END IF;

  -- One list, several suppliers: one order each. A known name is found, a new one is added once, and none is fine.
  DECLARE s2 uuid := public.save_shipment('{"cny_rate":200}', ARRAY[]::uuid[]); BEGIN
    PERFORM public.add_shipment_list(s2, NULL, jsonb_build_array(
      jsonb_build_object('supplier', ' supplier  TEST ', 'product_id', towel, 'quantity', 1, 'unit_price', 5),
      jsonb_build_object('supplier', '永发布艺', 'name', 'Fabric roll', 'category_id', cat, 'quantity', 2, 'unit_price', 5),
      jsonb_build_object('supplier', '永发布艺', 'product_id', towel, 'quantity', 3, 'unit_price', 5),
      jsonb_build_object('product_id', towel, 'quantity', 4, 'unit_price', 5)), 'CNY');
    SELECT string_agg(COALESCE(u.name, 'none') || ':' || (SELECT string_agg(i.quantity::text, '+' ORDER BY i.quantity) FROM public.purchase_order_items i WHERE i.purchase_order_id = o.id), ', ' ORDER BY o.po_number) INTO code
      FROM public.purchase_orders o LEFT JOIN public.suppliers u ON u.id = o.supplier_id WHERE o.shipment_id = s2;
    IF code <> 'Supplier test:1, 永发布艺:2+3, none:4' THEN RAISE EXCEPTION 'Orders by supplier are wrong: %', code; END IF;
    IF (SELECT count(*) FROM public.suppliers WHERE name = '永发布艺') <> 1 THEN RAISE EXCEPTION 'The supplier was added more than once'; END IF;
    -- The supplier of a product is closed to the browser, so this looks as the owner.
    RESET ROLE;
    IF NOT EXISTS (SELECT 1 FROM public.products p JOIN public.suppliers u ON u.id = p.supplier_id WHERE p.name = 'Fabric roll' AND u.name = '永发布艺') THEN RAISE EXCEPTION 'The new product has no supplier'; END IF;
    SET LOCAL ROLE authenticated;
  END;

  -- Everything but the lamp arrives. Approving puts what came in the shop.
  PERFORM public.receive_delivery(po, store, (SELECT jsonb_agg(jsonb_build_object('item_id', id, 'quantity', quantity, 'before', 0)) FROM public.purchase_order_items WHERE purchase_order_id = po AND product_id <> lamp), true);
  IF EXISTS (SELECT 1 FROM public.products WHERE id IN (quilt, old) AND is_active) THEN RAISE EXCEPTION 'Live before the approval'; END IF;
  PERFORM public.approve_shipment_costs(s, (SELECT jsonb_agg(jsonb_build_object('product_id', product_id, 'variant_id', variant_id, 'quantity', quantity, 'goods', 1000, 'fees', 0, 'duty', 0, 'vat', 0, 'landed_cost', 1000,
    'old_price', CASE product_id WHEN towel THEN 26000 WHEN sheet THEN 50000 WHEN old THEN 9000 ELSE 0 END, 'new_price', CASE product_id WHEN quilt THEN CASE WHEN variant_id = q_big THEN 70000 ELSE 60000 END WHEN towel THEN 26000 WHEN sheet THEN 50000 ELSE 9000 END))
    FROM public.purchase_order_items WHERE purchase_order_id = po AND received_quantity > 0));
  RESET ROLE;
  SELECT format('%s %s %s', is_active, is_online, price) INTO code FROM public.products WHERE id = quilt;
  IF code <> 't t 60000' THEN RAISE EXCEPTION 'The quilt is not in the shop: %', code; END IF;
  IF (SELECT stock_quantity FROM public.products WHERE id = quilt) <> 10 THEN RAISE EXCEPTION 'Stock of the quilt is wrong'; END IF;
  SELECT format('%s %s', is_active, is_online) INTO code FROM public.products WHERE id = old;
  IF code <> 't f' THEN RAISE EXCEPTION 'The vase has no photo: %', code; END IF;
  IF (SELECT is_active FROM public.products WHERE id = lamp) OR (SELECT live_at FROM public.pending_products WHERE product_id = lamp) IS NOT NULL THEN RAISE EXCEPTION 'The lamp never came'; END IF;
  RAISE NOTICE 'products before arrival: all checks passed';
END $tests$;
ROLLBACK;
