-- Regression tests for place_online_order. Creates its own fixtures and rolls
-- everything back, so it is safe to run against any database with the migrations.
DO $tests$
DECLARE
  v_plain uuid;
  v_varprod uuid;
  v_variant uuid;
  v_plain_stock integer;
  v_variant_stock integer;
  v_order record;
  v_user uuid;
  v_fee bigint := 2000;
  v_code text := upper('ONLINE-TEST-' || substr(md5(random()::text), 1, 8));
BEGIN
  BEGIN
    UPDATE public.business_settings SET delivery_fee = v_fee, shop_enabled = true, vouchers_enabled = true;
    INSERT INTO public.products(name, slug, price, stock_quantity, is_active, is_online)
      VALUES ('Online test pillow', 'online-test-pillow-' || v_code, 10000, 3, true, true) RETURNING id INTO v_plain;
    INSERT INTO public.products(name, slug, price, stock_quantity, is_active, is_online)
      VALUES ('Online test duvet', 'online-test-duvet-' || v_code, 50000, 10, true, true) RETURNING id INTO v_varprod;
    INSERT INTO public.product_variants(product_id, variant_name, price_override, stock_quantity, is_active)
      VALUES (v_varprod, 'King', 70000, 1, true) RETURNING id INTO v_variant;
    UPDATE public.products SET stock_quantity = 3 WHERE id = v_plain;
    UPDATE public.product_variants SET stock_quantity = 1 WHERE id = v_variant;
    SELECT stock_quantity INTO v_plain_stock FROM public.products WHERE id = v_plain;
    SELECT stock_quantity INTO v_variant_stock FROM public.product_variants WHERE id = v_variant;
    INSERT INTO public.gift_vouchers(code, amount, balance, buyer_name, recipient_name, payment_method,
      expires_at, status, payment_approved)
      VALUES (v_code, 15000, 15000, 'Test', 'Test', 'cash', now() + interval '30 days', 'active', true);

    PERFORM set_config('request.jwt.claim.sub', '', true);
    SET LOCAL ROLE anon;

    -- 1. Guest order: client-sent prices are ignored, variant price and delivery fee apply.
    SELECT * INTO v_order FROM public.place_online_order(
      jsonb_build_object('guest_name', 'Guest', 'guest_phone', '0788000000', 'delivery_method', 'ship',
        'shipping_address', 'KN 1 St', 'payment_method', 'mtn_momo', 'total', 1, 'subtotal', 1),
      jsonb_build_array(
        jsonb_build_object('product_id', v_plain, 'quantity', 1, 'unit_price', 1),
        jsonb_build_object('product_id', v_plain, 'quantity', 1),
        jsonb_build_object('product_id', v_varprod, 'variant_id', v_variant, 'quantity', 1, 'unit_price', 1)));
    IF v_order.subtotal <> 90000 OR v_order.delivery_fee <> v_fee OR v_order.total <> 90000 + v_fee
      OR v_order.discount_amount <> 0 THEN
      RAISE EXCEPTION 'Wrong server totals: %', row_to_json(v_order);
    END IF;
    RESET ROLE;
    IF NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = v_order.id AND o.total = 90000 + v_fee
        AND o.payment_status = 'unpaid' AND NOT o.payment_approved AND o.customer_id IS NULL)
      OR (SELECT count(*) FROM public.order_items WHERE order_id = v_order.id) <> 2
      OR NOT EXISTS (SELECT 1 FROM public.order_items WHERE order_id = v_order.id AND product_id = v_plain
        AND quantity = 2 AND unit_price = 10000 AND total = 20000) THEN
      RAISE EXCEPTION 'Order rows do not match the server totals';
    END IF;
    IF (SELECT stock_quantity FROM public.products WHERE id = v_plain) <> v_plain_stock THEN
      RAISE EXCEPTION 'Online order deducted stock before payment approval';
    END IF;
    SET LOCAL ROLE anon;

    -- 2. Variant stock is enforced (1 King left).
    BEGIN
      PERFORM public.place_online_order(
        jsonb_build_object('guest_name', 'G', 'guest_phone', '1', 'delivery_method', 'pickup', 'payment_method', 'cash'),
        jsonb_build_array(jsonb_build_object('product_id', v_varprod, 'variant_id', v_variant, 'quantity', 2)));
      RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'Variant overselling succeeded';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE '%only 1 left%' THEN RAISE; END IF;
    END;

    -- 3. Product stock is enforced, summed across duplicate lines.
    BEGIN
      PERFORM public.place_online_order(
        jsonb_build_object('guest_name', 'G', 'guest_phone', '1', 'delivery_method', 'pickup', 'payment_method', 'cash'),
        jsonb_build_array(jsonb_build_object('product_id', v_plain, 'quantity', 2),
                          jsonb_build_object('product_id', v_plain, 'quantity', 2)));
      RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'Product overselling succeeded';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE '%only 3 left%' THEN RAISE; END IF;
    END;

    -- 4. A product with variants must be bought as a variant.
    BEGIN
      PERFORM public.place_online_order(
        jsonb_build_object('guest_name', 'G', 'guest_phone', '1', 'delivery_method', 'pickup', 'payment_method', 'cash'),
        jsonb_build_array(jsonb_build_object('product_id', v_varprod, 'quantity', 1)));
      RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'Variantless purchase succeeded';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE 'Please choose an option%' THEN RAISE; END IF;
    END;

    -- 5. Voucher covers pickup order in full and is redeemed in the same transaction.
    SELECT * INTO v_order FROM public.place_online_order(
      jsonb_build_object('guest_name', 'G', 'guest_phone', '1', 'delivery_method', 'pickup', 'payment_method', 'cash'),
      jsonb_build_array(jsonb_build_object('product_id', v_plain, 'quantity', 1)), lower(v_code));
    IF v_order.delivery_fee <> 0 OR v_order.discount_amount <> 10000 OR v_order.total <> 0
      OR v_order.payment_method <> 'voucher' THEN
      RAISE EXCEPTION 'Voucher order totals wrong: %', row_to_json(v_order);
    END IF;
    RESET ROLE;
    IF (SELECT balance FROM public.gift_vouchers WHERE code = v_code) <> 5000
      OR NOT EXISTS (SELECT 1 FROM public.voucher_redemptions WHERE order_id = v_order.id AND amount_used = 10000) THEN
      RAISE EXCEPTION 'Voucher was not redeemed atomically';
    END IF;
    SET LOCAL ROLE anon;

    -- 6. Unknown voucher rejects the whole order.
    BEGIN
      PERFORM public.place_online_order(
        jsonb_build_object('guest_name', 'G', 'guest_phone', '1', 'delivery_method', 'pickup', 'payment_method', 'cash'),
        jsonb_build_array(jsonb_build_object('product_id', v_plain, 'quantity', 1)), 'NO-SUCH-VOUCHER');
      RAISE EXCEPTION USING ERRCODE = 'PZ006', MESSAGE = 'Invalid voucher succeeded';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE 'Invalid, expired%' THEN RAISE; END IF;
    END;

    -- 7. Old client-priced paths are closed.
    BEGIN
      PERFORM public.create_guest_order('{}'::jsonb, '[]'::jsonb);
      RAISE EXCEPTION USING ERRCODE = 'PZ007', MESSAGE = 'create_guest_order is still callable';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RESET ROLE;
    IF EXISTS (SELECT 1 FROM pg_policies WHERE tablename IN ('orders', 'order_items') AND cmd = 'INSERT'
        AND policyname IN ('Authenticated customers can create own orders', 'Authenticated users can insert items into own orders')) THEN
      RAISE EXCEPTION 'Customer INSERT policies on orders are still present';
    END IF;

    -- 7b. Guest email/phone already on existing contacts must not block the order.
    RESET ROLE;
    INSERT INTO public.contacts(full_name, email, phone) VALUES ('Existing A', lower(v_code) || '@a.test', '0700' || right(v_code, 6));
    INSERT INTO public.contacts(full_name, email, phone) VALUES ('Existing B', lower(v_code) || '@b.test', '0711' || right(v_code, 6));
    SET LOCAL ROLE anon;
    -- Same email as A, brand-new phone.
    PERFORM public.place_online_order(
      jsonb_build_object('guest_name', 'G', 'guest_phone', '0799' || right(v_code, 6), 'guest_email', lower(v_code) || '@a.test',
        'delivery_method', 'pickup', 'payment_method', 'cash'),
      jsonb_build_array(jsonb_build_object('product_id', v_plain, 'quantity', 1)));
    -- Email of A, phone of B.
    PERFORM public.place_online_order(
      jsonb_build_object('guest_name', 'G', 'guest_phone', '0711' || right(v_code, 6), 'guest_email', lower(v_code) || '@a.test',
        'delivery_method', 'pickup', 'payment_method', 'cash'),
      jsonb_build_array(jsonb_build_object('product_id', v_plain, 'quantity', 1)));
    RESET ROLE;
    IF (SELECT count(*) FROM public.contacts WHERE email = lower(v_code) || '@a.test') <> 1 THEN
      RAISE EXCEPTION 'Guest contact was duplicated';
    END IF;

    -- 8. Signed-in customer: order is linked to auth.uid(), not to any id the client sends.
    INSERT INTO auth.users(id, email) VALUES (gen_random_uuid(), lower(v_code) || '@example.com') RETURNING id INTO v_user;
    PERFORM set_config('request.jwt.claim.sub', v_user::text, true);
    SET LOCAL ROLE authenticated;
    SELECT * INTO v_order FROM public.place_online_order(
      jsonb_build_object('customer_id', gen_random_uuid(), 'delivery_method', 'ship',
        'shipping_address', 'KN 2 St', 'payment_method', 'cash'),
      jsonb_build_array(jsonb_build_object('product_id', v_plain, 'quantity', 1)));
    RESET ROLE;
    IF NOT EXISTS (SELECT 1 FROM public.orders WHERE id = v_order.id AND customer_id = v_user AND total = 10000 + v_fee) THEN
      RAISE EXCEPTION 'Signed-in order not linked to the caller';
    END IF;
    PERFORM set_config('request.jwt.claim.sub', '', true);

    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'Rollback test fixtures';
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
  END;
  RESET ROLE;
  RAISE NOTICE 'Online checkout tests passed: server pricing, delivery fee, variant/product stock, voucher, closed old paths';
END;
$tests$;
