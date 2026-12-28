-- Run with a migration-capable connection. Everything is rolled back.
BEGIN;
DO $tests$
DECLARE
  admin_id uuid; staff_id uuid; v_product uuid; v_location uuid; other_location uuid;
  a record; b record; base jsonb; items jsonb; r jsonb; batch uuid := gen_random_uuid(); n integer; day jsonb;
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
  INSERT INTO public.stock_locations (name) VALUES ('Credit test branch') RETURNING id INTO other_location;
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  SET LOCAL ROLE authenticated;
  base := jsonb_build_object('location_id', v_location, 'subtotal', 1000, 'total', 1000, 'discount_amount', 0, 'tax_amount', 153, 'payment_method', 'cash',
    'guest_name', 'Credit test', 'guest_phone', '0780000099');
  items := jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1, 'unit_price', 1000, 'description', 'Test'));

  -- The POS still sells on credit, without and with a first payment in two parts.
  SELECT * INTO a FROM public.complete_pos_sale(base || '{"payment_status":"unpaid"}', items, 18);
  SELECT * INTO b FROM public.complete_pos_sale(base || '{"payment_status":"partial","payments":[{"method":"cash","amount":100},{"method":"card","amount":300}]}', items, 18, 400);
  ASSERT (SELECT payment_status FROM public.orders WHERE id = b.id) = 'partial', 'first payment keeps the sale open';
  -- A sale that is paid at once through the credit switch stays paid.
  SELECT * INTO b FROM public.complete_pos_sale(base || '{"payment_status":"paid","payments":[{"method":"cash","amount":400},{"method":"card","amount":600}]}', items, 18, 1000);
  ASSERT (SELECT payment_status FROM public.orders WHERE id = b.id) = 'paid', 'paid stays paid';
  SELECT * INTO b FROM public.complete_pos_sale(base || '{"payment_status":"partial","payments":[{"method":"cash","amount":400}]}', items, 18, 400);

  -- Everything here has the same time, so make the first sale older.
  RESET ROLE;
  UPDATE public.orders SET created_at = created_at - interval '1 minute' WHERE id = a.id;
  SET LOCAL ROLE authenticated;

  -- One payment over two sales, oldest first; repeating it changes nothing.
  r := public.take_credit_payment(ARRAY[b.id, a.id], 1200, 'bank_transfer', batch, ' TR 9 ');
  ASSERT (SELECT payment_status FROM public.orders WHERE id = a.id) = 'paid' AND (SELECT status FROM public.orders WHERE id = a.id) = 'delivered', 'oldest sale paid first';
  ASSERT (SELECT status FROM public.invoices WHERE order_id = a.id) = 'paid', 'receipt is paid';
  ASSERT (SELECT payment_status FROM public.orders WHERE id = b.id) = 'partial', 'the rest goes to the next sale';
  ASSERT jsonb_array_length(r->'lines') = 2 AND (SELECT count(*) = 2 AND min(reference) = 'TR 9' FROM public.credit_payments WHERE batch_id = batch), 'two lines, one payment';
  r := public.take_credit_payment(ARRAY[b.id, a.id], 1200, 'bank_transfer', batch);
  ASSERT (r->>'repeated')::boolean AND (SELECT count(*) FROM public.credit_payments WHERE batch_id = batch) = 2, 'saved once';

  -- Too much is refused as a whole.
  BEGIN PERFORM public.take_credit_payment(ARRAY[a.id, b.id], 401, 'cash', gen_random_uuid()); RAISE EXCEPTION 'overpaid';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'This is 1 RWF more%', SQLERRM; END;
  BEGIN INSERT INTO public.credit_payments (order_id, amount, received_by) VALUES (b.id, 401, admin_id); RAISE EXCEPTION 'overpaid';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'This is more than what is still open%', SQLERRM; END;
  BEGIN PERFORM public.take_credit_payment(ARRAY[b.id], 100, 'mobile_money', gen_random_uuid()); RAISE EXCEPTION 'odd method';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'Choose how%', SQLERRM; END;

  -- Nobody changes or deletes a payment directly, not even an admin.
  UPDATE public.credit_payments SET amount = 1 WHERE order_id = b.id; GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'no direct change';
  DELETE FROM public.credit_payments WHERE order_id = b.id; GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'no direct delete';

  -- Taking a payment back opens both sales again and keeps the reason.
  ASSERT public.remove_credit_payment((SELECT id FROM public.credit_payments WHERE batch_id = batch LIMIT 1), 'Wrong customer') = 1200, 'the whole payment';
  ASSERT (SELECT payment_status FROM public.orders WHERE id = a.id) = 'unpaid' AND (SELECT payment_status FROM public.orders WHERE id = b.id) = 'partial', 'open again';
  ASSERT (SELECT status FROM public.invoices WHERE order_id = a.id) = 'sent', 'receipt is open again';
  ASSERT (SELECT count(*) FROM public.credit_payments_removed WHERE batch_id = batch AND reason = 'Wrong customer' AND removed_by = admin_id) = 2, 'reason kept';

  -- Cash counts in the day of the branch.
  day := public.pos_day_summary(v_location);
  PERFORM public.take_credit_payment(ARRAY[a.id], 250, 'cash', gen_random_uuid());
  ASSERT (public.pos_day_summary(v_location)->>'cash_in')::bigint = (day->>'cash_in')::bigint + 250, 'cash is expected in the till';

  -- A cancelled sale takes no more payments.
  PERFORM public.cancel_order(b.id, 'Test over', true);
  BEGIN PERFORM public.take_credit_payment(ARRAY[b.id], 100, 'cash', gen_random_uuid()); RAISE EXCEPTION 'paid a cancelled sale';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'This is 100 RWF more%', SQLERRM; END;

  -- Staff take payments for their own branch only, and cannot take one back.
  RESET ROLE;
  UPDATE public.profiles SET assigned_location_id = other_location WHERE user_id = staff_id;
  PERFORM set_config('request.jwt.claim.sub', staff_id::text, true);
  SET LOCAL ROLE authenticated;
  ASSERT NOT EXISTS (SELECT 1 FROM public.credit_payments WHERE order_id = a.id), 'another branch is hidden';
  BEGIN PERFORM public.take_credit_payment(ARRAY[a.id], 100, 'cash', gen_random_uuid()); RAISE EXCEPTION 'other branch';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  UPDATE public.profiles SET assigned_location_id = v_location WHERE user_id = staff_id;
  PERFORM set_config('request.jwt.claim.sub', staff_id::text, true);
  SET LOCAL ROLE authenticated;
  PERFORM public.take_credit_payment(ARRAY[a.id], 100, 'cash', gen_random_uuid());
  ASSERT (SELECT count(*) FROM public.credit_payments WHERE order_id = a.id) = 2, 'own branch';
  BEGIN PERFORM public.remove_credit_payment((SELECT id FROM public.credit_payments WHERE order_id = a.id LIMIT 1), 'Mine now'); RAISE EXCEPTION 'staff removed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  RAISE NOTICE 'credit payments: all checks passed';
END;
$tests$;
ROLLBACK;
