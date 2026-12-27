-- Run with a migration-capable connection. Everything is rolled back.
BEGIN;
DO $tests$
DECLARE
  boss uuid := gen_random_uuid(); seller uuid := gen_random_uuid(); late uuid := gen_random_uuid(); buyer uuid := gen_random_uuid();
  loc uuid; loc2 uuid; p uuid; v uuid; card uuid; o uuid; req uuid; n integer;
  one jsonb; two jsonb; msg text;
BEGIN
  INSERT INTO auth.users(id, email, email_confirmed_at, confirmation_sent_at) VALUES
    (boss, 'boss@example.invalid', now(), now()), (seller, 'seller@example.invalid', now(), now()), (buyer, 'buyer@example.invalid', now(), now());
  INSERT INTO public.user_roles(user_id, role) VALUES (boss, 'admin'), (seller, 'staff');
  INSERT INTO public.stock_locations(name, is_active) VALUES ('Test 1', true) RETURNING id INTO loc;
  INSERT INTO public.stock_locations(name, is_active) VALUES ('Test 2', true) RETURNING id INTO loc2;
  INSERT INTO public.products(name, slug, price, is_active, is_online) VALUES ('Limit test', 'limit-test-x', 1000, true, true) RETURNING id INTO p;
  UPDATE public.product_stock SET quantity = 50 WHERE product_id = p AND location_id IN (loc, loc2);
  UPDATE public.products SET stock_quantity = 100 WHERE id = p;
  INSERT INTO public.gift_vouchers(buyer_name, recipient_name, payment_method, code, amount, balance, status, payment_approved, expires_at)
    VALUES ('Buyer', 'Friend', 'cash', 'LIMITX', 5000, 5000, 'active', true, now() + interval '1 day') RETURNING id INTO card;
  one := jsonb_build_array(jsonb_build_object('product_id', p, 'variant_id', NULL, 'quantity', 1));
  two := jsonb_build_array(jsonb_build_object('product_id', p, 'variant_id', NULL, 'quantity', 2));

  -- Sells p_qty at p_price with p_discount off, as the current person; returns the error or 'ok'.
  CREATE FUNCTION pg_temp.sell(p_loc uuid, p_product uuid, p_qty integer, p_price bigint, p_discount bigint, p_card bigint DEFAULT 0) RETURNS text
  LANGUAGE plpgsql AS $f$
  BEGIN
    PERFORM public.complete_pos_sale(jsonb_build_object('location_id', p_loc, 'subtotal', p_qty * p_price, 'total', p_qty * p_price - p_discount - p_card,
      'discount_amount', p_discount + p_card, 'tax_amount', 0, 'payment_status', 'paid', 'payment_method', CASE WHEN p_qty * p_price - p_discount = p_card THEN 'voucher' ELSE 'cash' END),
      jsonb_build_array(jsonb_build_object('product_id', p_product, 'quantity', p_qty, 'unit_price', p_price, 'description', 'T')), 18, 0,
      CASE WHEN p_card > 0 THEN 'LIMITX' END, p_card);
    SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
    RETURN 'ok';
  EXCEPTION WHEN OTHERS THEN RETURN SQLERRM;
  END $f$;
  GRANT EXECUTE ON FUNCTION pg_temp.sell TO authenticated;

  -- No limit chosen: as before.
  PERFORM set_config('request.jwt.claim.sub', seller::text, true);
  SET LOCAL ROLE authenticated;
  ASSERT public.my_discount_limit() IS NULL, 'no limit until an admin chooses one';
  ASSERT pg_temp.sell(loc, p, 1, 1, 0) = 'ok', 'no limit: any price';
  BEGIN PERFORM public.staff_set_discount_limit('seller@example.invalid', 100); ASSERT false, 'x'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.staff_discount_limits VALUES ('a@b.cd', seller, 100); ASSERT false, 'x'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  PERFORM public.staff_set_discount_limit(' Seller@example.invalid ', 10);
  ASSERT (SELECT max_percent FROM public.staff_discount_limits WHERE user_id = seller) = 10, 'limit saved';
  ASSERT EXISTS (SELECT 1 FROM public.staff_access_log WHERE person = 'seller@example.invalid' AND action = 'Largest discount changed' AND detail = 'No limit → 10%'), 'history';
  ASSERT pg_temp.sell(loc, p, 1, 1, 0) = 'ok', 'admins have no limit';

  PERFORM set_config('request.jwt.claim.sub', seller::text, true);
  ASSERT public.my_discount_limit() = 10, 'own limit';
  ASSERT pg_temp.sell(loc, p, 1, 1000, 100) = 'ok', 'exactly at the limit';
  ASSERT pg_temp.sell(loc, p, 1, 900, 0) = 'ok', 'lower price at the limit';
  ASSERT pg_temp.sell(loc, p, 1, 1200, 200) = 'ok', 'higher price, same money';
  ASSERT pg_temp.sell(loc, p, 1, 1000, 0, 1000) = 'ok', 'paying with an eGift Card is not a discount';
  ASSERT pg_temp.sell(loc, p, 1, 1000, 100, 500) = 'ok', 'card and allowed discount';
  msg := pg_temp.sell(loc, p, 1, 1000, 101);
  ASSERT msg LIKE 'This sale is 10 percent below%', msg;
  ASSERT pg_temp.sell(loc, p, 1, 950, 60) LIKE '%Ask an admin%', 'lower price and discount count together';
  ASSERT pg_temp.sell(loc, p, 1, 1000, 200, 500) LIKE '%Ask an admin%', 'a card does not hide a discount';

  -- Writing the tables directly does not get around it.
  BEGIN
    INSERT INTO public.orders(channel, status, payment_status, subtotal, total, location_id) VALUES ('in_store', 'delivered', 'paid', 1, 1, loc) RETURNING id INTO o;
    INSERT INTO public.order_items(order_id, product_id, quantity, unit_price, total) VALUES (o, p, 1, 1000, 1000);
    SET CONSTRAINTS ALL IMMEDIATE;
    ASSERT false, 'direct sale must be refused';
  EXCEPTION WHEN insufficient_privilege THEN SET CONSTRAINTS ALL DEFERRED; END;
  BEGIN INSERT INTO public.voucher_redemptions(voucher_id, order_id, amount_used)
      VALUES (card, (SELECT id FROM public.orders WHERE location_id = loc LIMIT 1), 1); ASSERT false, 'x';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Ask, approve, use once.
  req := public.request_pos_discount(loc, one, 700, 'Old display item');
  ASSERT pg_temp.sell(loc, p, 1, 1000, 300) LIKE '%Ask an admin%', 'waiting is not approved';
  BEGIN PERFORM public.decide_pos_discount(req, true); ASSERT false, 'x'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE public.pos_discount_requests SET status = 'approved'; ASSERT false, 'x'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  ASSERT (SELECT normal_total = 1000 AND items->0->>'name' = 'Limit test' FROM public.pos_discount_requests WHERE id = req), 'normal price from the database';
  ASSERT EXISTS (SELECT 1 FROM public.notifications WHERE user_id = boss AND metadata->>'discount_request_id' = req::text), 'the admin is told';
  PERFORM public.decide_pos_discount(req, true);
  BEGIN PERFORM public.decide_pos_discount(req, false); ASSERT false, 'x'; EXCEPTION WHEN raise_exception THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub', seller::text, true);
  ASSERT pg_temp.sell(loc, p, 1, 1000, 301) LIKE '%Ask an admin%', 'not below the approved amount';
  ASSERT pg_temp.sell(loc, p, 2, 1000, 600) LIKE '%Ask an admin%', 'not for other items';
  ASSERT pg_temp.sell(loc2, p, 1, 1000, 300) LIKE '%Ask an admin%', 'not at another branch';
  ASSERT pg_temp.sell(loc, p, 1, 700, 0) = 'ok', 'approved sale';
  ASSERT (SELECT status = 'used' AND order_id IS NOT NULL FROM public.pos_discount_requests WHERE id = req), 'used';
  ASSERT pg_temp.sell(loc, p, 1, 700, 0) LIKE '%Ask an admin%', 'only once';
  req := public.request_pos_discount(loc, two, 100);
  PERFORM public.cancel_pos_discount(req);
  ASSERT (SELECT status FROM public.pos_discount_requests WHERE id = req) = 'cancelled', 'cancelled';

  -- 0 means no discount at all; shopping online with a card is unaffected.
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  PERFORM public.staff_set_discount_limit('seller@example.invalid', 0);
  PERFORM set_config('request.jwt.claim.sub', seller::text, true);
  ASSERT pg_temp.sell(loc, p, 1, 1000, 1) LIKE '%Ask an admin%', 'none';
  ASSERT pg_temp.sell(loc, p, 1, 1000, 0) = 'ok', 'normal price';
  PERFORM public.place_online_order('{"payment_method":"cash","shipping_address":"Kigali"}', one, 'LIMITX');
  SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;

  -- A shopper sees nothing and can ask nothing.
  PERFORM set_config('request.jwt.claim.sub', buyer::text, true);
  ASSERT (SELECT count(*) FROM public.pos_discount_requests) + (SELECT count(*) FROM public.staff_discount_limits) = 0, 'shoppers see nothing';
  BEGIN PERFORM public.request_pos_discount(loc, one, 1); ASSERT false, 'x'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- An invited person gets the chosen limit when they join, and keeps it when their email changes.
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  PERFORM public.staff_set_discount_limit('late@example.invalid', 5);
  ASSERT public.staff_add('late@example.invalid', '{staff}', loc) = 'invited', 'invited';
  RESET ROLE;
  INSERT INTO auth.users(id, email, email_confirmed_at, confirmation_sent_at) VALUES (late, 'late@example.invalid', now(), now());
  UPDATE auth.users SET email = 'other@example.invalid' WHERE id = late;
  PERFORM set_config('request.jwt.claim.sub', late::text, true);
  ASSERT public.my_discount_limit() = 5, 'the limit follows the person';
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  PERFORM public.staff_set_discount_limit('other@example.invalid', NULL);
  SELECT count(*) INTO n FROM public.staff_discount_limits WHERE user_id = late;
  ASSERT n = 0, 'no limit again';
END $tests$;
ROLLBACK;
