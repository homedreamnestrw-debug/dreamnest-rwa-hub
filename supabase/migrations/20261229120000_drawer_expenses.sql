-- Cash expenses paid from the shop drawer: staff add their own small ones, and "Close the day" takes them off by itself.
-- Needs 20261227080000_pos_payments_held_sales_day_close.sql and 20261229080000_regular_bills.sql. Safe to run more than once.
BEGIN;

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS from_drawer boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS closing_id uuid REFERENCES public.pos_day_closings(id) ON DELETE SET NULL;
COMMENT ON COLUMN public.expenses.closing_id IS 'The day closing that counted this cash. Empty: the next closing of the branch counts it.';
CREATE INDEX IF NOT EXISTS expenses_open_drawer_idx ON public.expenses (location_id) WHERE from_drawer AND closing_id IS NULL;

-- Only cash of one branch can come from a drawer, and only a closing marks it as counted.
CREATE OR REPLACE FUNCTION public.tg_expense_drawer() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.from_drawer := COALESCE(NEW.from_drawer AND NEW.payment_method = 'cash' AND NEW.location_id IS NOT NULL, false);
  IF current_user IN ('anon', 'authenticated') THEN
    NEW.closing_id := CASE WHEN TG_OP = 'UPDATE' THEN OLD.closing_id END;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_expense_drawer ON public.expenses;
CREATE TRIGGER trg_expense_drawer BEFORE INSERT OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.tg_expense_drawer();

-- Staff read only what they added themselves, and write only through the two functions below.
DROP POLICY IF EXISTS "Staff see their own cash expenses" ON public.expenses;
CREATE POLICY "Staff see their own cash expenses" ON public.expenses FOR SELECT TO authenticated
  USING (from_drawer AND created_by = auth.uid() AND public.has_role(auth.uid(), 'staff'));

