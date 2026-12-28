-- Tests for online orders. Makes its own rows and rolls everything back.
BEGIN;
DO $t$
DECLARE
  l uuid; p uuid := gen_random_uuid(); a uuid := gen_random_uuid(); s uuid := gen_random_uuid(); c uuid := gen_random_uuid();
  cod uuid; momo uuid; k uuid := gen_random_uuid(); o public.orders; items jsonb;
BEGIN
  INSERT INTO auth.users(id, email) VALUES (a, 'ord-a@test.rw'), (s, 'ord-s@test.rw'), (c, 'ord-c@test.rw');
  DELETE FROM public.user_roles WHERE user_id IN (a, s, c);
  INSERT INTO public.user_roles(user_id, role) VALUES (a, 'admin'), (s, 'staff'), (c, 'customer');
  UPDATE public.business_settings SET shop_enabled = true, delivery_fee = 5000, free_delivery_from = NULL;
  SELECT id INTO l FROM public.stock_locations WHERE is_active ORDER BY created_at LIMIT 1;
  INSERT INTO public.products(id, name, slug, price, is_active, is_online) VALUES (p, 'Test set', 'ord-test-set', 50000, true, true);
  INSERT INTO public.product_stock(product_id, location_id, quantity) VALUES (p, l, 10)
    ON CONFLICT (product_id, location_id) DO UPDATE SET quantity = 10;
  items := jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 2));

  -- What a signed-in customer types is kept.
  PERFORM set_config('request.jwt.claim.sub', c::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT id INTO cod FROM public.place_online_order('{"payment_method":"cash","delivery_method":"ship","shipping_address":"Street 1","guest_name":"Friend","guest_phone":"0780000009"}', items);
  SELECT id INTO momo FROM public.place_online_order('{"payment_method":"mtn_momo","delivery_method":"pickup","guest_name":"Me","guest_phone":"0780000008"}', items);
  ASSERT (SELECT count(*) FROM public.order_events) = 0, 'customers see no events';
  RESET ROLE;
  ASSERT (SELECT guest_name = 'Friend' AND guest_phone = '0780000009' AND customer_id = c FROM public.orders WHERE id = cod), 'typed details';

  -- Not confirmed: it cannot be sent, by anyone.
  PERFORM set_config('request.jwt.claim.sub', s::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN UPDATE public.orders SET status = 'shipped' WHERE id = cod; ASSERT false, 'sent unconfirmed'; EXCEPTION WHEN raise_exception THEN NULL; END;
  BEGIN PERFORM public.approve_order_payment(cod); ASSERT false, 'staff confirmed'; EXCEPTION WHEN raise_exception THEN NULL; END;
  RESET ROLE;

  -- Confirming takes the stock. Cash on delivery stays unpaid and is no credit yet.
  PERFORM set_config('request.jwt.claim.sub', a::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  PERFORM public.approve_order_payment(cod); PERFORM public.approve_order_payment(momo);
  BEGIN PERFORM public.approve_order_payment(cod); ASSERT false, 'confirmed twice'; EXCEPTION WHEN raise_exception THEN NULL; END;
  RESET ROLE;
  SELECT * INTO o FROM public.orders WHERE id = cod;
  ASSERT o.payment_status = 'unpaid' AND o.status = 'processing' AND NOT public.is_open_credit(o), 'cash on delivery';
  ASSERT (SELECT payment_status = 'paid' FROM public.orders WHERE id = momo), 'momo paid';
  ASSERT (SELECT quantity FROM public.product_stock WHERE product_id = p AND location_id = l) = 6, 'stock taken';

  -- Staff send it and take the money, once.
  PERFORM set_config('request.jwt.claim.sub', s::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  UPDATE public.orders SET status = 'shipped' WHERE id = cod;
  BEGIN UPDATE public.orders SET status = 'delivered' WHERE id = cod; ASSERT false, 'delivered without money'; EXCEPTION WHEN raise_exception THEN NULL; END;
  ASSERT public.receive_delivery_payment(cod, 'cash', k) = 105000 AND public.receive_delivery_payment(cod, 'cash', k) = 105000, 'paid with the delivery fee';
  BEGIN PERFORM public.receive_delivery_payment(cod, 'cash', gen_random_uuid()); ASSERT false, 'paid twice'; EXCEPTION WHEN raise_exception THEN NULL; END;
  ASSERT ((public.pos_day_summary(l)->'credit_payments'->>'cash')::bigint) >= 105000, 'counted in the till';
  ASSERT (SELECT array_agg(kind ORDER BY created_at) FROM public.order_events WHERE order_id = cod) = ARRAY['confirmed', 'shipped', 'delivered'], 'history';
  -- Cancelled stays cancelled, and cannot be confirmed again.
  PERFORM public.cancel_order(momo, 'changed mind', true);
  BEGIN UPDATE public.orders SET status = 'processing' WHERE id = momo; ASSERT false, 'reopened'; EXCEPTION WHEN raise_exception THEN NULL; END;
  RESET ROLE;
  SELECT * INTO o FROM public.orders WHERE id = cod;
  ASSERT o.status = 'delivered' AND o.payment_status = 'paid', 'done';
  ASSERT (SELECT quantity FROM public.product_stock WHERE product_id = p AND location_id = l) = 8, 'stock back';

  -- An admin can hand it over unpaid: then it is credit.
  UPDATE public.product_stock SET quantity = 10 WHERE product_id = p AND location_id = l;
  PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claims', '', true);
  SELECT id INTO cod FROM public.place_online_order('{"payment_method":"cash","delivery_method":"ship","shipping_address":"Street 1","guest_name":"G","guest_phone":"0780000007"}', items);
  PERFORM set_config('request.jwt.claim.sub', a::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  PERFORM public.approve_order_payment(cod);
  UPDATE public.orders SET status = 'delivered' WHERE id = cod;
  SELECT * INTO o FROM public.orders WHERE id = cod;
  ASSERT public.is_open_credit(o), 'credit after delivery';
  -- A deleted account leaves no name behind.
  PERFORM set_config('request.jwt.claim.sub', c::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  PERFORM public.delete_my_account();
  ASSERT NOT EXISTS (SELECT 1 FROM public.orders WHERE guest_name IN ('Friend', 'Me')), 'name removed';
  RAISE NOTICE 'orders ok';
END $t$;
ROLLBACK;
