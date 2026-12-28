-- Run with a migration-capable connection. Everything is rolled back.
BEGIN;
DO $tests$
DECLARE
  boss uuid := gen_random_uuid(); seller uuid := gen_random_uuid(); shopper uuid := gen_random_uuid();
  room uuid; store uuid; pillow uuid; sheets uuid; king uuid; queen uuid; v_order uuid; m record; r text; blocked boolean; msg text; n integer;
BEGIN
  INSERT INTO auth.users(id, email, email_confirmed_at) VALUES
    (boss, 'boss@example.invalid', now()), (seller, 'seller@example.invalid', now()), (shopper, 'shopper@example.invalid', now());
  INSERT INTO public.user_roles(user_id, role) VALUES (boss, 'admin'), (seller, 'staff');
  UPDATE public.stock_locations SET is_active = false WHERE is_active;
  INSERT INTO public.stock_locations(name, is_active, created_at) VALUES ('Showroom', true, '2020-01-01') RETURNING id INTO room;
  INSERT INTO public.stock_locations(name, is_active, created_at) VALUES ('Store room', true, '2020-01-02') RETURNING id INTO store;
  INSERT INTO public.products(name, slug, price, low_stock_threshold, is_active, is_online) VALUES ('Pillow', 'pillow-stock-test', 1000, 5, true, true) RETURNING id INTO pillow;
  INSERT INTO public.products(name, slug, price, low_stock_threshold, is_active, is_online) VALUES ('Sheets', 'sheets-stock-test', 1000, 5, true, true) RETURNING id INTO sheets;
  INSERT INTO public.product_variants(product_id, variant_name) VALUES (sheets, 'King') RETURNING id INTO king;
  INSERT INTO public.product_variants(product_id, variant_name) VALUES (sheets, 'Queen') RETURNING id INTO queen;

  -- Changing stock: by number, by count, with a cause and a name.
  PERFORM set_config('request.jwt.claim.sub', seller::text, true);
  SET LOCAL ROLE authenticated;
  ASSERT public.change_stock(pillow, store, 'delivery', p_change => 10) = 10, 'delivery adds';
  ASSERT public.change_stock(pillow, store, 'damaged', p_change => -1, p_note => ' torn ') = 9, 'damaged takes out';
  ASSERT public.change_stock(pillow, store, 'count', p_counted => 8) = 8, 'a count sets the number';
  SELECT * INTO m FROM public.stock_movements WHERE product_id = pillow AND cause = 'damaged';
  ASSERT m.quantity = -1 AND m.performed_by = seller AND m.reason = 'torn', 'the line has amount, person and note';
  ASSERT (SELECT count(*) FROM public.stock_movements WHERE product_id = pillow) = 3, 'one line for each change';
  PERFORM public.change_stock(sheets, room, 'delivery', king, 20);
  PERFORM public.change_stock(sheets, room, 'delivery', queen, 7);
  FOREACH r IN ARRAY ARRAY[
    format('SELECT public.change_stock(%L, %L, %L, p_change => -99)', pillow, store, 'lost'),
    format('SELECT public.change_stock(%L, %L, %L, p_change => 1)', sheets, store, 'delivery'),
    format('SELECT public.change_stock(%L, %L, %L, %L, 1)', pillow, store, 'delivery', king),
    format('SELECT public.change_stock(%L, %L, %L, p_change => 1)', pillow, store, 'because'),
    format('SELECT public.change_stock(%L, %L, %L)', pillow, store, 'lost'),
    'SELECT public.recount_stock()',
    format('INSERT INTO public.stock_movements(product_id, movement_type, quantity) VALUES (%L, %L, 1)', pillow, 'sale')
  ] LOOP
    blocked := false;
    BEGIN EXECUTE r; EXCEPTION WHEN OTHERS THEN blocked := true; END;
    ASSERT blocked, 'must be refused: ' || r;
  END LOOP;

  -- The history cannot be edited; a direct change still leaves a line; the total cannot be typed.
  DELETE FROM public.stock_movements WHERE product_id = pillow;
  UPDATE public.stock_movements SET quantity = 0 WHERE product_id = pillow;
  ASSERT (SELECT count(*) FROM public.stock_movements WHERE product_id = pillow AND quantity <> 0) = 3, 'history stays';
  UPDATE public.product_stock SET quantity = 12 WHERE product_id = pillow AND location_id = store;
  SELECT * INTO m FROM public.stock_movements WHERE product_id = pillow AND cause = 'direct';
  ASSERT m.previous_stock = 8 AND m.new_stock = 12 AND m.performed_by = seller, 'direct change is logged';
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  UPDATE public.products SET stock_quantity = 0 WHERE id = pillow;
  ASSERT (SELECT stock_quantity FROM public.products WHERE id = pillow) = 12, 'the total cannot be typed over';

  -- An option that sells out is reported although the product still has plenty.
  RESET ROLE;
  DELETE FROM public.notifications WHERE metadata->>'product_id' = sheets::text;
  SET LOCAL ROLE authenticated;
  PERFORM public.change_stock(sheets, room, 'lost', queen, -4);
  PERFORM public.change_stock(sheets, room, 'lost', queen, -3);
  RESET ROLE;
  ASSERT EXISTS (SELECT 1 FROM public.notifications WHERE title = 'Low stock: Sheets, Queen'), 'low option';
  ASSERT EXISTS (SELECT 1 FROM public.notifications WHERE title = 'Sold out: Sheets, Queen'), 'sold-out option';
  ASSERT (SELECT count(*) FROM public.notifications WHERE metadata->>'product_id' = sheets::text) = 2, 'no doubles';
  ASSERT (SELECT string_agg(notes, '|') FROM public.calendar_events WHERE linked_entity_id = sheets AND status = 'pending') = 'Queen: 0 left', 'one reminder names the option';
  SET LOCAL ROLE authenticated;
  PERFORM public.change_stock(sheets, room, 'delivery', queen, 9);
  RESET ROLE;
  ASSERT NOT EXISTS (SELECT 1 FROM public.calendar_events WHERE linked_entity_id = sheets AND status = 'pending'), 'restocked closes the reminder';

  -- Switching off an option or a branch updates the totals.
  UPDATE public.product_variants SET is_active = false WHERE id = queen;
  ASSERT (SELECT stock_quantity FROM public.products WHERE id = sheets) = 20, 'option off';
  UPDATE public.product_variants SET is_active = true WHERE id = queen;
  UPDATE public.stock_locations SET is_active = false WHERE id = room;
  ASSERT (SELECT stock_quantity FROM public.products WHERE id = sheets) = 0, 'branch closed';
  UPDATE public.stock_locations SET is_active = true WHERE id = room;
  ASSERT (SELECT stock_quantity FROM public.products WHERE id = sheets) = 29, 'branch open again';

  -- The pillow is only in the second branch: approval uses that one, once.
  SELECT id INTO v_order FROM public.place_online_order('{"guest_name":"x","guest_phone":"1","delivery_method":"pickup","payment_method":"cash"}',
    jsonb_build_array(jsonb_build_object('product_id', pillow, 'quantity', 2)));
  SET LOCAL ROLE authenticated;
  PERFORM public.approve_order_payment(v_order);
  ASSERT (SELECT location_id FROM public.orders WHERE id = v_order) = store, 'the order moves to the branch that has it';
  blocked := false;
  BEGIN PERFORM public.approve_order_payment(v_order); EXCEPTION WHEN OTHERS THEN blocked := SQLERRM = 'This payment was already approved'; END;
  ASSERT blocked, 'second approval is refused';
  ASSERT (SELECT stock_quantity FROM public.products WHERE id = pillow) = 10, 'stock left once';
  SELECT * INTO m FROM public.stock_movements WHERE product_id = pillow AND movement_type = 'sale';
  ASSERT m.performed_by = boss AND m.reason LIKE 'Sale, order #%', 'the sale names person and order';
  PERFORM public.cancel_order(v_order, 'changed mind', true);
  ASSERT (SELECT quantity FROM public.product_stock WHERE product_id = pillow AND location_id = store) = 12, 'cancelling puts it back in the same branch';

  -- No single branch has both: nothing changes and the message says where the stock is.
  RESET ROLE;
  SELECT id INTO v_order FROM public.place_online_order('{"guest_name":"x","guest_phone":"1","delivery_method":"pickup","payment_method":"cash"}',
    jsonb_build_array(jsonb_build_object('product_id', pillow, 'quantity', 1), jsonb_build_object('product_id', sheets, 'variant_id', king, 'quantity', 1)));
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.approve_order_payment(v_order); msg := ''; EXCEPTION WHEN OTHERS THEN msg := SQLERRM; END;
  ASSERT msg LIKE '%Showroom 0, Store room 12%' AND msg LIKE '%Sheets, King%', 'explains: ' || msg;
  ASSERT NOT (SELECT payment_approved FROM public.orders WHERE id = v_order), 'still waiting';

  -- Shoppers cannot touch or read any of it.
  PERFORM set_config('request.jwt.claim.sub', shopper::text, true);
  blocked := false;
  BEGIN PERFORM public.change_stock(pillow, store, 'delivery', p_change => 5); EXCEPTION WHEN insufficient_privilege THEN blocked := true; END;
  ASSERT blocked, 'shopper refused';
  SELECT count(*) INTO n FROM public.stock_movements;
  ASSERT n = 0, 'shopper reads no history';

  -- Deleting a product still works.
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  DELETE FROM public.products WHERE id = sheets;
  ASSERT NOT EXISTS (SELECT 1 FROM public.products WHERE id = sheets), 'product deleted';
  RESET ROLE;
  RAISE NOTICE 'correct_stock: all passed';
END $tests$;
ROLLBACK;