-- Adds or changes an expense paid with cash from the drawer of a branch.
CREATE OR REPLACE FUNCTION public.save_drawer_expense(p_expense jsonb, p_id uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin boolean := public.has_role(auth.uid(), 'admin');
  v_location uuid := (p_expense->>'location_id')::uuid;
  v_amount bigint := (p_expense->>'amount')::bigint;
  v_category text := p_expense->>'category';
  v_old public.expenses;
  v_id uuid;
BEGIN
  IF NOT (v_admin OR public.has_role(auth.uid(), 'staff')) THEN
    RAISE EXCEPTION 'You cannot add cash expenses' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NOT NULL THEN
    SELECT * INTO v_old FROM public.expenses WHERE id = p_id AND from_drawer AND (v_admin OR created_by = auth.uid()) FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'This expense no longer exists'; END IF;
    IF v_old.closing_id IS NOT NULL AND NOT v_admin THEN RAISE EXCEPTION 'The day was already closed with this expense. Ask an admin to change it.'; END IF;
    v_location := v_old.location_id;
  END IF;
  IF v_location IS NULL OR NOT public.can_access_location(v_location)
    OR NOT EXISTS (SELECT 1 FROM public.stock_locations WHERE id = v_location) THEN
    RAISE EXCEPTION 'You cannot use the cash of this branch' USING ERRCODE = '42501';
  END IF;
  IF v_amount IS NULL OR v_amount <= 0 OR COALESCE(v_category, '') = '' THEN RAISE EXCEPTION 'Write the amount and what it was for'; END IF;
  -- Admins open this link.
  IF p_expense->>'receipt_url' !~* '^https?://' THEN RAISE EXCEPTION 'The receipt link must start with https://'; END IF;
  -- The same list and limit as STAFF_CATEGORIES and STAFF_LIMIT in src/lib/drawerExpenses.ts.
  IF NOT v_admin AND v_category NOT IN ('Transport', 'Supplies', 'Utilities', 'Maintenance', 'Other') THEN
    RAISE EXCEPTION 'Only an admin can record this kind of expense';
  END IF;
  IF NOT v_admin AND v_amount > 50000 THEN RAISE EXCEPTION 'Only an admin can record an expense above 50,000 RWF'; END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.expenses (category, amount, description, expense_date, receipt_url, receipt_drive_file_id, location_id,
      payment_method, paid_to, from_drawer)
    VALUES (v_category, v_amount, p_expense->>'description', (now() AT TIME ZONE 'Africa/Kigali')::date, p_expense->>'receipt_url',
      p_expense->>'receipt_drive_file_id', v_location, 'cash', p_expense->>'paid_to', true)
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.expenses SET category = v_category, amount = v_amount, description = p_expense->>'description',
      receipt_url = p_expense->>'receipt_url', receipt_drive_file_id = p_expense->>'receipt_drive_file_id', paid_to = p_expense->>'paid_to'
      WHERE id = p_id RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.delete_drawer_expense(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM public.expenses WHERE id = p_id AND from_drawer
    AND (public.has_role(auth.uid(), 'admin')
      OR (public.has_role(auth.uid(), 'staff') AND created_by = auth.uid() AND closing_id IS NULL));
  IF NOT FOUND THEN RAISE EXCEPTION 'Not deleted. The day may already be closed with this expense: ask an admin.'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.save_drawer_expense(jsonb, uuid), public.delete_drawer_expense(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_drawer_expense(jsonb, uuid), public.delete_drawer_expense(uuid) TO authenticated;

-- As before, plus the cash expenses since the last closing.
CREATE OR REPLACE FUNCTION public.pos_day_summary(p_location uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_from timestamptz;
  v_to timestamptz := clock_timestamp();
  v_opening bigint;
  v_sales jsonb;
  v_credit jsonb;
  v_refunds jsonb;
  v_count integer;
  v_total bigint;
  v_owed bigint;
  v_spent bigint;
  v_spent_count integer;
  v_lines jsonb;
  v_admin boolean := public.has_role(auth.uid(), 'admin');
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
    OR p_location IS NULL OR NOT public.can_access_location(p_location) THEN
    RAISE EXCEPTION 'You cannot see the sales of this branch' USING ERRCODE = '42501';
  END IF;
  SELECT closed_at, cash_left INTO v_from, v_opening FROM public.pos_day_closings
    WHERE location_id = p_location ORDER BY closed_at DESC LIMIT 1;
  v_from := COALESCE(v_from, date_trunc('day', now() AT TIME ZONE 'Africa/Kigali') AT TIME ZONE 'Africa/Kigali');

  SELECT COALESCE(jsonb_object_agg(m, a), '{}') INTO v_sales FROM (
    SELECT p.payment_method::text AS m, sum(p.amount) AS a
      FROM public.pos_sale_payments p JOIN public.orders o ON o.id = p.order_id
     WHERE p.location_id = p_location AND p.created_at > v_from AND p.created_at <= v_to AND o.status <> 'cancelled'
     GROUP BY 1) s;
  SELECT COALESCE(jsonb_object_agg(m, a), '{}') INTO v_credit FROM (
    SELECT c.payment_method::text AS m, sum(c.amount) AS a
      FROM public.credit_payments c JOIN public.orders o ON o.id = c.order_id
     WHERE o.location_id = p_location AND c.created_at > v_from AND c.created_at <= v_to AND o.status <> 'cancelled'
     GROUP BY 1) s;
  -- Money received before this period on sales cancelled during it.
  SELECT COALESCE(jsonb_object_agg(m, a), '{}') INTO v_refunds FROM (
    SELECT x.m, sum(x.a) AS a FROM (
      SELECT p.order_id, p.payment_method::text AS m, p.amount AS a, p.created_at FROM public.pos_sale_payments p
      UNION ALL
      SELECT c.order_id, c.payment_method::text, c.amount, c.created_at FROM public.credit_payments c
    ) x JOIN public.orders o ON o.id = x.order_id
     WHERE o.location_id = p_location AND o.status = 'cancelled'
       AND o.cancelled_at > v_from AND o.cancelled_at <= v_to AND x.created_at <= v_from
     GROUP BY x.m) s;
  SELECT count(*), COALESCE(sum(o.total), 0),
         COALESCE(sum(CASE WHEN o.payment_status IN ('unpaid', 'partial') THEN o.total
           - COALESCE((SELECT sum(c.amount) FROM public.credit_payments c WHERE c.order_id = o.id), 0) ELSE 0 END), 0)
    INTO v_count, v_total, v_owed
    FROM public.orders o
   WHERE o.location_id = p_location AND o.channel = 'in_store' AND o.status <> 'cancelled'
     AND o.created_at > v_from AND o.created_at <= v_to;

  -- The closing needs the total. Only an admin gets the expenses that others added.
  SELECT count(*), COALESCE(sum(e.amount), 0),
         COALESCE(jsonb_agg(jsonb_build_object('id', e.id, 'amount', e.amount, 'what', COALESCE(e.description, e.category), 'at', e.created_at,
           'by', CASE WHEN e.created_by IS DISTINCT FROM auth.uid() THEN (SELECT full_name FROM public.profiles WHERE user_id = e.created_by LIMIT 1) END)
           ORDER BY e.created_at, e.id) FILTER (WHERE v_admin OR e.created_by = auth.uid()), '[]')
    INTO v_spent_count, v_spent, v_lines
    FROM public.expenses e WHERE e.location_id = p_location AND e.from_drawer AND e.closing_id IS NULL;

  RETURN jsonb_build_object('expenses', v_lines, 'expenses_total', v_spent, 'expenses_count', v_spent_count,
    'period_start', v_from, 'period_end', v_to, 'opening_cash', COALESCE(v_opening, 0),
    'sales_count', v_count, 'sales_total', v_total, 'still_owed', v_owed,
    'sales', v_sales, 'credit_payments', v_credit, 'refunds', v_refunds,
    'cash_in', COALESCE((v_sales->>'cash')::bigint, 0) + COALESCE((v_credit->>'cash')::bigint, 0)
      - COALESCE((v_refunds->>'cash')::bigint, 0));
END;
$$;

-- As before, but those expenses come off the expected cash and are marked as counted.
CREATE OR REPLACE FUNCTION public.close_pos_day(
  p_location uuid, p_opening_cash bigint, p_cash_out bigint, p_counted_cash bigint,
  p_cash_left bigint DEFAULT 0, p_note text DEFAULT NULL
) RETURNS public.pos_day_closings
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_summary jsonb;
  v_expected bigint;
  v_row public.pos_day_closings;
  v_ids uuid[];
  v_spent bigint;
BEGIN
  IF p_opening_cash IS NULL OR p_opening_cash < 0 OR p_cash_out IS NULL OR p_cash_out < 0
    OR p_counted_cash IS NULL OR p_counted_cash < 0 OR p_cash_left IS NULL OR p_cash_left < 0 OR p_cash_left > p_counted_cash THEN
    RAISE EXCEPTION 'Check the cash amounts';
  END IF;
  -- Wait for sales being saved right now, so none falls between two closings.
  PERFORM pg_advisory_xact_lock(hashtextextended('pos-day:' || p_location::text, 0));
  v_summary := public.pos_day_summary(p_location);
  -- Expenses paid from the drawer come off by themselves; p_cash_out is any other cash taken out.
  SELECT array_agg(d.id), COALESCE(sum(d.amount), 0) INTO v_ids, v_spent FROM (
    SELECT id, amount FROM public.expenses WHERE location_id = p_location AND from_drawer AND closing_id IS NULL FOR UPDATE) d;
  -- Staff can read closings, so the list itself is not kept there.
  v_summary := (v_summary - 'expenses') || jsonb_build_object('expenses_total', v_spent, 'expenses_count', COALESCE(array_length(v_ids, 1), 0));
  v_expected := p_opening_cash + (v_summary->>'cash_in')::bigint - v_spent - p_cash_out;
  INSERT INTO public.pos_day_closings (location_id, period_start, closed_at, opening_cash, cash_out, expected_cash,
    counted_cash, difference, cash_left, summary, note, closed_by)
  VALUES (p_location, (v_summary->>'period_start')::timestamptz, (v_summary->>'period_end')::timestamptz,
    p_opening_cash, p_cash_out + v_spent, v_expected, p_counted_cash, p_counted_cash - v_expected, p_cash_left, v_summary,
    NULLIF(btrim(p_note), ''), auth.uid())
  RETURNING * INTO v_row;
  UPDATE public.expenses SET closing_id = v_row.id WHERE id = ANY (v_ids);
  RETURN v_row;
END;
$$;

-- As before, plus "from the drawer".
CREATE OR REPLACE FUNCTION public.pay_expense_bill(p_bill uuid, p_due date, p_expense jsonb) RETURNS date
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  b public.expense_bills;
  v_next date;
BEGIN
  SELECT * INTO b FROM public.expense_bills WHERE id = p_bill FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This bill no longer exists'; END IF;
  IF b.next_due <> p_due THEN RAISE EXCEPTION 'This bill was already paid or changed. Reload the page.'; END IF;
  INSERT INTO public.expenses (category, amount, description, expense_date, receipt_url, receipt_drive_file_id, location_id,
    payment_method, paid_to, from_drawer, bill_id, bill_due)
  VALUES (p_expense->>'category', (p_expense->>'amount')::bigint, p_expense->>'description', (p_expense->>'expense_date')::date,
    p_expense->>'receipt_url', p_expense->>'receipt_drive_file_id', (p_expense->>'location_id')::uuid,
    p_expense->>'payment_method', p_expense->>'paid_to', COALESCE((p_expense->>'from_drawer')::boolean, false), b.id, p_due);
  v_next := public.expense_bill_next(b.first_due, b.repeats, p_due);
  UPDATE public.expense_bills SET next_due = v_next WHERE id = b.id;
  RETURN v_next;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT count(*) = 2 AS drawer_expenses_ready FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'expenses' AND column_name IN ('from_drawer', 'closing_id');
