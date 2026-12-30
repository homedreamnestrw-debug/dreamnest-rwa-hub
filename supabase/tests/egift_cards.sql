-- Tests for eGift Cards. Makes its own rows and rolls everything back.
BEGIN;
DO $t$
DECLARE
  l uuid; k uuid := gen_random_uuid(); j jsonb; before bigint; closing public.pos_day_closings;
  a uuid := gen_random_uuid(); s uuid := gen_random_uuid(); c uuid := gen_random_uuid(); o uuid := gen_random_uuid(); r record; v_code text;
  v_id uuid; v_key text; -- c is the private key that the buyer's page made, v_id the card itself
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
  ASSERT (SELECT count(*) FROM public.gift_vouchers WHERE view_key = c) = 1, 'one card';
  SELECT id INTO v_id FROM public.gift_vouchers WHERE view_key = c;
  ASSERT v_id <> c AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n::text LIKE '%' || c || '%'), 'the team never gets the key';

  -- Only an admin approves, and only once.
  PERFORM set_config('request.jwt.claim.sub', s::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.decide_egift_card(v_id, true); ASSERT false, 'staff approved'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', a::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  v_code := public.decide_egift_card(v_id, true, '48213');
  BEGIN PERFORM public.decide_egift_card(v_id, true); ASSERT false, 'approved twice'; EXCEPTION WHEN raise_exception THEN NULL; END;
  BEGIN UPDATE public.gift_vouchers SET balance = 1 WHERE id = v_id; ASSERT false, 'direct update'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  SELECT * INTO r FROM public.gift_vouchers WHERE id = v_id;
  ASSERT r.balance = 100000 AND r.payment_approved_by = a AND r.payment_reference = '48213', 'approved card';

  -- Used up, then the order is cancelled: the money is back, once.
  INSERT INTO public.orders(id, channel, status, subtotal, discount_amount, total, payment_method, payment_status)
    VALUES (o, 'online', 'pending', 100000, 100000, 0, 'voucher', 'unpaid');
  PERFORM public.redeem_voucher(v_code, o, 100000);
  ASSERT (SELECT status FROM public.gift_vouchers WHERE id = v_id) = 'redeemed', 'used up';
  BEGIN DELETE FROM public.orders WHERE id = o; ASSERT false, 'deleted'; EXCEPTION WHEN raise_exception THEN NULL; END;
  SET LOCAL ROLE authenticated; PERFORM public.cancel_order(o, 'Changed mind'); RESET ROLE;
  SELECT * INTO r FROM public.gift_vouchers WHERE id = v_id;
  ASSERT r.balance = 100000 AND r.status = 'active', 'money back';
  UPDATE public.orders SET payment_status = 'refunded' WHERE id = o;
  ASSERT (SELECT balance FROM public.gift_vouchers WHERE id = v_id) = 100000, 'back once';
  DELETE FROM public.orders WHERE id = o;

  -- Reminders and more time: a new end asks for its own reminder, and never comes sooner.
  UPDATE public.gift_vouchers SET expires_at = now() - interval '2 days' WHERE id = v_id;
  SET LOCAL ROLE authenticated;
  PERFORM public.log_egift_message(v_id, 'reminder', 'buyer');
  BEGIN PERFORM public.extend_egift_card(v_id, current_date - 1); ASSERT false, 'end in the past'; EXCEPTION WHEN raise_exception THEN NULL; END;
  PERFORM public.extend_egift_card(v_id, current_date + 30, 'Was ill');
  BEGIN PERFORM public.extend_egift_card(v_id, current_date + 10); ASSERT false, 'sooner'; EXCEPTION WHEN raise_exception THEN NULL; END;
  RESET ROLE;
  ASSERT (SELECT reminded_at IS NULL AND (expires_at AT TIME ZONE 'Africa/Kigali')::date = current_date + 30 FROM public.gift_vouchers WHERE id = v_id), 'more time';
  ASSERT (SELECT count(*) FROM public.egift_events WHERE voucher_id = v_id AND created_by = a) = 2, 'history';
  PERFORM set_config('request.jwt.claim.sub', s::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.log_egift_message(v_id, 'whatsapp', 'recipient'); ASSERT false, 'staff sent'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- The sales team sees the cards, but never a code or a private page.
  ASSERT (SELECT count(*) FROM public.gift_vouchers) = 0, 'staff read the table';
  ASSERT (SELECT count(*) > 0 AND bool_and(g.code IS NULL AND g.view_key IS NULL AND g.amount > 0) FROM public.team_egift_cards() g), 'staff list';
  SELECT * INTO r FROM public.my_egift_card(v_id::text); ASSERT r.amount = 100000 AND r.code IS NULL, 'the id gives no code';
  SELECT * INTO r FROM public.check_egift_code(lower(left(v_code, 4)) || ' ' || substr(v_code, 5)); ASSERT r.balance = 100000 AND r.view_key IS NULL, 'checked by code';
  ASSERT (SELECT count(*) FROM public.check_egift_code('NOSUCHCODE')) = 0, 'unknown code';
  BEGIN PERFORM public.extend_egift_card(v_id, current_date + 60); ASSERT false, 'staff gave time'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;

  -- Sold at the counter by staff: works at once, made once, and the cash is in the till.
  SELECT id INTO l FROM public.stock_locations ORDER BY created_at LIMIT 1;
  SET LOCAL ROLE authenticated;
  before := (public.pos_day_summary(l)->>'cash_in')::bigint;
  j := public.sell_egift_card(k, l, card || '{"payment_method":"cash"}');
  ASSERT j->>'status' = 'active' AND (j->>'balance')::bigint = 100000 AND j->>'code' IS NULL AND j->>'view_key' IS NULL
    AND public.sell_egift_card(k, l, card || '{"payment_method":"cash"}') = j, 'sold once, no code for staff';
  PERFORM public.sell_egift_card(gen_random_uuid(), l, card || '{"payment_method":"card"}');
  j := public.pos_day_summary(l);
  ASSERT (j->>'cash_in')::bigint = before + 100000 AND (j->'egift'->>'card')::bigint = 100000 AND (j->>'egift_count')::int = 2, 'cash in the till';
  BEGIN PERFORM public.sell_egift_card(v_id, l, card || '{"payment_method":"cash"}'); ASSERT false, 'online card taken'; EXCEPTION WHEN raise_exception THEN NULL; END;
  BEGIN PERFORM public.sell_egift_card(gen_random_uuid(), l, card || '{"payment_method":"credit"}'); ASSERT false, 'on credit'; EXCEPTION WHEN raise_exception THEN NULL; END;
  BEGIN PERFORM public.cancel_sold_egift_card(k, 'Mistake'); ASSERT false, 'staff cancelled'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- Closed with the card in it; cancelled later, so the cash comes off the next closing.
  closing := public.close_pos_day(l, 0, 0, 0, 0, 'test');
  ASSERT closing.expected_cash = before + 100000 - (closing.summary->>'expenses_total')::bigint, 'expected cash';
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', a::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.cancel_sold_egift_card(v_id, 'Mistake'); ASSERT false, 'online card cancelled'; EXCEPTION WHEN raise_exception THEN NULL; END;
  -- An admin sends the card that the team sold; the customer's page then shows the code.
  SELECT * INTO r FROM public.team_egift_cards() g WHERE g.id = k; ASSERT r.to_send AND r.code <> '', 'to send';
  v_key := r.view_key::text; v_code := r.code;
  ASSERT (SELECT m.code FROM public.my_egift_card(v_key) m) = v_code, 'private page';
  PERFORM public.log_egift_message(k, 'print', NULL);
  ASSERT NOT (SELECT to_send FROM public.gift_vouchers WHERE id = k), 'handed over';
  j := public.sell_egift_card(gen_random_uuid(), l, card || '{"payment_method":"card"}'); ASSERT j->>'code' <> '' AND NOT (j->>'to_send')::boolean, 'an admin gets the code';
  PERFORM public.cancel_sold_egift_card(k, 'Mistake');
  BEGIN PERFORM public.cancel_sold_egift_card(k, 'Mistake'); ASSERT false, 'cancelled twice'; EXCEPTION WHEN raise_exception THEN NULL; END;
  j := public.pos_day_summary(l);
  ASSERT (j->>'cash_in')::bigint = -100000 AND (j->'refunds'->>'cash')::bigint = 100000 AND (j->>'egift_count')::int = 1, 'cash given back';
  RESET ROLE;
  SET LOCAL ROLE anon;
  BEGIN PERFORM public.sell_egift_card(gen_random_uuid(), l, card || '{"payment_method":"cash"}'); ASSERT false, 'visitor sold'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  RAISE NOTICE 'eGift Card tests passed';
END $t$;
ROLLBACK;
