-- Run with a migration-capable connection. Everything is rolled back.
BEGIN;
DO $tests$
DECLARE
  boss uuid := gen_random_uuid(); seller uuid := gen_random_uuid(); mate uuid := gen_random_uuid(); buyer uuid := gen_random_uuid();
  today date := (now() AT TIME ZONE 'Africa/Kigali')::date;
  loc uuid; p uuid; card uuid; req uuid; own uuid; q text; blocked boolean; r record;
BEGIN
  INSERT INTO auth.users(id, email, email_confirmed_at) SELECT u, u || '@example.invalid', now() FROM unnest(ARRAY[boss, seller, mate, buyer]) u;
  INSERT INTO public.user_roles(user_id, role) VALUES (boss, 'admin'), (seller, 'staff'), (mate, 'stock_manager');
  UPDATE public.profiles SET full_name = 'Seller Test' WHERE user_id = seller;
  INSERT INTO public.stock_locations(name, is_active) VALUES ('Test 1', true) RETURNING id INTO loc;
  INSERT INTO public.products(name, slug, price, is_active) VALUES ('Results test', 'results-test-x', 1000, true) RETURNING id INTO p;
  UPDATE public.product_stock SET quantity = 50 WHERE product_id = p AND location_id = loc;
  INSERT INTO public.gift_vouchers(buyer_name, recipient_name, payment_method, code, amount, balance, status, payment_approved, expires_at)
    VALUES ('Buyer', 'Friend', 'cash', 'RESULTX', 5000, 5000, 'active', true, now() + interval '1 day') RETURNING id INTO card;

  -- Asking.
  PERFORM set_config('request.jwt.claim.sub', seller::text, true);
  SET LOCAL ROLE authenticated;
  req := public.ask_days_off(today + 5, today + 7, 'Family');
  ASSERT (SELECT status FROM public.staff_days_off WHERE id = req) = 'pending', 'waits for an admin';
  ASSERT NOT EXISTS (SELECT 1 FROM public.calendar_events WHERE linked_entity_id = req), 'not on the calendar yet';
  FOREACH q IN ARRAY ARRAY[
    format('SELECT public.ask_days_off(%L, %L)', today + 7, today + 9),
    format('SELECT public.ask_days_off(%L, %L)', today + 20, today + 19),
    format('SELECT public.ask_days_off(%L, %L)', today + 20, today + 200),
    format('SELECT public.ask_days_off(%L, %L, NULL, %L)', today + 20, today + 20, mate),
    format('SELECT public.decide_days_off(%L, true)', req),
    format('SELECT public.staff_results(%L)', today),
    format('UPDATE public.staff_days_off SET status = %L', 'approved'),
    format('INSERT INTO public.staff_days_off(user_id, person, start_date, end_date) VALUES (%L, %L, %L, %L)', seller, 'x', today, today)
  ] LOOP
    blocked := false;
    BEGIN EXECUTE q; EXCEPTION WHEN OTHERS THEN blocked := true; END;
    ASSERT blocked, 'must be refused: ' || q;
  END LOOP;

  -- Someone else on the team cannot see or cancel the request; a shopper cannot ask.
  PERFORM set_config('request.jwt.claim.sub', mate::text, true);
  ASSERT (SELECT count(*) FROM public.staff_days_off) = 0, 'requests of others are private';
  BEGIN PERFORM public.cancel_days_off(req); ASSERT false, 'x'; EXCEPTION WHEN raise_exception THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub', buyer::text, true);
  BEGIN PERFORM public.ask_days_off(today, today); ASSERT false, 'x'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Approving puts it on everyone's calendar, without the reason.
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  ASSERT EXISTS (SELECT 1 FROM public.notifications WHERE user_id = boss AND metadata->>'days_off_id' = req::text), 'the admin is told';
  PERFORM public.decide_days_off(req, true);
  BEGIN PERFORM public.decide_days_off(req, false); ASSERT false, 'x'; EXCEPTION WHEN raise_exception THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub', mate::text, true);
  SELECT * INTO r FROM public.calendar_events WHERE linked_entity_id = req;
  ASSERT r.title = 'Seller Test is off' AND r.start_date = today + 5 AND r.end_date = today + 7, 'the team sees who is off';
  ASSERT to_jsonb(r)::text NOT LIKE '%Family%', 'the reason stays private';
  PERFORM set_config('request.jwt.claim.sub', seller::text, true);
  ASSERT EXISTS (SELECT 1 FROM public.notifications WHERE user_id = seller AND title = 'Your days off are approved'), 'the person is told';
  UPDATE public.calendar_events SET end_date = today + 90 WHERE linked_entity_id = req;
  ASSERT (SELECT end_date FROM public.calendar_events WHERE linked_entity_id = req) = today + 7, 'cannot stretch it on the calendar';
  PERFORM public.cancel_days_off(req);
  ASSERT NOT EXISTS (SELECT 1 FROM public.calendar_events WHERE linked_entity_id = req), 'cancelled days leave the calendar';

  -- An admin enters days for someone: approved at once, and only an admin can cancel them once they started.
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  own := public.ask_days_off(today - 1, today, 'Sick', seller);
  ASSERT (SELECT status FROM public.staff_days_off WHERE id = own) = 'approved', 'approved at once';
  PERFORM set_config('request.jwt.claim.sub', seller::text, true);
  BEGIN PERFORM public.cancel_days_off(own); ASSERT false, 'x'; EXCEPTION WHEN raise_exception THEN NULL; END;

  -- Results: 900 at a lowered price; 1000 with 200 off and 300 by eGift Card.
  PERFORM public.complete_pos_sale(jsonb_build_object('location_id', loc, 'subtotal', 900, 'total', 900, 'discount_amount', 0, 'tax_amount', 0, 'payment_status', 'paid', 'payment_method', 'cash'),
    jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 1, 'unit_price', 900, 'discount', 100, 'description', 'T')), 18);
  PERFORM public.complete_pos_sale(jsonb_build_object('location_id', loc, 'subtotal', 1000, 'total', 500, 'discount_amount', 500, 'tax_amount', 0, 'payment_status', 'paid', 'payment_method', 'cash'),
    jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 1, 'unit_price', 1000, 'discount', 0, 'description', 'T')), 18, 0, 'RESULTX', 300);
  RESET ROLE;
  INSERT INTO public.pos_day_closings(location_id, period_start, closed_at, opening_cash, cash_out, expected_cash, counted_cash, difference, cash_left, summary, closed_by)
    VALUES (loc, now(), now(), 0, 0, 1400, 1200, -200, 0, '{}', seller);
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  SELECT * INTO r FROM public.staff_results(today) x WHERE x.user_id = seller;
  ASSERT (r.sale_count, r.sales_total, r.discounts, r.closings, r.cash_difference) = (2::bigint, 1700::bigint, 300::bigint, 1::bigint, -200::bigint), 'results: ' || r::text;
  ASSERT NOT EXISTS (SELECT 1 FROM public.staff_results((today - interval '2 months')::date) x WHERE x.user_id = seller), 'only the chosen month';

  DELETE FROM auth.users WHERE id = mate;
  PERFORM public.cancel_days_off(own);
END $tests$;
ROLLBACK;
