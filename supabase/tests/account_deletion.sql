-- Tests for delete_my_account, unsubscribe_newsletter and my_newsletter_status.
-- Creates its own fixtures and rolls everything back.
DO $tests$
DECLARE
  v_user uuid;
  v_staff uuid;
  v_prod uuid;
  v_done_order uuid;
  v_open_order uuid;
  v_email text := 'del-test-' || substr(md5(random()::text), 1, 8) || '@example.com';
  v_status boolean;
BEGIN
  BEGIN
    INSERT INTO public.products(name, slug, price, stock_quantity, is_active, is_online)
      VALUES ('Deletion test pillow', 'del-test-' || substr(md5(random()::text), 1, 8), 10000, 5, true, true)
      RETURNING id INTO v_prod;
    INSERT INTO auth.users(email) VALUES (v_email) RETURNING id INTO v_user;
    INSERT INTO auth.users(email) VALUES ('staff-' || v_email) RETURNING id INTO v_staff;
    INSERT INTO public.user_roles(user_id, role) VALUES (v_staff, 'staff');

    INSERT INTO public.newsletter_subscribers(email) VALUES (upper(v_email));
    INSERT INTO public.cart_items(user_id, product_id) VALUES (v_user, v_prod);
    INSERT INTO public.wishlist_items(user_id, product_id) VALUES (v_user, v_prod);
    INSERT INTO public.reviews(user_id, product_id, rating) VALUES (v_user, v_prod, 5);
    INSERT INTO public.loyalty_points_log(customer_id, points) VALUES (v_user, 10);
    INSERT INTO public.orders(customer_id, status) VALUES (v_user, 'delivered') RETURNING id INTO v_done_order;
    INSERT INTO public.orders(customer_id, status) VALUES (v_user, 'processing') RETURNING id INTO v_open_order;

    -- 1. Newsletter status sees the subscription (case-insensitive).
    PERFORM set_config('request.jwt.claim.sub', v_user::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user, 'email', v_email)::text, true);
    SET LOCAL ROLE authenticated;
    v_status := public.my_newsletter_status();
    RESET ROLE;
    IF NOT v_status THEN RAISE EXCEPTION 'my_newsletter_status should be true'; END IF;

    -- 2. Open order blocks deletion.
    BEGIN
      SET LOCAL ROLE authenticated;
      PERFORM public.delete_my_account();
      RAISE EXCEPTION 'expected refusal';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE 'You have an order in progress%' THEN RAISE; END IF;
    END;
    RESET ROLE;
    IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_user) THEN RAISE EXCEPTION 'user deleted despite open order'; END IF;

    -- 3. Staff cannot delete themselves.
    PERFORM set_config('request.jwt.claim.sub', v_staff::text, true);
    BEGIN
      SET LOCAL ROLE authenticated;
      PERFORM public.delete_my_account();
      RAISE EXCEPTION 'expected refusal';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE 'Staff accounts%' THEN RAISE; END IF;
    END;
    RESET ROLE;

    -- 4. Once the order is delivered, deletion succeeds.
    UPDATE public.orders SET payment_approved = true, status = 'delivered' WHERE id = v_open_order;
    PERFORM set_config('request.jwt.claim.sub', v_user::text, true);
    SET LOCAL ROLE authenticated;
    PERFORM public.delete_my_account();
    RESET ROLE;
    IF EXISTS (SELECT 1 FROM auth.users WHERE id = v_user)
      OR EXISTS (SELECT 1 FROM public.profiles WHERE user_id = v_user)
      OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_user)
      OR EXISTS (SELECT 1 FROM public.cart_items WHERE user_id = v_user)
      OR EXISTS (SELECT 1 FROM public.wishlist_items WHERE user_id = v_user)
      OR EXISTS (SELECT 1 FROM public.reviews WHERE user_id = v_user)
      OR EXISTS (SELECT 1 FROM public.loyalty_points_log WHERE customer_id = v_user)
      OR EXISTS (SELECT 1 FROM public.newsletter_subscribers WHERE lower(email) = v_email) THEN
      RAISE EXCEPTION 'personal data left after deletion';
    END IF;
    IF (SELECT count(*) FROM public.orders WHERE id IN (v_done_order, v_open_order) AND customer_id IS NULL) <> 2 THEN
      RAISE EXCEPTION 'orders should be kept and unlinked';
    END IF;

    -- 5. Guest unsubscribe by email (anon), case-insensitive and silent if missing.
    INSERT INTO public.newsletter_subscribers(email) VALUES (v_email);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    SET LOCAL ROLE anon;
    PERFORM public.unsubscribe_newsletter('  ' || upper(v_email) || ' ');
    PERFORM public.unsubscribe_newsletter('nobody@example.com');
    RESET ROLE;
    IF EXISTS (SELECT 1 FROM public.newsletter_subscribers WHERE lower(email) = v_email) THEN
      RAISE EXCEPTION 'unsubscribe did not remove the email';
    END IF;

    RAISE NOTICE 'account_deletion: all tests passed';
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0001', HINT = 'ok';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_email = PG_EXCEPTION_HINT;
    IF v_email IS DISTINCT FROM 'ok' THEN RAISE; END IF;
  END;
END
$tests$;
