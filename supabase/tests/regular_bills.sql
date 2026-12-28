-- Tests for regular bills: due days, paying once, undo, calendar, and nothing for staff. Rolls everything back.
DO $tests$
DECLARE v_admin uuid; v_staff uuid; v_bill uuid; v_exp uuid; v_n integer; v_d date; v_soon uuid; v_pay jsonb;
BEGIN
  -- 1. Due days: the 31st comes back after a short month.
  ASSERT public.expense_bill_next('2027-01-31', 'monthly', '2027-01-31') = '2027-02-28';
  ASSERT public.expense_bill_next('2027-01-31', 'monthly', '2027-02-28') = '2027-03-31';
  ASSERT public.expense_bill_next('2027-01-05', 'weekly', '2027-01-05') = '2027-01-12';
  ASSERT public.expense_bill_next('2026-12-31', 'quarterly', '2026-12-31') = '2027-03-31';
  ASSERT public.expense_bill_next('2020-02-29', 'yearly', '2027-02-28') = '2028-02-29';
  BEGIN
    INSERT INTO auth.users(email) VALUES ('bill-admin@example.com') RETURNING id INTO v_admin;
    INSERT INTO auth.users(email) VALUES ('bill-staff@example.com') RETURNING id INTO v_staff;
    INSERT INTO public.user_roles(user_id, role) VALUES (v_admin, 'admin'), (v_staff, 'staff');
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
    INSERT INTO public.expense_bills(name, category, amount, repeats, first_due, next_due)
      VALUES ('Test rent', 'Rent', 600000, 'monthly', '2027-01-31', '2027-01-31') RETURNING id INTO v_bill;
    SELECT start_date INTO STRICT v_d FROM public.calendar_events WHERE linked_entity_id = v_bill;
    ASSERT v_d = '2027-01-31';

    -- 2. Paying records the expense and moves on. A second payment for the same day is refused.
    v_pay := '{"category":"Rent","amount":600000,"description":"Test rent, January","expense_date":"2027-01-30","payment_method":"bank"}';
    ASSERT public.pay_expense_bill(v_bill, '2027-01-31', v_pay) = '2027-02-28';
    BEGIN PERFORM public.pay_expense_bill(v_bill, '2027-01-31', v_pay); RAISE EXCEPTION USING ERRCODE = 'P0098', MESSAGE = 'paid twice';
    EXCEPTION WHEN raise_exception THEN NULL; END;
    SELECT id INTO STRICT v_exp FROM public.expenses WHERE bill_id = v_bill AND created_by = v_admin AND bill_due = '2027-01-31';
    SELECT start_date INTO STRICT v_d FROM public.calendar_events WHERE linked_entity_id = v_bill;
    ASSERT v_d = '2027-02-28';

    -- 3. Deleting that payment makes the bill due again; skipping moves on without one.
    DELETE FROM public.expenses WHERE id = v_exp;
    SELECT next_due INTO v_d FROM public.expense_bills WHERE id = v_bill;
    ASSERT v_d = '2027-01-31';
    ASSERT public.skip_expense_bill(v_bill, '2027-01-31') = '2027-02-28';

    -- 4. The reminder is for admins only and opens Expenses.
    INSERT INTO public.expense_bills(name, category, repeats, first_due, next_due, remind_days)
      VALUES ('Test internet', 'Utilities', 'monthly', (now() AT TIME ZONE 'Africa/Kigali')::date + 1, (now() AT TIME ZONE 'Africa/Kigali')::date + 1, 3) RETURNING id INTO v_soon;
    RESET ROLE;
    PERFORM public.dispatch_calendar_reminders();
    SELECT count(*) INTO v_n FROM public.notifications WHERE title = 'Reminder: Pay: Test internet' AND audience = 'admin' AND link = '/admin/expenses';
    ASSERT v_n = 1;

    -- 5. Staff see no bill anywhere and cannot pay one.
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_staff::text, true);
    SELECT (SELECT count(*) FROM public.expense_bills) + (SELECT count(*) FROM public.calendar_events WHERE linked_entity_type = 'expense_bill')
      + (SELECT count(*) FROM public.notifications WHERE title LIKE '%Test internet') INTO v_n;
    ASSERT v_n = 0, v_n;
    BEGIN PERFORM public.pay_expense_bill(v_bill, '2027-02-28', v_pay); RAISE EXCEPTION USING ERRCODE = 'P0098', MESSAGE = 'staff paid';
    EXCEPTION WHEN raise_exception THEN NULL; END;

    -- 6. Deleting a bill keeps its expenses and clears the calendar.
    PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
    PERFORM public.pay_expense_bill(v_bill, '2027-02-28', v_pay);
    DELETE FROM public.expense_bills WHERE id = v_bill;
    SELECT count(*) INTO v_n FROM public.expenses WHERE description = 'Test rent, January';
    ASSERT v_n = 1;
    SELECT count(*) INTO v_n FROM public.calendar_events WHERE linked_entity_id = v_bill;
    ASSERT v_n = 0;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN RAISE NOTICE 'regular_bills tests passed';
  END;
END $tests$;
