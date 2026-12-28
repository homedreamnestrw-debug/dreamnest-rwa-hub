-- Tests for eGift Cards. Makes its own rows and rolls everything back.
BEGIN;
DO $t$
DECLARE
  l uuid; k uuid := gen_random_uuid(); j jsonb; before bigint; closing public.pos_day_closings;
  a uuid := gen_random_uuid(); s uuid := gen_random_uuid(); c uuid := gen_random_uuid(); o uuid := gen_random_uuid(); r record; v_code text;
  card jsonb := '{"amount":"100000","buyer_name":"A","buyer_phone":"0780000001","recipient_name":"B"}';
BEGIN
  INSERT INTO auth.users(id, email) VALUES (a, 'egift-a@test.rw'), (s, 'egift-s@test.rw');
  DELETE FROM public.user_roles WHERE user_id IN (a, s);
  INSERT INTO public.user_roles(user_id, role) VALUES (a, 'admin'), (s, 'staff');
  UPDATE public.business_settings SET vouchers_enabled = true;

  -- A guest buys, twice with the same id, and does not see the code yet.
  SET LOCAL ROLE anon;
  PERFORM public.buy_egift_card(c, card); PERFORM public.buy_egift_card(c, card);
  SELECT * INTO r FROM public.my_egift_card(c::text);
  ASSERT r.status = 'pending' AND r.code IS NULL AND r.amount = 100000 AND r.recipient_name = 'B', 'waiting card';
  BEGIN PERFORM public.buy_egift_card(gen_random_uuid(), card || '{"amount":"10"}'); ASSERT false, 'small amount'; EXCEPTION WHEN raise_exception THEN NULL; END;
  BEGIN INSERT INTO public.gift_vouchers(code, amount, balance, buyer_name, recipient_name, payment_method, expires_at) VALUES ('X', 1, 0, 'a', 'b', 'x', now()); ASSERT false, 'direct insert';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  ASSERT (SELECT count(*) FROM public.gift_vouchers WHERE id = c) = 1, 'one card';

  -- Only an admin approves, and only once.
  PERFORM set_config('request.jwt.claim.sub', s::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.decide_egift_card(c, true); ASSERT false, 'staff approved'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', a::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  v_code := public.decide_egift_card(c, true, '48213');
  BEGIN PERFORM public.decide_egift_card(c, true); ASSERT false, 'approved twice'; EXCEPTION WHEN raise_exception THEN NULL; END;
  BEGIN UPDATE public.gift_vouchers SET balance = 1 WHERE id = c; ASSERT false, 'direct update'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  SELECT * INTO r FROM public.gift_vouchers WHERE id = c;
  ASSERT r.balance = 100000 AND r.payment_approved_by = a AND r.payment_reference = '48213', 'approved card';

  -- Used up, then the order is cancelled: the money is back, once.
  INSERT INTO public.orders(id, channel, status, subtotal, discount_amount, total, payment_method, payment_status)
    VALUES (o, 'online', 'pending', 100000, 100000, 0, 'voucher', 'unpaid');
  PERFORM public.redeem_voucher(v_code, o, 100000);
  ASSERT (SELECT status FROM public.gift_vouchers WHERE id = c) = 'redeemed', 'used up';
  BEGIN DELETE FROM public.orders WHERE id = o; ASSERT false, 'deleted'; EXCEPTION WHEN raise_exception THEN NULL; END;
  SET LOCAL ROLE authenticated; PERFORM public.cancel_order(o, 'Changed mind'); RESET ROLE;
  SELECT * INTO r FROM public.gift_vouchers WHERE id = c;
  ASSERT r.balance = 100000 AND r.status = 'active', 'money back';
  UPDATE public.orders SET payment_status = 'refunded' WHERE id = o;
  ASSERT (SELECT balance FROM public.gift_vouchers WHERE id = c) = 100000, 'back once';
  DELETE FROM public.orders WHERE id = o;

  -- Reminders and more time: a new end asks for its own reminder, and never comes sooner.
  UPDATE public.gift_vouchers SET expires_at = now() - interval '2 days' WHERE id = c;
  SET LOCAL ROLE authenticated;
  PERFORM public.log_egift_message(c, 'reminder', 'buyer');
  BEGIN PERFORM public.extend_egift_card(c, current_date - 1); ASSERT false, 'end in the past'; EXCEPTION WHEN raise_exception THEN NULL; END;
  PERFORM public.extend_egift_card(c, current_date + 30, 'Was ill');
  BEGIN PERFORM public.extend_egift_card(c, current_date + 10); ASSERT false, 'sooner'; EXCEPTION WHEN raise_exception THEN NULL; END;
  RESET ROLE;
  ASSERT (SELECT reminded_at IS NULL AND (expires_at AT TIME ZONE 'Africa/Kigali')::date = current_date + 30 FROM public.gift_vouchers WHERE id = c), 'more time';
  ASSERT (SELECT count(*) FROM public.egift_events WHERE voucher_id = c AND created_by = a) = 2, 'history';
  PERFORM set_config('request.jwt.claim.sub', s::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  PERFORM public.log_egift_message(c, 'whatsapp', 'recipient');
  BEGIN PERFORM public.extend_egift_card(c, current_date + 60); ASSERT false, 'staff gave time'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;

  -- Sold at the counter by staff: works at once, made once, and the cash is in the till.
  SELECT id INTO l FROM public.stock_locations ORDER BY created_at LIMIT 1;
  SET LOCAL ROLE authenticated;
  before := (public.pos_day_summary(l)->>'cash_in')::bigint;
  j := public.sell_egift_card(k, l, card || '{"payment_method":"cash"}');
  ASSERT j->>'status' = 'active' AND (j->>'balance')::bigint = 100000 AND j->>'code' = (public.sell_egift_card(k, l, card || '{"payment_method":"cash"}')->>'code'), 'sold once';
  PERFORM public.sell_egift_card(gen_random_uuid(), l, card || '{"payment_method":"card"}');
  j := public.pos_day_summary(l);
  ASSERT (j->>'cash_in')::bigint = before + 100000 AND (j->'egift'->>'card')::bigint = 100000 AND (j->>'egift_count')::int = 2, 'cash in the till';
  BEGIN PERFORM public.sell_egift_card(c, l, card || '{"payment_method":"cash"}'); ASSERT false, 'online card taken'; EXCEPTION WHEN raise_exception THEN NULL; END;
  BEGIN PERFORM public.sell_egift_card(gen_random_uuid(), l, card || '{"payment_method":"credit"}'); ASSERT false, 'on credit'; EXCEPTION WHEN raise_exception THEN NULL; END;
  BEGIN PERFORM public.cancel_sold_egift_card(k, 'Mistake'); ASSERT false, 'staff cancelled'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- Closed with the card in it; cancelled later, so the cash comes off the next closing.
  closing := public.close_pos_day(l, 0, 0, 0, 0, 'test');
  ASSERT closing.expected_cash = before + 100000 - (closing.summary->>'expenses_total')::bigint, 'expected cash';
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', a::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.cancel_sold_egift_card(c, 'Mistake'); ASSERT false, 'online card cancelled'; EXCEPTION WHEN raise_exception THEN NULL; END;
  PERFORM public.cancel_sold_egift_card(k, 'Mistake');
  BEGIN PERFORM public.cancel_sold_egift_card(k, 'Mistake'); ASSERT false, 'cancelled twice'; EXCEPTION WHEN raise_exception THEN NULL; END;
  j := public.pos_day_summary(l);
  ASSERT (j->>'cash_in')::bigint = -100000 AND (j->'refunds'->>'cash')::bigint = 100000 AND (j->>'egift_count')::int = 0, 'cash given back';
  RESET ROLE;
  SET LOCAL ROLE anon;
  BEGIN PERFORM public.sell_egift_card(gen_random_uuid(), l, card || '{"payment_method":"cash"}'); ASSERT false, 'visitor sold'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  RAISE NOTICE 'eGift Card tests passed';
END $t$;
ROLLBACK;
