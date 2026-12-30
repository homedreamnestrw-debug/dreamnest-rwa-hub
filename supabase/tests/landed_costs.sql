-- Run with a migration-capable connection. Everything is rolled back.
BEGIN;
DO $tests$
DECLARE
  boss uuid := gen_random_uuid(); keeper uuid := gen_random_uuid(); buyer uuid := gen_random_uuid();
  store uuid; sup uuid; towel uuid; sheet uuid; king uuid; po uuid; s uuid; sale uuid; item uuid; king_item uuid; lines jsonb; n bigint; m bigint; blocked boolean; q text;
BEGIN
  INSERT INTO auth.users(id, email, email_confirmed_at) VALUES
    (boss, 'boss@example.invalid', now()), (keeper, 'keeper@example.invalid', now()), (buyer, 'buyer@example.invalid', now());
  INSERT INTO public.user_roles(user_id, role) VALUES (boss, 'admin'), (keeper, 'stock_manager');
  INSERT INTO public.stock_locations(name, is_active) VALUES ('Store room test', true) RETURNING id INTO store;
  INSERT INTO public.suppliers(name) VALUES ('Supplier test') RETURNING id INTO sup;
  INSERT INTO public.products(name, slug, price, cost_price, is_active) VALUES ('Towel', 'towel-lc-test', 26000, 10000, true) RETURNING id INTO towel;
  INSERT INTO public.products(name, slug, price, cost_price, is_active) VALUES ('Sheet', 'sheet-lc-test', 50000, 20000, true) RETURNING id INTO sheet;
  INSERT INTO public.product_variants(product_id, variant_name) VALUES (sheet, 'King') RETURNING id INTO king;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', boss, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', boss::text, true);
  PERFORM public.change_stock(towel, store, 'count', NULL, NULL, 15);
  PERFORM public.change_stock(sheet, store, 'count', king, NULL, 1);

  -- Five towels and the only sheet are sold at the old cost. That takes them off the stock.
  INSERT INTO public.orders(channel, status, total, customer_id, location_id) VALUES ('in_store', 'delivered', 0, buyer, store) RETURNING id INTO sale;
  INSERT INTO public.order_items(order_id, product_id, quantity, unit_price, total) VALUES (sale, towel, 5, 26000, 130000) RETURNING id INTO item;
  INSERT INTO public.order_items(order_id, product_id, variant_id, quantity, unit_price, total) VALUES (sale, sheet, king, 1, 50000, 50000) RETURNING id INTO king_item;

  SET LOCAL ROLE authenticated;
  po := public.save_purchase_order(sup, jsonb_build_array(jsonb_build_object('product_id', towel, 'quantity', 30, 'unit_cost', 9000), jsonb_build_object('product_id', sheet, 'variant_id', king, 'quantity', 4, 'unit_cost', 15000)));
  s := public.save_shipment('{}', ARRAY[po]);
  -- The expected day goes to the orders, and leaves them when it is taken off.
  PERFORM public.save_shipment('{"expected_arrival":"2030-01-05"}', ARRAY[po], s);
  IF NOT EXISTS (SELECT 1 FROM public.purchase_orders WHERE id = po AND expected_delivery = '2030-01-05') THEN RAISE EXCEPTION 'Expected day not copied'; END IF;
  PERFORM public.save_shipment('{}', ARRAY[po], s);
  IF EXISTS (SELECT 1 FROM public.purchase_orders WHERE id = po AND expected_delivery IS NOT NULL) THEN RAISE EXCEPTION 'Expected day stayed on the order'; END IF;
  INSERT INTO public.shipment_costing(shipment_id, settings) VALUES (s, '{"by":"percent"}');
  lines := jsonb_build_array(
    jsonb_build_object('product_id', towel, 'quantity', 30, 'goods', 9000, 'fees', 3000, 'duty', 1000, 'vat', 1000, 'landed_cost', 14000, 'old_price', 26000, 'new_price', 28000),
    jsonb_build_object('product_id', sheet, 'variant_id', king, 'quantity', 4, 'landed_cost', 30000, 'old_price', 50000, 'new_price', 59000));
  blocked := false;
  BEGIN PERFORM public.approve_shipment_costs(s, lines); EXCEPTION WHEN raise_exception THEN blocked := true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Approved before the goods were received'; END IF;
  PERFORM public.receive_delivery(po, store, (SELECT jsonb_agg(jsonb_build_object('item_id', id, 'quantity', quantity, 'before', 0)) FROM public.purchase_order_items WHERE purchase_order_id = po), false);

  -- Refused, and nothing changes: one product left out, another quantity, an old price that is not the present one, no price.
  FOREACH q IN ARRAY ARRAY[
    format('SELECT public.approve_shipment_costs(%L, %L)', s, jsonb_build_array(lines->0)),
    format('SELECT public.approve_shipment_costs(%L, %L)', s, jsonb_set(lines, '{1,quantity}', '5')),
    format('SELECT public.approve_shipment_costs(%L, %L)', s, jsonb_set(lines, '{1,old_price}', '1')),
    format('SELECT public.approve_shipment_costs(%L, %L)', s, jsonb_set(lines, '{1,new_price}', '0')),
    format('SELECT public.approve_shipment_costs(%L, %L)', s, jsonb_build_array(lines->0, lines->0)),
    format('INSERT INTO public.shipment_costs(shipment_id, item_id, quantity, goods, fees, duty, vat, landed_cost, old_pieces, old_cost, new_cost, old_price, new_price) VALUES (%L, %L, 1,1,1,1,1,1,1,1,1,1,1)', s, towel),
    format('INSERT INTO public.order_item_costs(order_item_id, unit_cost) VALUES (%L, 1)', item)
  ] LOOP
    blocked := false;
    BEGIN EXECUTE q; EXCEPTION WHEN raise_exception OR insufficient_privilege THEN blocked := true; END;
    IF NOT blocked THEN RAISE EXCEPTION 'Not refused: %', q; END IF;
  END LOOP;
  SELECT cost_price INTO n FROM public.get_admin_products_with_costs() WHERE id = towel; IF n <> 10000 THEN RAISE EXCEPTION 'A refused approval changed a cost: %', n; END IF;

  IF public.approve_shipment_costs(s, lines) <> 2 THEN RAISE EXCEPTION 'Not both products'; END IF;
  -- 10 at 10,000 and 30 at 14,000.
  SELECT cost_price, price INTO n, m FROM public.get_admin_products_with_costs() WHERE id = towel; IF n <> 13000 OR m <> 28000 THEN RAISE EXCEPTION 'Towel: % %', n, m; END IF;
  SELECT cost_price, price_override INTO n, m FROM public.get_admin_variants_with_costs() WHERE id = king; IF n <> 30000 OR m <> 59000 THEN RAISE EXCEPTION 'King: % %', n, m; END IF;
  SELECT unit_cost INTO n FROM public.order_item_costs WHERE order_item_id = item; IF n IS DISTINCT FROM 10000 THEN RAISE EXCEPTION 'Past sale: %', n; END IF;
  SELECT unit_cost INTO n FROM public.order_item_costs WHERE order_item_id = king_item; IF n IS DISTINCT FROM 20000 THEN RAISE EXCEPTION 'Past sale of an option: %', n; END IF;

  -- A late expense: approving again starts from before the shipment, and past sales stay.
  lines := jsonb_set(jsonb_set(jsonb_set(lines, '{0,landed_cost}', '18000'), '{0,old_price}', '28000'), '{1,old_price}', '59000');
  PERFORM public.approve_shipment_costs(s, lines);
  SELECT cost_price INTO n FROM public.get_admin_products_with_costs() WHERE id = towel; IF n <> 16000 THEN RAISE EXCEPTION 'Approved again: %', n; END IF;
  SELECT unit_cost INTO n FROM public.order_item_costs WHERE order_item_id = item; IF n <> 10000 THEN RAISE EXCEPTION 'Past sale moved: %', n; END IF;
  -- Not over a cost that somebody typed later.
  UPDATE public.products SET cost_price = 17000 WHERE id = towel;
  blocked := false;
  BEGIN PERFORM public.approve_shipment_costs(s, lines); EXCEPTION WHEN raise_exception THEN blocked := true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'A cost typed later was overwritten'; END IF;

  -- Only admins see and approve costs; a customer sees nothing of them on an own order.
  FOREACH item IN ARRAY ARRAY[keeper, buyer] LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', item, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', item::text, true);
    SELECT (SELECT count(*) FROM public.shipment_costing) + (SELECT count(*) FROM public.shipment_costs) + (SELECT count(*) FROM public.order_item_costs) INTO n;
    IF n <> 0 THEN RAISE EXCEPTION 'Costs are visible'; END IF;
    blocked := false;
    BEGIN PERFORM public.approve_shipment_costs(s, lines); EXCEPTION WHEN insufficient_privilege THEN blocked := true; END;
    IF NOT blocked THEN RAISE EXCEPTION 'Approved without being an admin'; END IF;
  END LOOP;
  RAISE NOTICE 'Landed costs: all tests passed';
END $tests$;
ROLLBACK;
