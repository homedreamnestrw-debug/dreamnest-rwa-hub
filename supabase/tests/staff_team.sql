-- Run with a migration-capable connection. Everything is rolled back.
BEGIN;
DO $tests$
DECLARE
  boss uuid := gen_random_uuid(); seller uuid := gen_random_uuid(); late uuid := gen_random_uuid(); fake uuid := gen_random_uuid();
  loc uuid; loc2 uuid; loc3 uuid; v_product uuid; v_variant uuid; v_order uuid; r text; blocked boolean; n integer;
BEGIN
  INSERT INTO auth.users(id, email, email_confirmed_at, confirmation_sent_at) VALUES
    (boss, 'boss@example.invalid', now(), now()), (seller, 'seller@example.invalid', now(), now());
  INSERT INTO public.user_roles(user_id, role) VALUES (boss, 'admin');
  INSERT INTO public.stock_locations(name, is_active) VALUES ('Test 1', true) RETURNING id INTO loc;
  INSERT INTO public.stock_locations(name, is_active) VALUES ('Test 2', true) RETURNING id INTO loc2;
  INSERT INTO public.stock_locations(name, is_active) VALUES ('Test 3', true) RETURNING id INTO loc3;
  INSERT INTO public.products(name, slug, price) VALUES ('Staff test', 'staff-test-x', 1000) RETURNING id INTO v_product;
  INSERT INTO public.product_variants(product_id, variant_name) VALUES (v_product, 'King') RETURNING id INTO v_variant;
  UPDATE public.product_stock SET quantity = 9 WHERE product_id = v_product AND location_id IN (loc, loc2);
  UPDATE public.variant_stock SET quantity = 9 WHERE variant_id = v_variant AND location_id IN (loc, loc2);
  INSERT INTO public.orders(channel, status, payment_status, subtotal, total, location_id, guest_name)
    VALUES ('online', 'pending', 'unpaid', 1000, 1000, loc, 'Guest') RETURNING id INTO v_order;

  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  SET LOCAL ROLE authenticated;
  ASSERT public.staff_add(' Seller@Example.invalid ', '{staff}', loc) = 'added', 'an existing account joins at once';
  ASSERT public.staff_add('late@example.invalid', '{staff,stock_manager}', loc) = 'invited', 'no account yet: invited';
  ASSERT public.staff_add('fake@example.invalid', '{admin}', NULL) = 'invited', 'second invitation';
  ASSERT (SELECT state FROM public.staff_team() WHERE email = 'late@example.invalid') = 'invited', 'invitation is listed';
  FOREACH r IN ARRAY ARRAY[
    format('SELECT public.staff_add(%L, %L)', 'seller@example.invalid', '{admin}'),
    format('SELECT public.staff_add(%L, %L)', 'x@example.invalid', '{customer}'),
    format('SELECT public.staff_add(%L, %L)', 'x@example.invalid', '{}'),
    format('SELECT public.staff_add(%L, %L)', 'not an email', '{staff}'),
    format('SELECT public.staff_remove(%L)', boss),
    format('SELECT public.staff_set_paused(%L, true)', boss),
    format('SELECT public.staff_update(%L, %L, NULL, NULL, NULL)', boss, '{staff}'),
    format('INSERT INTO public.user_roles(user_id, role) VALUES (%L, %L)', seller, 'admin')
  ] LOOP
    blocked := false;
    BEGIN EXECUTE r; EXCEPTION WHEN OTHERS THEN blocked := true; END;
    ASSERT blocked, 'must be refused: ' || r;
  END LOOP;

  -- Signing up: a proven email joins, an email confirmed without proof waits for the admin.
  RESET ROLE;
  INSERT INTO auth.users(id, email, confirmation_sent_at) VALUES (late, 'Late@example.invalid', now());
  ASSERT NOT public.has_role(late, 'staff'), 'not before the email is confirmed';
  UPDATE auth.users SET email_confirmed_at = now() WHERE id = late;
  ASSERT public.has_role(late, 'staff') AND public.has_role(late, 'stock_manager'), 'joins once confirmed';
  ASSERT public.user_assigned_location(late) = loc, 'with the chosen branch';
  INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (fake, 'fake@example.invalid', now());
  ASSERT NOT public.has_role(fake, 'admin'), 'an unproven email gets nothing';
  SET LOCAL ROLE authenticated;
  ASSERT (SELECT state FROM public.staff_team() WHERE email = 'fake@example.invalid') = 'signed_up', 'waits for the admin';
  PERFORM public.staff_cancel_invite('fake@example.invalid');

  -- What a seller tied to one branch cannot do.
  PERFORM set_config('request.jwt.claim.sub', seller::text, true);
  FOREACH r IN ARRAY ARRAY[
    'SELECT * FROM public.staff_team()',
    format('SELECT public.staff_add(%L, %L)', 'x@example.invalid', '{admin}'),
    format('SELECT public.staff_update(%L, %L, NULL, NULL, NULL)', seller, '{admin}'),
    format('SELECT public.staff_remove(%L)', boss),
    'SELECT * FROM public.staff_invites',
    format('UPDATE public.orders SET payment_status = %L WHERE id = %L', 'paid', v_order),
    format('UPDATE public.orders SET total = 1 WHERE id = %L', v_order),
    format('UPDATE public.product_stock SET quantity = 1 WHERE product_id = %L AND location_id = %L', v_product, loc2),
    format('SELECT public.adjust_variant_stock(%L, %L, 1, %L, NULL)', v_variant, loc2, 'adjustment'),
    format('SELECT public.transfer_variant_stock(%L, %L, %L, 1)', v_variant, loc2, loc3),
    format('SELECT public.transfer_stock(%L, %L, %L, 1)', v_product, loc2, loc3)
  ] LOOP
    blocked := false;
    BEGIN EXECUTE r; EXCEPTION WHEN OTHERS THEN blocked := true; END;
    ASSERT blocked, 'must be refused to a seller: ' || r;
  END LOOP;
  UPDATE public.products SET price = 5 WHERE id = v_product; GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'no price change';
  DELETE FROM public.products WHERE id = v_product; GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'no product delete';
  DELETE FROM public.orders WHERE id = v_order; GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'no order delete';
  UPDATE public.profiles SET loyalty_points = 999, city = 'Kigali' WHERE user_id = seller;
  ASSERT (SELECT loyalty_points = 0 AND city = 'Kigali' FROM public.profiles WHERE user_id = seller), 'points stay, the rest saves';

  -- What the seller still does.
  UPDATE public.orders SET status = 'processing' WHERE id = v_order; GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 1, 'moves an order on';
  UPDATE public.product_stock SET quantity = 8 WHERE product_id = v_product AND location_id = loc; GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 1, 'counts own branch';
  INSERT INTO public.product_stock(product_id, location_id, quantity) VALUES (v_product, loc, 7), (v_product, loc2, 9)
    ON CONFLICT (product_id, location_id) DO UPDATE SET quantity = EXCLUDED.quantity;
  PERFORM public.adjust_variant_stock(v_variant, loc, 5, 'adjustment', NULL);
  PERFORM public.transfer_variant_stock(v_variant, loc, loc2, 1);
  PERFORM public.transfer_stock(v_product, loc2, loc, 1); -- asked from another branch

  -- Changing, pausing and removing.
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  PERFORM public.staff_update(seller, '{stock_manager}', NULL, 'Seller One', '0780000000');
  ASSERT public.has_role(seller, 'stock_manager') AND NOT public.has_role(seller, 'staff'), 'role replaced';
  PERFORM public.staff_set_paused(seller, true);
  ASSERT NOT public.has_role(seller, 'stock_manager') AND public.has_role(seller, 'customer'), 'paused has no access but keeps the shop account';
  ASSERT (SELECT state FROM public.staff_team() WHERE user_id = seller) = 'paused', 'paused is listed';
  PERFORM public.staff_update(seller, '{staff}', loc, 'Seller One', NULL);
  ASSERT NOT public.has_role(seller, 'staff'), 'editing does not give access back';
  PERFORM public.staff_set_paused(seller, false);
  ASSERT public.has_role(seller, 'staff'), 'access given back with the edited role';
  PERFORM public.staff_remove(seller);
  ASSERT NOT EXISTS (SELECT 1 FROM public.staff_team() WHERE user_id = seller), 'removed';
  ASSERT (SELECT count(*) FROM public.staff_access_log WHERE person IN ('Seller One', 'seller@example.invalid')) = 6, 'history is complete';
  RESET ROLE;
  RAISE NOTICE 'staff_team tests passed';
END $tests$;
ROLLBACK;
