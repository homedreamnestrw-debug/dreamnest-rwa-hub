-- Run with a migration-capable connection. Everything is rolled back.
BEGIN;
DO $tests$
DECLARE
  admin_id uuid; staff_id uuid; v_product uuid; v_location uuid; a record; b record; base jsonb; items jsonb; c jsonb; r uuid;
  today date := (now() AT TIME ZONE 'Africa/Kigali')::date;
BEGIN
  SELECT user_id INTO admin_id FROM public.user_roles WHERE role = 'admin' LIMIT 1;
  SELECT user_id INTO staff_id FROM public.user_roles WHERE role = 'staff'
    AND user_id NOT IN (SELECT user_id FROM public.user_roles WHERE role = 'admin') LIMIT 1;
  SELECT p.id, ps.location_id INTO v_product, v_location
    FROM public.products p JOIN public.product_stock ps ON ps.product_id = p.id
    JOIN public.stock_locations l ON l.id = ps.location_id AND l.is_active
    WHERE p.is_active AND ps.quantity > 10
      AND NOT EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = p.id AND v.is_active) LIMIT 1;
  IF admin_id IS NULL OR staff_id IS NULL OR v_product IS NULL THEN RAISE EXCEPTION 'Needs an admin, a staff member and a product with more than 10 in stock'; END IF;
  UPDATE public.products SET price = 1000 WHERE id = v_product;
  DELETE FROM public.credit_limits;
  base := jsonb_build_object('location_id', v_location, 'subtotal', 1000, 'total', 1000, 'discount_amount', 0, 'tax_amount', 153,
    'payment_method', 'cash', 'guest_name', 'Limit test', 'guest_phone', '0780000098', 'payment_status', 'unpaid');
  items := jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1, 'unit_price', 1000, 'description', 'Test'));
  ASSERT public.credit_customer_key(NULL, '+250 780 000 098') = '250780000098' AND public.credit_customer_key(NULL, '0780000098') = '250780000098', 'one number, one customer';

  -- Only admins set limits, and nobody writes the tables directly.
  PERFORM set_config('request.jwt.claim.sub', staff_id::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.set_credit_limit('250780000098', 'x', 5); RAISE EXCEPTION 'staff set a limit';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.credit_limits (customer_key, max_owed) VALUES ('x', 1); RAISE EXCEPTION 'direct write';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- No limit: nothing to ask.
  SELECT * INTO a FROM public.complete_pos_sale(base, items, 18);
  SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
  c := public.check_customer_credit(NULL, '+250780000098', v_location);
  ASSERT (c->>'owed')::int = 1000 AND (c->>'owed_here')::int = 1000 AND (c->>'days_late')::int = 0 AND c->'max_owed' = 'null' AND (c->>'asks')::boolean, c::text;

  -- The usual limit counts until the customer has an own one.
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  PERFORM public.set_credit_limit('*', NULL, 1500);
  PERFORM set_config('request.jwt.claim.sub', staff_id::text, true);
  BEGIN
    PERFORM public.complete_pos_sale(base || '{"guest_phone":"+250780000098"}', items, 18);
    SET CONSTRAINTS ALL IMMEDIATE; RAISE EXCEPTION 'sold over the limit';
  EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM LIKE 'This customer would owe 2,000 RWF. The limit is 1,500%', SQLERRM; END;
  SET CONSTRAINTS ALL DEFERRED;
  -- Paying enough at once is fine.
  SELECT * INTO b FROM public.complete_pos_sale(base || '{"payment_status":"partial"}', items, 18, 500);
  SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
  PERFORM public.take_credit_payment(ARRAY[b.id], 500, 'cash', gen_random_uuid());

  -- Asking: refused does not help, approved is good for one sale and brings its own day.
  r := public.request_pos_credit(v_location, NULL, '0780000098', 'Limit test', 1000, today + 10, 'Good customer');
  BEGIN PERFORM public.decide_pos_credit(r, true); RAISE EXCEPTION 'approved it themselves';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  ASSERT EXISTS (SELECT 1 FROM public.notifications WHERE metadata->>'credit_request_id' = r::text AND user_id = admin_id), 'admin is told';
  ASSERT NOT EXISTS (SELECT 1 FROM public.notifications WHERE audience = 'staff' AND link = '/admin/credit' AND created_at >= now()), 'staff get no message about a page they cannot open';
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  PERFORM public.decide_pos_credit(r, true);
  PERFORM set_config('request.jwt.claim.sub', staff_id::text, true);
  SELECT * INTO b FROM public.complete_pos_sale(base, items, 18);
  SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
  ASSERT (SELECT credit_due FROM public.orders WHERE id = b.id) = today + 10, 'the approved day';
  ASSERT (SELECT status = 'used' AND order_id = b.id AND owed_before = 1000 AND max_owed = 1500 FROM public.pos_credit_requests WHERE id = r), 'used once';
  BEGIN
    PERFORM public.complete_pos_sale(base, items, 18);
    SET CONSTRAINTS ALL IMMEDIATE; RAISE EXCEPTION 'approval used twice';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET CONSTRAINTS ALL DEFERRED;

  -- A late customer: also without reaching the limit. After the payment it is fine again.
  RESET ROLE;
  UPDATE public.orders SET credit_due = today - 3 WHERE id = a.id;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  PERFORM public.set_credit_limit('250780000098', 'Limit test', 50000);
  PERFORM set_config('request.jwt.claim.sub', staff_id::text, true);
  BEGIN
    PERFORM public.complete_pos_sale(base, items, 18);
    SET CONSTRAINTS ALL IMMEDIATE; RAISE EXCEPTION 'sold to a late customer';
  EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM LIKE 'This customer is 3 days late%', SQLERRM; END;
  SET CONSTRAINTS ALL DEFERRED;
  PERFORM public.complete_pos_sale(base || '{"payment_status":"paid"}', items, 18);
  PERFORM public.take_credit_payment(ARRAY[a.id], 1000, 'mtn_momo', gen_random_uuid());
  PERFORM public.complete_pos_sale(base, items, 18);
  SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;

  -- Admins decide themselves.
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  PERFORM public.set_credit_limit('250780000098', 'Limit test', 0);
  PERFORM public.complete_pos_sale(base, items, 18);
  SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
  PERFORM public.set_credit_limit('250780000098', NULL, NULL);
  ASSERT (public.check_customer_credit(NULL, '0780000098', v_location)->>'max_owed')::int = 1500, 'back to the usual limit';
  RESET ROLE;
  RAISE NOTICE 'credit limits: all checks passed';
END $tests$;
ROLLBACK;
