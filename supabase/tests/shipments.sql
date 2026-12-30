-- Run with a migration-capable connection. Everything is rolled back.
BEGIN;
DO $tests$
DECLARE
  boss uuid := gen_random_uuid(); seller uuid := gen_random_uuid(); keeper uuid := gen_random_uuid();
  store uuid; sup uuid; towel uuid; o1 uuid; o2 uuid; s uuid; s2 uuid; e uuid; e2 uuid; n bigint; t text; blocked boolean; q text;
BEGIN
  INSERT INTO auth.users(id, email, email_confirmed_at) VALUES
    (boss, 'boss@example.invalid', now()), (seller, 'seller@example.invalid', now()), (keeper, 'keeper@example.invalid', now());
  INSERT INTO public.user_roles(user_id, role) VALUES (boss, 'admin'), (seller, 'staff'), (keeper, 'stock_manager');
  INSERT INTO public.stock_locations(name, is_active) VALUES ('Store room test', true) RETURNING id INTO store;
  INSERT INTO public.suppliers(name) VALUES ('Supplier test') RETURNING id INTO sup;
  INSERT INTO public.products(name, slug, price, is_active) VALUES ('Towel', 'towel-shp-test', 1000, true) RETURNING id INTO towel;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', keeper, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', keeper::text, true);
  SET LOCAL ROLE authenticated;

  -- The call of the app before this update still works, and an order in RMB keeps both amounts.
  o1 := public.save_purchase_order(p_supplier_id => sup, p_items => jsonb_build_array(jsonb_build_object('product_id', towel, 'quantity', 2, 'unit_cost', 500)));
  o2 := public.save_purchase_order(p_supplier_id => sup, p_items => jsonb_build_array(jsonb_build_object('product_id', towel, 'quantity', 100, 'unit_price', 28.5, 'supplier_name', ' 浴巾 ')), p_currency => 'CNY', p_rate => 200);
  SELECT total INTO n FROM public.purchase_orders WHERE id = o1; IF n <> 1000 THEN RAISE EXCEPTION 'RWF order: %', n; END IF;
  SELECT total INTO n FROM public.purchase_orders WHERE id = o2; IF n <> 570000 THEN RAISE EXCEPTION 'RMB order: %', n; END IF;

  SELECT supplier_name INTO t FROM public.purchase_order_items WHERE purchase_order_id = o2; IF t IS DISTINCT FROM '浴巾' THEN RAISE EXCEPTION 'Invoice name: %', t; END IF;

  s := public.save_shipment('{"cargo_company":"Cargo A","usd_rate":1450,"cny_rate":205,"expected_arrival":"2030-01-05"}', ARRAY[o1, o2]);
  SELECT total INTO n FROM public.purchase_orders WHERE id = o2 AND expected_delivery = '2030-01-05'; IF n IS DISTINCT FROM 584300 THEN RAISE EXCEPTION 'Rate of the shipment not used: %', n; END IF;
  -- Changing the order later keeps the rate of the shipment.
  PERFORM public.save_purchase_order(sup, jsonb_build_array(jsonb_build_object('product_id', towel, 'quantity', 100, 'unit_price', 30)), o2, p_currency => 'CNY', p_rate => 999);
  SELECT total INTO n FROM public.purchase_orders WHERE id = o2; IF n <> 615000 THEN RAISE EXCEPTION 'Changed order: %', n; END IF;

  PERFORM public.set_shipment_step(s, 'loaded', current_date - 1);
  SELECT count(*) INTO n FROM public.purchase_orders WHERE shipment_id = s AND status = 'sent'; IF n <> 2 THEN RAISE EXCEPTION 'Orders not marked as sent'; END IF;
  PERFORM public.set_shipment_step(s, 'loaded', NULL);
  SELECT count(*) INTO n FROM public.shipment_steps WHERE shipment_id = s; IF n <> 0 THEN RAISE EXCEPTION 'Mark not taken off'; END IF;

  -- Money: admins only. It follows the rate, unless it has its own.
  blocked := false;
  BEGIN INSERT INTO public.expenses(category, amount, shipment_id, shipment_part, currency) VALUES ('Rent', 1, s, 'source', 'RWF');
  EXCEPTION WHEN insufficient_privilege THEN blocked := true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'A stock manager recorded money'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', boss, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', boss::text, true);
  INSERT INTO public.expenses(category, amount, shipment_id, shipment_part, currency, foreign_amount) VALUES ('Rent', 1, s, 'source', 'USD', 640) RETURNING id, amount, category INTO e, n, t;
  IF n <> 928000 OR t <> 'Stock payment' THEN RAISE EXCEPTION 'USD payment: % %', n, t; END IF;
  INSERT INTO public.expenses(category, amount, shipment_id, shipment_part, currency, foreign_amount, own_rate) VALUES ('Rent', 2600000, s, 'supplier', 'CNY', 12560, true) RETURNING id INTO e2;
  PERFORM public.save_shipment('{"usd_rate":1500,"cny_rate":210}', ARRAY[o1, o2], s);
  SELECT amount INTO n FROM public.expenses WHERE id = e; IF n <> 960000 THEN RAISE EXCEPTION 'Payment did not follow the rate: %', n; END IF;
  SELECT amount INTO n FROM public.expenses WHERE id = e2; IF n <> 2600000 THEN RAISE EXCEPTION 'Own rate was lost: %', n; END IF;
  INSERT INTO public.expenses(category, amount, currency, foreign_amount) VALUES ('Rent', 5, 'USD', 5) RETURNING currency, category INTO q, t;
  IF q IS NOT NULL OR t <> 'Rent' THEN RAISE EXCEPTION 'An ordinary expense changed'; END IF;

  FOREACH q IN ARRAY ARRAY[
    format('SELECT public.set_shipment_step(%L, ''in_stock'', current_date)', s),
    format('SELECT public.set_shipment_step(%L, ''paid'', current_date + 2)', s),
    format('SELECT public.save_shipment(''{}'', ARRAY[%L]::uuid[])', o1),
    format('SELECT public.save_shipment(''{"usd_rate":null}'', ARRAY[%L]::uuid[], %L)', o1, s),
    format('SELECT public.delete_shipment(%L)', s),
    format('INSERT INTO public.expenses(category, amount, shipment_id, shipment_part, currency) VALUES (''Rent'', 1, %L, ''source'', ''USD'')', s),
    format('INSERT INTO public.shipment_steps(shipment_id, step, happened_on) VALUES (%L, ''paid'', current_date)', s)
  ] LOOP
    blocked := false;
    BEGIN EXECUTE q; EXCEPTION WHEN raise_exception OR insufficient_privilege OR check_violation OR not_null_violation THEN blocked := true; END;
    IF NOT blocked THEN RAISE EXCEPTION 'Allowed: %', q; END IF;
  END LOOP;

  -- A rate in use can only be changed by an admin.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', keeper, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', keeper::text, true);
  blocked := false;
  BEGIN PERFORM public.save_shipment('{"usd_rate":1,"cny_rate":210}', ARRAY[o1, o2], s); EXCEPTION WHEN raise_exception THEN blocked := true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'A stock manager changed the rate of a payment'; END IF;

  -- In stock by itself, once every order is received.
  PERFORM public.receive_delivery(o1, store, (SELECT jsonb_agg(jsonb_build_object('item_id', id, 'quantity', 2, 'before', 0)) FROM public.purchase_order_items WHERE purchase_order_id = o1));
  IF EXISTS (SELECT 1 FROM public.shipment_steps WHERE shipment_id = s AND step = 'in_stock') THEN RAISE EXCEPTION 'In stock too early'; END IF;
  PERFORM public.receive_delivery(o2, store, (SELECT jsonb_agg(jsonb_build_object('item_id', id, 'quantity', 90, 'before', 0)) FROM public.purchase_order_items WHERE purchase_order_id = o2), true);
  IF NOT EXISTS (SELECT 1 FROM public.shipment_steps WHERE shipment_id = s AND step = 'in_stock') THEN RAISE EXCEPTION 'Not in stock'; END IF;

  s2 := public.save_shipment('{}', '{}');
  INSERT INTO public.shipment_files(shipment_id, path, name) VALUES (s2, s2 || '/a.jpg', 'a.jpg');
  PERFORM public.delete_shipment(s2);

  -- Sales staff see nothing of it.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', seller::text, true);
  SELECT count(*) INTO n FROM public.shipments; IF n <> 0 THEN RAISE EXCEPTION 'Sales staff see shipments'; END IF;
  blocked := false;
  BEGIN PERFORM public.save_shipment('{}', '{}'); EXCEPTION WHEN insufficient_privilege THEN blocked := true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Sales staff made a shipment'; END IF;
  RAISE NOTICE 'shipments: all checks passed';
END $tests$;
ROLLBACK;
