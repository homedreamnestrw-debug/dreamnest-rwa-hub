-- Run with a migration-capable connection. Everything is rolled back.
BEGIN;
DO $tests$
DECLARE
  admin_id uuid; other_id uuid; v_product uuid; v_location uuid; other_location uuid;
  sale record; credit record; old_sale record; s jsonb; closing public.pos_day_closings; held uuid; n integer; claimed integer;
  base jsonb; items jsonb;
BEGIN
  SELECT user_id INTO admin_id FROM public.user_roles WHERE role = 'admin' LIMIT 1;
  SELECT p.id, ps.location_id INTO v_product, v_location
    FROM public.products p JOIN public.product_stock ps ON ps.product_id = p.id
    JOIN public.stock_locations l ON l.id = ps.location_id AND l.is_active
    WHERE p.is_active AND ps.quantity > 10
      AND NOT EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = p.id AND v.is_active) LIMIT 1;
  IF admin_id IS NULL OR v_product IS NULL THEN RAISE EXCEPTION 'Needs an admin and a product with more than 10 in stock'; END IF;
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  SET LOCAL ROLE authenticated;
  base := jsonb_build_object('location_id', v_location, 'subtotal', 1000, 'total', 1000, 'discount_amount', 0,
    'tax_amount', 153, 'payment_status', 'paid', 'payment_method', 'cash');
  items := jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1, 'unit_price', 1000, 'description', 'Test'));

  -- Start from a clean period by closing whatever is open.
  SELECT * INTO old_sale FROM public.complete_pos_sale(base, items, 18);
  PERFORM public.close_pos_day(v_location, 0, 0, 5000, 5000);
  s := public.pos_day_summary(v_location);
  ASSERT (s->>'cash_in')::int = 0 AND (s->>'sales_count')::int = 0 AND (s->>'opening_cash')::int = 5000, 'a closing starts a new empty period: ' || s::text;

  -- Without payment lines the sale is recorded under its one method.
  PERFORM public.complete_pos_sale(base, items, 18);
  -- Split sale with a reference; the order keeps the larger method.
  SELECT * INTO sale FROM public.complete_pos_sale(base || '{"payments":[{"method":"cash","amount":300},{"method":"mtn_momo","amount":700,"reference":"MP123"}]}', items, 18);
  ASSERT (SELECT payment_method FROM public.orders WHERE id = sale.id) = 'mtn_momo', 'largest payment is the order method';
  ASSERT (SELECT reference FROM public.pos_sale_payments WHERE order_id = sale.id AND payment_method = 'mtn_momo') = 'MP123', 'reference saved';
  -- Credit sale with 400 now: counted once.
  SELECT * INTO credit FROM public.complete_pos_sale(base || '{"payment_status":"partial","guest_name":"A","guest_phone":"0780000000","payments":[{"method":"cash","amount":400}]}', items, 18, 400);
  -- now() is frozen inside this test, so move the new sales into the open period by hand.
  RESET ROLE;
  UPDATE public.orders SET created_at = clock_timestamp()
    WHERE location_id = v_location AND created_at = now() AND id <> old_sale.id;
  SET LOCAL ROLE authenticated;
  ASSERT NOT EXISTS (SELECT 1 FROM public.pos_sale_payments WHERE order_id = credit.id), 'credit is only in credit_payments';
  s := public.pos_day_summary(v_location);
  ASSERT (s->>'cash_in')::int = 1700 AND (s->'sales'->>'mtn_momo')::int = 700 AND (s->>'still_owed')::int = 600 AND (s->>'sales_count')::int = 3, 'summary: ' || s::text;

  -- Cancelling a sale of this period removes it; one from a closed period is money given back.
  PERFORM public.cancel_order(sale.id, 'test cancel', false);
  s := public.pos_day_summary(v_location);
  ASSERT (s->>'cash_in')::int = 1400 AND s->'refunds' = '{}', 'same-period cancel: ' || s::text;
  PERFORM public.cancel_order(old_sale.id, 'test cancel', false);
  RESET ROLE; -- same frozen clock
  UPDATE public.orders SET cancelled_at = clock_timestamp() WHERE id = old_sale.id;
  SET LOCAL ROLE authenticated;
  s := public.pos_day_summary(v_location);
  ASSERT (s->'refunds'->>'cash')::int = 1000 AND (s->>'cash_in')::int = 400, 'refund of a closed period: ' || s::text;

  closing := public.close_pos_day(v_location, 5000, 200, 5150, 5000, 'x');
  ASSERT closing.expected_cash = 5200 AND closing.difference = -50, 'closing: ' || closing::text;

  -- Payment lines must add up; methods are limited.
  BEGIN PERFORM public.complete_pos_sale(base || '{"payments":[{"method":"cash","amount":900}]}', items, 18); RAISE 'bad sum accepted' USING ERRCODE='PZ001';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'The payments do not add up%', SQLERRM; END;
  BEGIN PERFORM public.complete_pos_sale(base || '{"payments":[{"method":"voucher","amount":1000}]}', items, 18); RAISE 'voucher line accepted' USING ERRCODE='PZ001';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'The payments do not add up%', SQLERRM; END;

  -- A held sale can be picked up once.
  INSERT INTO public.pos_held_sales(location_id, label, item_count, total, draft) VALUES (v_location, 'Test', 1, 1000, '{}') RETURNING id INTO held;
  DELETE FROM public.pos_held_sales WHERE id = held; GET DIAGNOSTICS claimed = ROW_COUNT; ASSERT claimed = 1, 'claim';
  DELETE FROM public.pos_held_sales WHERE id = held; GET DIAGNOSTICS claimed = ROW_COUNT; ASSERT claimed = 0, 'second claim';
  -- Closings and payments cannot be changed from the browser.
  BEGIN UPDATE public.pos_day_closings SET note = 'y'; RAISE 'closing edited' USING ERRCODE='PZ001'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN DELETE FROM public.pos_sale_payments; RAISE 'payments deleted' USING ERRCODE='PZ001'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Customers see and do nothing.
  PERFORM set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  SELECT count(*) INTO n FROM public.pos_day_closings; ASSERT n = 0, 'customer reads closings';
  SELECT count(*) INTO n FROM public.pos_sale_payments; ASSERT n = 0, 'customer reads payments';
  BEGIN PERFORM public.close_pos_day(v_location, 0, 0, 0); RAISE 'customer closed the day' USING ERRCODE='PZ001'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  RAISE NOTICE 'POS payments, held sales and day closing tests passed';
END;
$tests$;
ROLLBACK;
