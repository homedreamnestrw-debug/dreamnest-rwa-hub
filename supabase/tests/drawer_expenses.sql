-- Tests for cash expenses from the drawer: what staff may do and see, and the day closing. Rolls everything back.
DO $tests$
DECLARE
  v_admin uuid; v_a uuid; v_b uuid; v_stock uuid; v_shop uuid; v_other uuid; v_mine uuid; v_theirs uuid; v_bank uuid; s jsonb; c public.pos_day_closings;
  v_n integer; v_try text; v_msg text;
  base jsonb;
BEGIN
  BEGIN
    INSERT INTO auth.users(email) VALUES ('drawer-admin@example.com') RETURNING id INTO v_admin;
    INSERT INTO auth.users(email) VALUES ('drawer-a@example.com') RETURNING id INTO v_a;
    INSERT INTO auth.users(email) VALUES ('drawer-b@example.com') RETURNING id INTO v_b;
    INSERT INTO auth.users(email) VALUES ('drawer-stock@example.com') RETURNING id INTO v_stock;
    INSERT INTO public.user_roles(user_id, role) VALUES (v_admin, 'admin'), (v_a, 'staff'), (v_b, 'staff'), (v_stock, 'stock_manager');
    INSERT INTO public.stock_locations(name) VALUES ('Drawer shop') RETURNING id INTO v_shop;
    INSERT INTO public.stock_locations(name) VALUES ('Drawer other') RETURNING id INTO v_other;
    base := jsonb_build_object('location_id', v_shop, 'category', 'Transport', 'amount', 8000, 'description', 'Moto');
    SET LOCAL ROLE authenticated;

    -- 1. Staff add small ones; the server chooses cash, today and the name.
    PERFORM set_config('request.jwt.claim.sub', v_a::text, true);
    v_mine := public.save_drawer_expense(base || '{"expense_date":"2020-01-01","payment_method":"bank"}');
    ASSERT EXISTS (SELECT 1 FROM public.expenses WHERE id = v_mine AND created_by = v_a AND from_drawer AND payment_method = 'cash'
      AND expense_date = (now() AT TIME ZONE 'Africa/Kigali')::date), 'saved as cash of today';
    FOREACH v_try IN ARRAY ARRAY['{"category":"Rent"}', '{"category":"Salaries"}', '{"amount":50001}', '{"amount":0}', '{"receipt_url":"javascript:alert(1)"}'] LOOP
      BEGIN PERFORM public.save_drawer_expense(base || v_try::jsonb); RAISE EXCEPTION USING ERRCODE = 'P0098', MESSAGE = 'accepted ' || v_try;
      EXCEPTION WHEN raise_exception THEN NULL; END;
    END LOOP;

    -- 2. Not past the functions, and nothing of others.
    BEGIN INSERT INTO public.expenses(category, amount, from_drawer, payment_method, location_id) VALUES ('Other', 5, true, 'cash', v_shop);
      RAISE EXCEPTION USING ERRCODE = 'P0098', MESSAGE = 'staff wrote the table';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    UPDATE public.expenses SET amount = 1 WHERE id = v_mine; GET DIAGNOSTICS v_n = ROW_COUNT; ASSERT v_n = 0;
    DELETE FROM public.expenses WHERE id = v_mine; GET DIAGNOSTICS v_n = ROW_COUNT; ASSERT v_n = 0;
    PERFORM set_config('request.jwt.claim.sub', v_b::text, true);
    v_theirs := public.save_drawer_expense(base || '{"amount":5000,"description":"Cleaning"}');
    SELECT count(*) INTO v_n FROM public.expenses; ASSERT v_n = 1, 'only their own';
    BEGIN PERFORM public.save_drawer_expense(base, v_mine); RAISE EXCEPTION USING ERRCODE = 'P0098', MESSAGE = 'changed one of others';
    EXCEPTION WHEN raise_exception THEN NULL; END;
    BEGIN PERFORM public.delete_drawer_expense(v_mine); RAISE EXCEPTION USING ERRCODE = 'P0098', MESSAGE = 'deleted one of others';
    EXCEPTION WHEN raise_exception THEN NULL; END;
    PERFORM set_config('request.jwt.claim.sub', v_stock::text, true);
    BEGIN PERFORM public.save_drawer_expense(base); RAISE EXCEPTION USING ERRCODE = 'P0098', MESSAGE = 'stock manager added one';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    -- 3. An admin: only cash of a branch can be from the drawer, and the browser cannot mark it as counted.
    PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
    INSERT INTO public.expenses(category, amount, from_drawer, payment_method, location_id) VALUES ('Rent', 900, true, 'bank', v_shop) RETURNING id INTO v_bank;
    ASSERT NOT (SELECT from_drawer FROM public.expenses WHERE id = v_bank);
    INSERT INTO public.expenses(category, amount, from_drawer, payment_method, location_id) VALUES ('Salaries', 60000, true, 'cash', v_shop);
    INSERT INTO public.expenses(category, amount, from_drawer, payment_method, location_id) VALUES ('Other', 700, true, 'cash', v_other);
    s := public.pos_day_summary(v_shop);
    ASSERT (s->>'expenses_total')::int = 73000 AND jsonb_array_length(s->'expenses') = 3, s::text;

    -- 4. Staff get the total for the count, but only their own lines. Closing counts each expense once.
    PERFORM set_config('request.jwt.claim.sub', v_a::text, true);
    s := public.pos_day_summary(v_shop);
    ASSERT (s->>'expenses_total')::int = 73000 AND (s->>'expenses_count')::int = 3 AND jsonb_array_length(s->'expenses') = 1
      AND s->'expenses'->0->>'what' = 'Moto', s::text;
    PERFORM public.save_drawer_expense(base || '{"amount":9000}', v_mine);
    c := public.close_pos_day(v_shop, 100000, 1000, 25000, 25000, 'bank');
    ASSERT c.expected_cash = 25000 AND c.difference = 0 AND c.cash_out = 75000 AND NOT c.summary ? 'expenses', c::text;
    ASSERT (public.pos_day_summary(v_shop)->>'expenses_total')::int = 0;
    ASSERT (SELECT closing_id FROM public.expenses WHERE id = v_mine) = c.id;

    -- 5. After closing only an admin can change it, and it stays counted.
    BEGIN PERFORM public.save_drawer_expense(base, v_mine); RAISE EXCEPTION USING ERRCODE = 'P0098', MESSAGE = 'changed after closing';
    EXCEPTION WHEN raise_exception THEN NULL; END;
    BEGIN PERFORM public.delete_drawer_expense(v_mine); RAISE EXCEPTION USING ERRCODE = 'P0098', MESSAGE = 'deleted after closing';
    EXCEPTION WHEN raise_exception THEN NULL; END;
    PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
    UPDATE public.expenses SET amount = 9500, closing_id = NULL WHERE id = v_mine;
    ASSERT (public.pos_day_summary(v_shop)->>'expenses_total')::int = 0;
    ASSERT (public.pos_day_summary(v_other)->>'expenses_total')::int = 700, 'the other branch is not touched';
    RAISE EXCEPTION USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
  END;
  RAISE NOTICE 'drawer_expenses tests passed';
END $tests$;
