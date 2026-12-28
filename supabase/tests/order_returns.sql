-- Tests for goods that come back. Makes its own rows and rolls everything back.
BEGIN;
DO $t$
DECLARE
  l uuid; p uuid := gen_random_uuid(); q uuid := gen_random_uuid(); a uuid := gen_random_uuid(); s uuid := gen_random_uuid();
  o uuid; i uuid; j uuid; k uuid := gen_random_uuid(); g uuid; r jsonb; x public.orders; d jsonb; n integer;
BEGIN
  INSERT INTO auth.users(id, email) VALUES (a, 'ret-a@test.rw'), (s, 'ret-s@test.rw');
  DELETE FROM public.user_roles WHERE user_id IN (a, s);
  INSERT INTO public.user_roles(user_id, role) VALUES (a, 'admin'), (s, 'staff');
  INSERT INTO public.stock_locations(name, is_active) VALUES ('Returns test', true) RETURNING id INTO l;
  INSERT INTO public.products(id, name, slug, price, is_active, is_online) VALUES (p, 'Test set', 'ret-set', 50000, true, true), (q, 'Test pillow', 'ret-pillow', 10000, true, true);
  INSERT INTO public.product_stock(product_id, location_id, quantity) VALUES (p, l, 10), (q, l, 10) ON CONFLICT (product_id, location_id) DO UPDATE SET quantity = 10;
  PERFORM set_config('request.jwt.claim.sub', a::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);

  -- A shop sale with 10% off: 2 sets and 2 pillows, 120,000 less 12,000, paid in cash.
  SELECT c.id INTO o FROM public.complete_pos_sale(jsonb_build_object('location_id', l, 'subtotal', 120000, 'discount_amount', 12000, 'total', 108000, 'tax_amount', 0,
    'payment_method', 'cash', 'payment_status', 'paid', 'guest_name', 'C'), jsonb_build_array(
    jsonb_build_object('product_id', p, 'quantity', 2, 'unit_price', 50000), jsonb_build_object('product_id', q, 'quantity', 2, 'unit_price', 10000)), 0) c;
  SELECT id INTO i FROM public.order_items WHERE order_id = o AND product_id = p;
  SELECT id INTO j FROM public.order_items WHERE order_id = o AND product_id = q;
  SELECT quantity INTO n FROM public.product_stock WHERE product_id = p AND location_id = l;

  -- Staff cannot; nobody can give back too much or take back too many.
  PERFORM set_config('request.jwt.claim.sub', s::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  BEGIN PERFORM public.return_order_items(k, o, jsonb_build_array(jsonb_build_object('item_id', i, 'quantity', 1)), 0, 0, NULL, 'Wrong size'); ASSERT false, 'staff'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub', a::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  BEGIN PERFORM public.return_order_items(k, o, jsonb_build_array(jsonb_build_object('item_id', i, 'quantity', 1)), 50000, 50000, 'cash', 'Wrong size'); ASSERT false, 'too much'; EXCEPTION WHEN raise_exception THEN NULL; END;
  BEGIN PERFORM public.return_order_items(k, o, jsonb_build_array(jsonb_build_object('item_id', i, 'quantity', 3)), 0, 0, NULL, 'Wrong size'); ASSERT false, 'too many'; EXCEPTION WHEN raise_exception THEN NULL; END;

  -- One set comes back: 45,000, and pressing Save twice does it once.
  r := public.return_order_items(k, o, jsonb_build_array(jsonb_build_object('item_id', i, 'quantity', 1)), 45000, 45000, 'cash', 'Wrong size');
  ASSERT (public.return_order_items(k, o, jsonb_build_array(jsonb_build_object('item_id', i, 'quantity', 1)), 45000, 45000, 'cash', 'Wrong size')->>'repeated')::boolean, 'twice';
  SELECT * INTO x FROM public.orders WHERE id = o;
  ASSERT x.total = 63000 AND x.subtotal = 70000 AND x.discount_amount = 7000 AND x.payment_status = 'paid' AND x.status = 'delivered', 'after one set: ' || row_to_json(x);
  ASSERT (SELECT quantity = n + 1 FROM public.product_stock WHERE product_id = p AND location_id = l), 'back on the shelf';
  d := public.pos_day_summary(l);
  ASSERT (d->>'cash_in')::bigint = 63000 AND (d->'returns'->>'cash')::bigint = 45000 AND (d->>'sales_total')::bigint = 63000, 'till: ' || d;

  -- The pillows come back damaged, and the shop keeps half.
  PERFORM public.return_order_items(gen_random_uuid(), o, jsonb_build_array(jsonb_build_object('item_id', j, 'quantity', 2, 'damaged', true)), 9000, 9000, 'mtn_momo', 'Stains');
  SELECT * INTO x FROM public.orders WHERE id = o;
  ASSERT x.total = 54000 AND x.subtotal = 60000 AND x.discount_amount = 6000, 'half kept: ' || row_to_json(x);
  ASSERT (SELECT quantity = 0 AND total = 10000 FROM public.order_items WHERE id = j), 'the kept part stays on the line';
  ASSERT (SELECT count(*) = 2 AND sum(quantity) = 0 FROM public.stock_movements WHERE product_id = q AND cause IN ('customer_return', 'damaged')), 'written off';

  -- The last set comes back, but half of the pillows was kept: the order stands with that.
  PERFORM public.return_order_items(gen_random_uuid(), o, jsonb_build_array(jsonb_build_object('item_id', i, 'quantity', 1)), 45000, 45000, 'cash', 'Wrong size');
  ASSERT (SELECT total = 9000 AND payment_status = 'paid' FROM public.orders WHERE id = o), 'only the kept part is left';
  -- Cancelling it later gives back only what is still there.
  PERFORM public.cancel_order(o, 'Customer left it all', true);
  ASSERT (public.pos_day_summary(l)->>'cash_in')::bigint = 0, 'cancelled the same day';

  -- On credit: 100,000 with 30,000 paid. One of two sets back: 50,000 less to pay, no money.
  SELECT c.id INTO o FROM public.complete_pos_sale(jsonb_build_object('location_id', l, 'subtotal', 100000, 'discount_amount', 0, 'total', 100000, 'tax_amount', 0,
    'payment_method', 'cash', 'payment_status', 'partial', 'guest_name', 'C', 'guest_phone', '0780000099'), jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 2, 'unit_price', 50000)), 0, 30000) c;
  SELECT id INTO i FROM public.order_items WHERE order_id = o;
  BEGIN PERFORM public.return_order_items(gen_random_uuid(), o, jsonb_build_array(jsonb_build_object('item_id', i, 'quantity', 1)), 50000, 50000, 'cash', 'Wrong size'); ASSERT false, 'money for debt'; EXCEPTION WHEN raise_exception THEN NULL; END;
  r := public.return_order_items(gen_random_uuid(), o, jsonb_build_array(jsonb_build_object('item_id', i, 'quantity', 1)), 50000, 0, NULL, 'Wrong size');
  ASSERT (r->>'debt')::bigint = 50000 AND (SELECT total = 50000 AND payment_status = 'partial' FROM public.orders WHERE id = o), 'less to pay';
  -- The other one too: 20,000 less to pay and 30,000 back. All is back, so the order is refunded.
  r := public.return_order_items(gen_random_uuid(), o, jsonb_build_array(jsonb_build_object('item_id', i, 'quantity', 1)), 50000, 30000, 'cash', 'Wrong size');
  ASSERT (SELECT total = 50000 AND payment_status = 'refunded' AND stock_reverted FROM public.orders WHERE id = o), 'refunded';
  ASSERT (public.pos_day_summary(l)->>'cash_in')::bigint = 0, 'till even';
  ASSERT (public.pos_day_summary(l)->>'sales_total')::bigint = 0 AND (public.pos_day_summary(l)->>'sales_count')::int = 0, 'all back is no sale';
  BEGIN PERFORM public.remove_credit_payment((SELECT id FROM public.credit_payments WHERE order_id = o), 'By mistake'); ASSERT false, 'payment removed'; EXCEPTION WHEN raise_exception THEN NULL; END;
  BEGIN PERFORM public.return_order_items(gen_random_uuid(), o, jsonb_build_array(jsonb_build_object('item_id', i, 'quantity', 1)), 0, 0, NULL, 'Again'); ASSERT false, 'twice back'; EXCEPTION WHEN raise_exception THEN NULL; END;

  -- Online: 2 sets and delivery of 5,000, of which 70,000 came from an eGift Card. The customer refuses one, then the other.
  INSERT INTO public.gift_vouchers(code, amount, balance, status, payment_approved, buyer_name, recipient_name, payment_method, expires_at) VALUES ('RET-TEST-1', 70000, 0, 'redeemed', true, 'B', 'R', 'mtn_momo', now() + interval '1 year') RETURNING id INTO g;
  INSERT INTO public.orders(channel, status, payment_status, payment_method, payment_approved, subtotal, delivery_fee, discount_amount, total, location_id, guest_name)
    VALUES ('online', 'processing', 'unpaid', 'cash', true, 100000, 5000, 70000, 35000, l, 'C') RETURNING id INTO o;
  INSERT INTO public.order_items(order_id, product_id, quantity, unit_price, total) VALUES (o, p, 2, 50000, 100000) RETURNING id INTO i;
  INSERT INTO public.voucher_redemptions(voucher_id, order_id, amount_used) VALUES (g, o, 70000);
  BEGIN PERFORM public.return_order_items(gen_random_uuid(), o, jsonb_build_array(jsonb_build_object('item_id', i, 'quantity', 1)), 50000, 0, NULL, 'Refused'); ASSERT false, 'not sent'; EXCEPTION WHEN raise_exception THEN NULL; END;
  UPDATE public.orders SET status = 'shipped' WHERE id = o;
  r := public.return_order_items(gen_random_uuid(), o, jsonb_build_array(jsonb_build_object('item_id', i, 'quantity', 1)), 50000, 0, NULL, 'Refused');
  SELECT * INTO x FROM public.orders WHERE id = o;
  ASSERT (r->>'card')::bigint = 15000 AND x.total = 0 AND x.discount_amount = 55000 AND x.subtotal = 50000 AND x.payment_status = 'paid', 'card part: ' || r || row_to_json(x);
  ASSERT (SELECT balance = 15000 AND status = 'active' FROM public.gift_vouchers WHERE id = g), 'card has it';
  r := public.return_order_items(gen_random_uuid(), o, jsonb_build_array(jsonb_build_object('item_id', i, 'quantity', 1)), 55000, 0, NULL, 'Refused');
  ASSERT (SELECT balance = 70000 FROM public.gift_vouchers WHERE id = g) AND (SELECT payment_status = 'refunded' FROM public.orders WHERE id = o), 'all back on the card';

  -- Money of an earlier day, partly given back that day, then cancelled today: only the rest leaves the drawer today.
  SELECT c.id INTO o FROM public.complete_pos_sale(jsonb_build_object('location_id', l, 'subtotal', 100000, 'discount_amount', 0, 'total', 100000, 'tax_amount', 0,
    'payment_method', 'cash', 'payment_status', 'paid'), jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 2, 'unit_price', 50000)), 0) c;
  SELECT id INTO i FROM public.order_items WHERE order_id = o;
  PERFORM public.return_order_items(gen_random_uuid(), o, jsonb_build_array(jsonb_build_object('item_id', i, 'quantity', 1)), 50000, 50000, 'cash', 'Wrong size');
  UPDATE public.pos_sale_payments SET created_at = now() - interval '3 days' WHERE order_id = o;
  UPDATE public.order_returns SET created_at = now() - interval '2 days' WHERE order_id = o;
  UPDATE public.orders SET created_at = now() - interval '3 days' WHERE id = o;
  PERFORM public.cancel_order(o, 'All back after all', true);
  UPDATE public.orders SET cancelled_at = clock_timestamp() WHERE id = o;
  ASSERT (public.pos_day_summary(l)->'refunds'->>'cash')::bigint = 50000, 'refund today: ' || public.pos_day_summary(l);

  -- The team of the shop reads returns, a visitor does not.
  SET LOCAL ROLE authenticated;
  ASSERT (SELECT count(*) FROM public.order_returns) > 0, 'admin reads';
  PERFORM set_config('request.jwt.claim.sub', gen_random_uuid()::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  ASSERT (SELECT count(*) FROM public.order_returns) = 0 AND (SELECT count(*) FROM public.order_return_items) = 0, 'visitor reads';
  RESET ROLE;
END $t$;
ROLLBACK;
SELECT 'order_returns ok';
