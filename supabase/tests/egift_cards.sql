-- Tests for eGift Cards. Makes its own rows and rolls everything back.
BEGIN;
DO $t$
DECLARE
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
  RAISE NOTICE 'eGift Card tests passed';
END $t$;
ROLLBACK;
