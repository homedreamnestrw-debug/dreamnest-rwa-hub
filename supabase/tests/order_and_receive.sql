-- Run with a migration-capable connection. Everything is rolled back.
BEGIN;
DO $tests$
DECLARE
  boss uuid := gen_random_uuid(); seller uuid := gen_random_uuid(); keeper uuid := gen_random_uuid();
  store uuid; sup uuid; pillow uuid; sheets uuid; king uuid; o uuid; o2 uuid; a uuid; b uuid; m record; r text; msg text; blocked boolean; items jsonb;
BEGIN
  INSERT INTO auth.users(id, email, email_confirmed_at) VALUES
    (boss, 'boss@example.invalid', now()), (seller, 'seller@example.invalid', now()), (keeper, 'keeper@example.invalid', now());
  INSERT INTO public.user_roles(user_id, role) VALUES (boss, 'admin'), (seller, 'staff'), (keeper, 'stock_manager');
  INSERT INTO public.stock_locations(name, is_active) VALUES ('Store room test', true) RETURNING id INTO store;
  INSERT INTO public.suppliers(name) VALUES ('Supplier test') RETURNING id INTO sup;
  INSERT INTO public.products(name, slug, price, is_active) VALUES ('Pillow', 'pillow-po-test', 1000, true) RETURNING id INTO pillow;
  INSERT INTO public.products(name, slug, price, is_active) VALUES ('Sheets', 'sheets-po-test', 1000, true) RETURNING id INTO sheets;
  INSERT INTO public.product_variants(product_id, variant_name) VALUES (sheets, 'King') RETURNING id INTO king;
  items := jsonb_build_array(jsonb_build_object('product_id', pillow, 'quantity', 10, 'unit_cost', 500),
                             jsonb_build_object('product_id', sheets, 'variant_id', king, 'quantity', 5, 'unit_cost', 1000));

  -- Someone who only sells cannot order or receive.
  PERFORM set_config('request.jwt.claim.sub', seller::text, true);
  SET LOCAL ROLE authenticated;
  blocked := false;
  BEGIN PERFORM public.save_purchase_order(sup, items); EXCEPTION WHEN insufficient_privilege THEN blocked := true; END;
  ASSERT blocked, 'sellers cannot order';

  PERFORM set_config('request.jwt.claim.sub', keeper::text, true);
  o := public.save_purchase_order(sup, items, p_vat => true, p_expected_delivery => '2027-01-10');
  o2 := public.save_purchase_order(sup, items);
  SELECT * INTO m FROM public.purchase_orders WHERE id = o;
  ASSERT m.subtotal = 10000 AND m.tax = 1800 AND m.total = 11800 AND m.status = 'draft' AND m.created_by = keeper, 'sums';
  ASSERT (SELECT right(x.po_number, 4)::int - right(m.po_number, 4)::int FROM public.purchase_orders x WHERE x.id = o2) = 1, 'numbers follow each other';
  ASSERT (SELECT count(*) FROM public.get_admin_products_with_costs() WHERE supplier_id = sup) = 2, 'the products learn their supplier';
  PERFORM public.save_purchase_order(sup, items || jsonb_build_object('product_id', pillow, 'quantity', 1, 'unit_cost', 0), o);
  ASSERT (SELECT count(*) FROM public.purchase_order_items WHERE purchase_order_id = o) = 3 AND (SELECT tax FROM public.purchase_orders WHERE id = o) = 0, 'an order can be changed';
  PERFORM public.save_purchase_order(sup, items, o);
  SELECT id INTO a FROM public.purchase_order_items WHERE purchase_order_id = o AND product_id = pillow;
  SELECT id INTO b FROM public.purchase_order_items WHERE purchase_order_id = o AND variant_id = king;

  -- Refused: no size, another product's size, zero, a guess of "received", nothing arrived, a line of another order.
  FOREACH r IN ARRAY ARRAY[
    format('SELECT public.save_purchase_order(%L, %L)', sup, jsonb_build_array(jsonb_build_object('product_id', sheets, 'quantity', 1, 'unit_cost', 1))),
    format('SELECT public.save_purchase_order(%L, %L)', sup, jsonb_build_array(jsonb_build_object('product_id', pillow, 'variant_id', king, 'quantity', 1, 'unit_cost', 1))),
    format('SELECT public.save_purchase_order(%L, %L)', sup, jsonb_build_array(jsonb_build_object('product_id', pillow, 'quantity', 0, 'unit_cost', 1))),
    format('SELECT public.save_purchase_order(%L, %L)', sup, '[]'),
    format('UPDATE public.purchase_orders SET status = %L WHERE id = %L', 'received', o),
    format('SELECT public.receive_delivery(%L, %L, %L, true)', o, store, '[]'),
    format('SELECT public.receive_delivery(%L, %L, %L)', o2, store, jsonb_build_array(jsonb_build_object('item_id', a, 'quantity', 1, 'before', 0))),
    format('SELECT public.receive_delivery(%L, %L, %L)', o, store, jsonb_build_array(jsonb_build_object('item_id', a, 'quantity', -1, 'before', 0)))
  ] LOOP
    blocked := false;
    BEGIN EXECUTE r; EXCEPTION WHEN OTHERS THEN blocked := true; END;
    ASSERT blocked, 'must be refused: ' || r;
  END LOOP;

  -- Part arrives: the stock goes up, the order stays open and locked; the same entry twice is refused.
  UPDATE public.purchase_orders SET status = 'sent' WHERE id = o;
  items := jsonb_build_array(jsonb_build_object('item_id', a, 'quantity', 10, 'before', 0), jsonb_build_object('item_id', b, 'quantity', 3, 'before', 0));
  ASSERT public.receive_delivery(o, store, items) = 'sent', 'stays open for the missing pieces';
  ASSERT (SELECT stock_quantity FROM public.products WHERE id = pillow) = 10 AND (SELECT stock_quantity FROM public.product_variants WHERE id = king) = 3, 'stock went up';
  SELECT * INTO m FROM public.stock_movements WHERE product_id = pillow;
  ASSERT m.cause = 'delivery' AND m.performed_by = keeper AND m.reason LIKE 'Order PO-%', 'history names the order';
  FOREACH r IN ARRAY ARRAY[
    format('SELECT public.receive_delivery(%L, %L, %L)', o, store, items),
    format('UPDATE public.purchase_orders SET status = %L WHERE id = %L', 'cancelled', o),
    format('SELECT public.save_purchase_order(%L, %L, %L)', sup, jsonb_build_array(jsonb_build_object('product_id', pillow, 'quantity', 1, 'unit_cost', 1)), o)
  ] LOOP
    blocked := false;
    BEGIN EXECUTE r; EXCEPTION WHEN OTHERS THEN blocked := true; END;
    ASSERT blocked, 'must be refused: ' || r;
  END LOOP;
  ASSERT (SELECT stock_quantity FROM public.products WHERE id = pillow) = 10, 'nothing counted twice';
  RESET ROLE;
  ASSERT EXISTS (SELECT 1 FROM public.calendar_events WHERE linked_entity_id = o) = false, 'no date, no reminder';
  SET LOCAL ROLE authenticated;

  -- The rest does not come: close it.
  ASSERT public.receive_delivery(o, store, '[]', true) = 'received', 'closed';
  blocked := false;
  BEGIN UPDATE public.purchase_orders SET status = 'sent' WHERE id = o; EXCEPTION WHEN OTHERS THEN blocked := true; END;
  ASSERT blocked, 'a received order stays received';
  UPDATE public.purchase_orders SET status = 'cancelled' WHERE id = o2;

  -- Deleting a stock row leaves a line; deleting the product works as before.
  DELETE FROM public.product_stock WHERE product_id = pillow AND location_id = store;
  DELETE FROM public.variant_stock WHERE variant_id = king AND location_id = store;
  ASSERT (SELECT count(*) FROM public.stock_movements WHERE cause = 'direct' AND new_stock = 0 AND
    (product_id = pillow AND quantity = -10 OR variant_id = king AND product_id = sheets AND quantity = -3)) = 2, 'a deleted row is logged';
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  PERFORM public.change_stock(sheets, store, 'delivery', king, 4);
  RAISE NOTICE 'order_and_receive passed';
END $tests$;
ROLLBACK;
