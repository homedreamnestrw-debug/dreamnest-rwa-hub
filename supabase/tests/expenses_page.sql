-- Tests for the Expenses page: author, checks and shared budgets. Rolls everything back.
DO $tests$
DECLARE v_admin uuid; v_other uuid; v_staff uuid; v_row public.expenses; v_n integer;
BEGIN
  BEGIN
    INSERT INTO auth.users(email) VALUES ('exp-admin@example.com') RETURNING id INTO v_admin;
    INSERT INTO auth.users(email) VALUES ('exp-other@example.com') RETURNING id INTO v_other;
    INSERT INTO auth.users(email) VALUES ('exp-staff@example.com') RETURNING id INTO v_staff;
    INSERT INTO public.user_roles(user_id, role) VALUES (v_admin, 'admin'), (v_other, 'admin'), (v_staff, 'staff');

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
    -- 1. The author is the person signed in, whatever the browser sends, and stays the same after a change.
    INSERT INTO public.expenses(category, amount, created_by, payment_method, paid_to)
      VALUES ('Transport', 8000, v_other, 'cash', 'Rider') RETURNING * INTO v_row;
    ASSERT v_row.created_by = v_admin;
    PERFORM set_config('request.jwt.claim.sub', v_other::text, true);
    UPDATE public.expenses SET amount = 9000, created_by = v_other WHERE id = v_row.id RETURNING * INTO v_row;
    ASSERT v_row.created_by = v_admin AND v_row.amount = 9000;

    -- 2. No zero or negative amounts, no unknown way of paying.
    BEGIN INSERT INTO public.expenses(category, amount) VALUES ('Rent', -5); RAISE EXCEPTION 'negative accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN INSERT INTO public.expenses(category, amount, payment_method) VALUES ('Rent', 5, 'gold'); RAISE EXCEPTION 'method accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- 3. Budgets are shared by admins and hidden from staff.
    INSERT INTO public.expense_budgets(category, amount) VALUES ('Test category', 100000);
    PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
    SELECT count(*) INTO v_n FROM public.expense_budgets WHERE category = 'Test category';
    ASSERT v_n = 1;
    PERFORM set_config('request.jwt.claim.sub', v_staff::text, true);
    SELECT count(*) INTO v_n FROM public.expense_budgets;
    ASSERT v_n = 0;
    SELECT count(*) INTO v_n FROM public.expenses;
    ASSERT v_n = 0;
    BEGIN INSERT INTO public.expense_budgets(category, amount) VALUES ('Staff', 1); RAISE EXCEPTION 'staff wrote a budget';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN RAISE NOTICE 'expenses_page tests passed';
  END;
END $tests$;
