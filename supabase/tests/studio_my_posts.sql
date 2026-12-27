-- Tests for the Studio's "My posts": calendar entries, reminder links, ideas and results.
-- Creates its own fixtures and rolls everything back.
DO $tests$
DECLARE
  v_admin uuid; v_staff uuid; v_shopper uuid; v_prod uuid; v_post uuid; v_order uuid; v_shop uuid;
  v_event public.calendar_events; v_row record; v_link text;
BEGIN
  BEGIN
    INSERT INTO auth.users(email) VALUES ('studio-admin@example.com') RETURNING id INTO v_admin;
    INSERT INTO auth.users(email) VALUES ('studio-staff@example.com') RETURNING id INTO v_staff;
    INSERT INTO auth.users(email) VALUES ('studio-shopper@example.com') RETURNING id INTO v_shopper;
    INSERT INTO public.user_roles(user_id, role) VALUES (v_admin, 'admin'), (v_staff, 'staff');
    INSERT INTO public.products(name, slug, price, stock_quantity, is_active, is_online)
      VALUES ('Studio test pillow', 'studio-test-' || substr(md5(random()::text), 1, 8), 10000, 40, true, true) RETURNING id INTO v_prod;

    INSERT INTO public.stock_locations(name) VALUES ('Studio test shop') RETURNING id INTO v_shop;
    INSERT INTO public.product_stock(product_id, location_id, quantity) VALUES (v_prod, v_shop, 40)
      ON CONFLICT (product_id, location_id) DO UPDATE SET quantity = 40;

    -- 1. Planning puts the post on the team's calendar at Kigali time.
    INSERT INTO public.creative_assets(asset_type, product_id, title, status, planned_for, created_by)
      VALUES ('product_card', v_prod, 'Test pillow', 'planned', '2027-01-05 18:00+02', v_staff) RETURNING id INTO v_post;
    SELECT * INTO STRICT v_event FROM public.calendar_events WHERE linked_entity_id = v_post;
    ASSERT v_event.title = 'Post: Test pillow' AND v_event.start_date = '2027-01-05' AND v_event.start_time = '18:00' AND v_event.for_team;

    -- 2. A new time moves the same entry.
    UPDATE public.creative_assets SET planned_for = '2027-01-06 09:30+02' WHERE id = v_post;
    SELECT * INTO STRICT v_event FROM public.calendar_events WHERE linked_entity_id = v_post;
    ASSERT v_event.start_date = '2027-01-06' AND v_event.start_time = '09:30';

    -- 3. The reminder opens the post.
    INSERT INTO public.notifications(audience, type, title, body, link, metadata)
      VALUES ('staff', 'calendar', 'x', 'x', '/admin/calendar', jsonb_build_object('event_id', v_event.id)) RETURNING link INTO v_link;
    ASSERT v_link = '/admin/creative-studio?post=' || v_post, v_link;
    INSERT INTO public.notifications(audience, type, title, body, link, metadata)
      VALUES ('staff', 'calendar', 'x', 'x', '/admin/calendar', '{}') RETURNING link INTO v_link;
    ASSERT v_link = '/admin/calendar';

    -- 4. Ticking the calendar marks it posted, and back.
    PERFORM set_config('request.jwt.claim.sub', v_staff::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_staff)::text, true);
    PERFORM public.calendar_set_done(v_event.id, v_event.start_date, true);
    ASSERT (SELECT status = 'posted' AND posted_at IS NOT NULL FROM public.creative_assets WHERE id = v_post), 'ticked';
    PERFORM public.calendar_set_done(v_event.id, v_event.start_date, false);
    ASSERT (SELECT status = 'planned' AND posted_at IS NULL FROM public.creative_assets WHERE id = v_post), 'unticked';

    -- 5. Posting from the Studio completes the entry; a draft or a deleted post has none.
    UPDATE public.creative_assets SET status = 'posted' WHERE id = v_post;
    ASSERT (SELECT status = 'completed' FROM public.calendar_events WHERE linked_entity_id = v_post);
    UPDATE public.creative_assets SET status = 'planned' WHERE id = v_post;
    ASSERT (SELECT count(*) = 1 AND bool_and(status = 'pending') FROM public.calendar_events WHERE linked_entity_id = v_post);
    UPDATE public.creative_assets SET status = 'draft' WHERE id = v_post;
    ASSERT NOT EXISTS (SELECT 1 FROM public.calendar_events WHERE linked_entity_id = v_post);

    -- 6. A planned post needs a date.
    BEGIN
      INSERT INTO public.creative_assets(asset_type, status) VALUES ('product_card', 'planned');
      RAISE EXCEPTION 'planned without a date was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    -- 7. Results count real sales on both sides of the post, for admins only.
    UPDATE public.creative_assets SET status = 'posted', posted_at = now() - interval '3 days' WHERE id = v_post;
    INSERT INTO public.orders(location_id, channel, status, created_at) VALUES (v_shop, 'in_store', 'delivered', now() - interval '4 days') RETURNING id INTO v_order;
    INSERT INTO public.order_items(order_id, product_id, quantity, unit_price, total) VALUES (v_order, v_prod, 2, 1, 2);
    INSERT INTO public.orders(location_id, channel, status, created_at) VALUES (v_shop, 'in_store', 'delivered', now() - interval '1 day') RETURNING id INTO v_order;
    INSERT INTO public.order_items(order_id, product_id, quantity, unit_price, total) VALUES (v_order, v_prod, 5, 1, 5);
    INSERT INTO public.orders(location_id, channel, status, created_at) VALUES (v_shop, 'online', 'pending', now() - interval '1 day') RETURNING id INTO v_order;
    INSERT INTO public.order_items(order_id, product_id, quantity, unit_price, total) VALUES (v_order, v_prod, 9, 1, 9);
    BEGIN
      PERFORM * FROM public.studio_post_results(ARRAY[v_post]);
      RAISE EXCEPTION 'staff saw sales';
    EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'Not allowed', SQLERRM;
    END;
    PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin)::text, true);
    SELECT * INTO STRICT v_row FROM public.studio_post_results(ARRAY[v_post]);
    ASSERT v_row.sold_before = 2 AND v_row.sold_after = 5, v_row::text;

    -- 8. Activity knows the last post and the refill; shoppers cannot read it.
    DELETE FROM public.stock_movements WHERE product_id = v_prod;
    UPDATE public.products SET stock_quantity = 40 WHERE id = v_prod;
    INSERT INTO public.stock_movements(product_id, movement_type, quantity, previous_stock, new_stock, created_at)
      VALUES (v_prod, 'restock', 10, 0, 10, now() - interval '1 hour');
    SELECT * INTO STRICT v_row FROM public.studio_product_activity() WHERE product_id = v_prod;
    ASSERT v_row.restocked_at IS NULL, 'one empty branch is not back in stock';
    UPDATE public.stock_movements SET quantity = 40, new_stock = 40 WHERE product_id = v_prod;
    SELECT * INTO STRICT v_row FROM public.studio_product_activity() WHERE product_id = v_prod;
    ASSERT v_row.last_post IS NOT NULL AND v_row.restocked_at IS NOT NULL AND NOT v_row.slow, v_row::text;
    PERFORM set_config('request.jwt.claim.sub', v_shopper::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_shopper)::text, true);
    BEGIN
      PERFORM * FROM public.studio_product_activity();
      RAISE EXCEPTION 'a shopper saw it';
    EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'Not allowed', SQLERRM;
    END;

    -- 9. Deleting a planned post clears the calendar.
    UPDATE public.creative_assets SET status = 'planned' WHERE id = v_post;
    DELETE FROM public.creative_assets WHERE id = v_post;
    ASSERT NOT EXISTS (SELECT 1 FROM public.calendar_events WHERE linked_entity_id = v_post);
    RAISE EXCEPTION 'ROLLBACK_OK';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'ROLLBACK_OK' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'studio_my_posts: all tests passed';
END $tests$;
