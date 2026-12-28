-- Tests for free delivery from an amount, the pay code and the opening hours. Rolls everything back.
DO $tests$
DECLARE v_product uuid; v_order record; v_admin uuid; v_staff uuid; v_n integer;
BEGIN
  BEGIN
    INSERT INTO auth.users(email) VALUES ('shop-admin@example.com') RETURNING id INTO v_admin;
    INSERT INTO auth.users(email) VALUES ('shop-staff@example.com') RETURNING id INTO v_staff;
    INSERT INTO public.user_roles(user_id, role) VALUES (v_admin, 'admin'), (v_staff, 'staff');
    UPDATE public.business_settings SET delivery_fee = 2000, free_delivery_from = 50000, shop_enabled = true;
    INSERT INTO public.products(name, slug, price, stock_quantity, is_active, is_online)
      VALUES ('Fee test', 'fee-test-' || gen_random_uuid(), 10000, 50, true, true) RETURNING id INTO v_product;
    UPDATE public.products SET stock_quantity = 50 WHERE id = v_product;

    -- 1. The fee stops exactly at the amount, and never applies to pickup.
    SET LOCAL ROLE anon;
    FOR v_order IN SELECT * FROM (VALUES (4, 'ship', 2000), (5, 'ship', 0), (6, 'ship', 0), (1, 'pickup', 0)) t(qty, how, fee) LOOP
      ASSERT (SELECT o.delivery_fee = v_order.fee AND o.total = v_order.qty * 10000 + v_order.fee FROM public.place_online_order(
        jsonb_build_object('guest_name', 'G', 'guest_phone', '0788000000', 'delivery_method', v_order.how, 'shipping_address', 'KN 1', 'payment_method', 'cash'),
        jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', v_order.qty))) o), format('%s x %s', v_order.qty, v_order.how);
    END LOOP;
    -- 2. Visitors read the new settings but cannot touch them.
    ASSERT (SELECT free_delivery_from = 50000 AND pay_code IS NOT NULL FROM public.get_public_business_settings());
    RESET ROLE;
    UPDATE public.business_settings SET free_delivery_from = NULL;
    SET LOCAL ROLE anon;
    ASSERT (SELECT o.delivery_fee = 2000 FROM public.place_online_order(
      '{"guest_name":"G","guest_phone":"0788000000","delivery_method":"ship","shipping_address":"KN 1","payment_method":"cash"}',
      jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 9))) o), 'empty means never free';
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_staff)::text, true), set_config('request.jwt.claim.sub', v_staff::text, true);
    UPDATE public.business_settings SET pay_code = '111222';
    GET DIAGNOSTICS v_n = ROW_COUNT;
    ASSERT v_n = 0, 'staff changed the pay code';
    -- 3. An admin can, within the rules.
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin)::text, true), set_config('request.jwt.claim.sub', v_admin::text, true);
    UPDATE public.business_settings SET pay_code = '111222', opening_hours = '{"week":[["09:00","19:00"],null,null,null,null,null,null],"closed":[]}';
    GET DIAGNOSTICS v_n = ROW_COUNT;
    ASSERT v_n = 1;
    BEGIN UPDATE public.business_settings SET pay_code = '12a'; RAISE EXCEPTION 'bad code accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN UPDATE public.business_settings SET opening_hours = '{"week":[],"closed":[]}'; RAISE EXCEPTION 'bad hours accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE EXCEPTION 'ROLLBACK_OK';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'ROLLBACK_OK' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'shop_controls: all tests passed';
END $tests$;
