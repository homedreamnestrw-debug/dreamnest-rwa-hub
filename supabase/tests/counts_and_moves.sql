-- Run with a migration-capable connection. Everything is rolled back.
BEGIN;
DO $tests$
DECLARE
  seller uuid := gen_random_uuid(); far uuid := gen_random_uuid(); shopper uuid := gen_random_uuid();
  room uuid; store uuid; cat uuid; pillow uuid; sheets uuid; king uuid; c uuid; t uuid; l uuid; r text; blocked boolean; n integer;
BEGIN
  INSERT INTO auth.users(id, email, email_confirmed_at) VALUES
    (seller, 'seller@example.invalid', now()), (far, 'far@example.invalid', now()), (shopper, 'shopper@example.invalid', now());
  INSERT INTO public.user_roles(user_id, role) VALUES (seller, 'staff'), (far, 'staff');
  UPDATE public.stock_locations SET is_active = false;
  INSERT INTO public.stock_locations(name, is_active) VALUES ('Showroom T', true) RETURNING id INTO room;
  INSERT INTO public.stock_locations(name, is_active) VALUES ('Store room T', true) RETURNING id INTO store;
  UPDATE public.profiles SET assigned_location_id = room WHERE user_id = far;
  INSERT INTO public.categories(name, slug) VALUES ('Bedding T', 'bedding-count-test') RETURNING id INTO cat;
  INSERT INTO public.products(name, slug, price, is_active, category_id, low_stock_threshold) VALUES ('Pillow', 'pillow-count-test', 1000, true, cat, 5) RETURNING id INTO pillow;
  INSERT INTO public.products(name, slug, price, is_active, category_id) VALUES ('Sheets', 'sheets-count-test', 1000, true, cat) RETURNING id INTO sheets;
  INSERT INTO public.product_variants(product_id, variant_name) VALUES (sheets, 'King') RETURNING id INTO king;
  PERFORM set_config('request.jwt.claim.sub', seller::text, true);
  SET LOCAL ROLE authenticated;
  PERFORM public.change_stock(pillow, room, 'delivery', p_change => 8);
  PERFORM public.change_stock(sheets, room, 'delivery', king, 3);

  -- A count: a sale made after counting is kept; what is not counted is not touched.
  c := public.start_stock_count(room, cat);
  ASSERT public.start_stock_count(room, cat) = c, 'the same shelf is continued';
  PERFORM public.count_stock_line(c, pillow, NULL, 9);
  PERFORM public.count_stock_line(c, pillow, NULL, 7);
  PERFORM public.count_stock_line(c, sheets, king, 0);
  PERFORM public.count_stock_line(c, sheets, king, NULL);
  ASSERT (SELECT count(*) FROM public.stock_count_lines WHERE count_id = c) = 1, 'a line can be taken out';
  PERFORM public.change_stock(pillow, room, 'used_in_shop', p_change => -2);
  FOREACH r IN ARRAY ARRAY[
    format('SELECT public.count_stock_line(%L, %L, NULL, 1)', c, sheets),
    format('SELECT public.count_stock_line(%L, %L, NULL, -1)', c, pillow),
    format('UPDATE public.stock_counts SET status = %L', 'done'),
    format('SELECT public.put_stock(%L, NULL, %L, 5, %L, NULL)', pillow, room, 'adjustment')
  ] LOOP
    blocked := false;
    BEGIN EXECUTE r; EXCEPTION WHEN OTHERS THEN blocked := true; END;
    ASSERT blocked, 'must be refused: ' || r;
  END LOOP;
  ASSERT public.finish_stock_count(c) = 1, 'one correction';
  ASSERT (SELECT quantity FROM public.product_stock WHERE product_id = pillow AND location_id = room) = 5, '8 in the system, 7 counted, 2 used later: 5';
  ASSERT (SELECT quantity FROM public.variant_stock WHERE variant_id = king AND location_id = room) = 3, 'not counted, not touched';
  ASSERT EXISTS (SELECT 1 FROM public.stock_movements WHERE product_id = pillow AND cause = 'count' AND quantity = -1 AND performed_by = seller AND reason = 'Shelf count: Bedding T'), 'history';
  blocked := false;
  BEGIN PERFORM public.finish_stock_count(c); EXCEPTION WHEN OTHERS THEN blocked := true; END;
  ASSERT blocked, 'not twice';

  -- A move: out at once, in on arrival, and no "sold out" alert on the way.
  RESET ROLE; DELETE FROM public.notifications; SET LOCAL ROLE authenticated;
  t := public.send_stock(room, store, jsonb_build_array(jsonb_build_object('product_id', pillow, 'quantity', 5), jsonb_build_object('product_id', sheets, 'variant_id', king, 'quantity', 2)));
  ASSERT (SELECT stock_quantity FROM public.products WHERE id = pillow) = 0, 'not for sale on the way';
  RESET ROLE;
  ASSERT NOT EXISTS (SELECT 1 FROM public.notifications WHERE title LIKE 'Sold out%' OR title LIKE 'Low stock%'), 'no false alert';
  ASSERT EXISTS (SELECT 1 FROM public.notifications WHERE title = '7 pieces on the way to Store room T'), 'the team is told';
  -- Somebody tied to the showroom cannot confirm for the store room.
  PERFORM set_config('request.jwt.claim.sub', far::text, true); SET LOCAL ROLE authenticated;
  blocked := false;
  BEGIN PERFORM public.receive_stock_move(t); EXCEPTION WHEN insufficient_privilege THEN blocked := true; END;
  ASSERT blocked, 'only the branch it goes to confirms';
  PERFORM set_config('request.jwt.claim.sub', seller::text, true);
  SELECT id INTO l FROM public.stock_transfer_lines WHERE transfer_id = t AND variant_id = king;
  blocked := false;
  BEGIN PERFORM public.receive_stock_move(t, jsonb_build_array(jsonb_build_object('line_id', l, 'quantity', 3))); EXCEPTION WHEN OTHERS THEN blocked := true; END;
  ASSERT blocked, 'every line, and not more than was sent';
  PERFORM public.receive_stock_move(t, (SELECT jsonb_agg(jsonb_build_object('line_id', id, 'quantity', quantity - 1)) FROM public.stock_transfer_lines WHERE transfer_id = t));
  ASSERT (SELECT array_agg(quantity ORDER BY location_id = store) FROM public.product_stock WHERE product_id = pillow AND location_id IN (room, store)) = ARRAY[1, 4], 'the missing one is back';
  ASSERT (SELECT stock_quantity FROM public.product_variants WHERE id = king) = 3, 'nothing disappeared';

  -- Lost on the way, already there, and called off.
  t := public.send_stock(store, room, jsonb_build_array(jsonb_build_object('product_id', pillow, 'quantity', 4)));
  PERFORM public.receive_stock_move(t, (SELECT jsonb_agg(jsonb_build_object('line_id', id, 'quantity', 3)) FROM public.stock_transfer_lines WHERE transfer_id = t), true);
  ASSERT (SELECT stock_quantity FROM public.products WHERE id = pillow) = 4, 'one lost';
  ASSERT EXISTS (SELECT 1 FROM public.stock_movements WHERE product_id = pillow AND cause = 'lost' AND quantity = -1 AND location_id = store), 'written off';
  t := public.send_stock(room, store, jsonb_build_array(jsonb_build_object('product_id', pillow, 'quantity', 4)), true);
  ASSERT (SELECT status FROM public.stock_transfers WHERE id = t) = 'arrived' AND (SELECT quantity FROM public.product_stock WHERE product_id = pillow AND location_id = store) = 4, 'already there';
  t := public.send_stock(store, room, jsonb_build_array(jsonb_build_object('product_id', pillow, 'quantity', 1)));
  PERFORM public.cancel_stock_move(t);
  ASSERT (SELECT quantity FROM public.product_stock WHERE product_id = pillow AND location_id = store) = 4, 'back again';
  FOREACH r IN ARRAY ARRAY[
    format('SELECT public.receive_stock_move(%L)', t),
    format('SELECT public.send_stock(%L, %L, %L)', store, room, jsonb_build_array(jsonb_build_object('product_id', pillow, 'quantity', 5))),
    format('SELECT public.send_stock(%L, %L, %L)', store, store, jsonb_build_array(jsonb_build_object('product_id', pillow, 'quantity', 1)))
  ] LOOP
    blocked := false;
    BEGIN EXECUTE r; EXCEPTION WHEN OTHERS THEN blocked := true; END;
    ASSERT blocked, 'must be refused: ' || r;
  END LOOP;

  -- Alerts work again after a move.
  PERFORM public.change_stock(pillow, store, 'lost', p_change => -4);
  RESET ROLE;
  ASSERT EXISTS (SELECT 1 FROM public.notifications WHERE title = 'Sold out: Pillow'), 'a real sold out is reported';

  -- Shoppers see and do nothing here.
  PERFORM set_config('request.jwt.claim.sub', shopper::text, true); SET LOCAL ROLE authenticated;
  SELECT (SELECT count(*) FROM public.stock_counts) + (SELECT count(*) FROM public.stock_transfers) INTO n;
  ASSERT n = 0, 'shoppers see nothing';
  blocked := false;
  BEGIN PERFORM public.start_stock_count(room); EXCEPTION WHEN insufficient_privilege THEN blocked := true; END;
  ASSERT blocked, 'shoppers cannot count';
  RAISE NOTICE 'counts_and_moves passed';
END $tests$;
ROLLBACK;
