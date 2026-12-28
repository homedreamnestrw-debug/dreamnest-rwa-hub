-- Tests for the emails of online orders. Rolls everything back.
DO $tests$
DECLARE v_product uuid; v_order uuid;
BEGIN
  BEGIN
    UPDATE public.business_settings SET shop_enabled = true;
    INSERT INTO public.products(name, slug, price, stock_quantity, is_active, is_online)
      VALUES ('Mail test', 'mail-test-' || gen_random_uuid(), 10000, 50, true, true) RETURNING id INTO v_product;
    UPDATE public.products SET stock_quantity = 50 WHERE id = v_product;

    -- 1. An online order asks for its emails, and a visitor cannot see or change that row.
    SET LOCAL ROLE anon;
    SELECT o.id INTO v_order FROM public.place_online_order(
      '{"guest_name":"G","guest_phone":"0788000000","delivery_method":"pickup","payment_method":"cash"}', jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1))) o;
    BEGIN PERFORM 1 FROM public.order_emails; RAISE EXCEPTION 'visitor reads'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN INSERT INTO public.order_emails(order_id) VALUES (v_order); RAISE EXCEPTION 'visitor writes'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RESET ROLE;
    ASSERT (SELECT count(*) = 1 AND min(status) = 'asked' FROM public.order_emails WHERE order_id = v_order), 'one waiting row';

    -- 2. A POS sale sends nothing.
    INSERT INTO public.orders(channel, total) VALUES ('in_store', 1) RETURNING id INTO v_order;
    ASSERT NOT EXISTS (SELECT 1 FROM public.order_emails WHERE order_id = v_order), 'no email for a POS sale';

    -- 3. Broken email never stops an order.
    ALTER TABLE public.order_emails RENAME TO order_emails_gone;
    INSERT INTO public.orders(channel, total) VALUES ('online', 1) RETURNING id INTO v_order;
    ASSERT v_order IS NOT NULL, 'order saved';

    RAISE EXCEPTION USING ERRCODE = 'ZZ999', MESSAGE = 'undo';
  EXCEPTION WHEN SQLSTATE 'ZZ999' THEN RAISE NOTICE 'online_order_emails: all tests passed';
  END;
END $tests$;
