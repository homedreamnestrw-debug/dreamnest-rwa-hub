-- Regular bills (rent, salaries, internet): when they are due, a calendar reminder, and "Paid" as one step.
-- Administrators only. Needs 20261228230000_expenses_page.sql. Safe to run more than once.
BEGIN;

CREATE TABLE IF NOT EXISTS public.expense_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  category text NOT NULL CHECK (char_length(category) BETWEEN 1 AND 40),
  amount bigint CHECK (amount > 0),
  paid_to text CHECK (char_length(paid_to) <= 120),
  payment_method text CHECK (payment_method IN ('cash', 'mtn_momo', 'airtel_money', 'bank', 'card')),
  location_id uuid REFERENCES public.stock_locations(id) ON DELETE SET NULL,
  repeats text NOT NULL DEFAULT 'monthly' CHECK (repeats IN ('weekly', 'monthly', 'quarterly', 'yearly')),
  first_due date NOT NULL,
  next_due date NOT NULL,
  remind_days integer NOT NULL DEFAULT 3 CHECK (remind_days BETWEEN 0 AND 30),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (next_due >= first_due)
);
COMMENT ON COLUMN public.expense_bills.amount IS 'Empty when the amount is different every time.';
COMMENT ON COLUMN public.expense_bills.first_due IS 'Due days are counted from here, so the 31st comes back after a short month.';

ALTER TABLE public.expense_bills ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.expense_bills FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.expense_bills TO authenticated;
GRANT ALL ON public.expense_bills TO service_role;
DROP POLICY IF EXISTS "Admins manage regular bills" ON public.expense_bills;
CREATE POLICY "Admins manage regular bills" ON public.expense_bills FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP TRIGGER IF EXISTS trg_expense_bills_updated ON public.expense_bills;
CREATE TRIGGER trg_expense_bills_updated BEFORE UPDATE ON public.expense_bills
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Which bill, and which of its due days, an expense paid. One payment per due day.
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS bill_id uuid REFERENCES public.expense_bills(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS bill_due date;
CREATE UNIQUE INDEX IF NOT EXISTS expenses_one_payment_per_bill ON public.expenses(bill_id, bill_due) WHERE bill_id IS NOT NULL;

-- The first due day after p_after.
CREATE OR REPLACE FUNCTION public.expense_bill_next(p_first date, p_repeats text, p_after date) RETURNS date
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT min(d) FROM (
    SELECT (p_first + n * CASE p_repeats WHEN 'weekly' THEN interval '7 days' WHEN 'monthly' THEN interval '1 month'
                                         WHEN 'quarterly' THEN interval '3 months' ELSE interval '1 year' END)::date AS d
    FROM generate_series(0, GREATEST(p_after - p_first, 0) / 7 + 1) AS n
  ) days WHERE d > p_after;
$$;

-- Records the payment and moves the bill to its next due day, together or not at all.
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
    payment_method, paid_to, bill_id, bill_due)
  VALUES (p_expense->>'category', (p_expense->>'amount')::bigint, p_expense->>'description', (p_expense->>'expense_date')::date,
    p_expense->>'receipt_url', p_expense->>'receipt_drive_file_id', (p_expense->>'location_id')::uuid,
    p_expense->>'payment_method', p_expense->>'paid_to', b.id, p_due);
  v_next := public.expense_bill_next(b.first_due, b.repeats, p_due);
  UPDATE public.expense_bills SET next_due = v_next WHERE id = b.id;
  RETURN v_next;
END $$;

-- Nothing to pay this time.
CREATE OR REPLACE FUNCTION public.skip_expense_bill(p_bill uuid, p_due date) RETURNS date
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_next date;
BEGIN
  UPDATE public.expense_bills SET next_due = public.expense_bill_next(first_due, repeats, p_due)
    WHERE id = p_bill AND next_due = p_due RETURNING next_due INTO v_next;
  IF NOT FOUND THEN RAISE EXCEPTION 'This bill was already paid or changed. Reload the page.'; END IF;
  RETURN v_next;
END $$;
REVOKE ALL ON FUNCTION public.expense_bill_next(date, text, date), public.pay_expense_bill(uuid, date, jsonb),
  public.skip_expense_bill(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.expense_bill_next(date, text, date), public.pay_expense_bill(uuid, date, jsonb),
  public.skip_expense_bill(uuid, date) TO authenticated;

-- Deleting the last payment of a bill makes it due again.
CREATE OR REPLACE FUNCTION public.tg_expense_bill_unpaid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.expense_bills b SET next_due = OLD.bill_due
    WHERE b.id = OLD.bill_id AND OLD.bill_due BETWEEN b.first_due AND b.next_due
      AND NOT EXISTS (SELECT 1 FROM public.expenses e WHERE e.bill_id = b.id AND e.bill_due > OLD.bill_due);
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.tg_expense_bill_unpaid() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_expense_bill_unpaid ON public.expenses;
CREATE TRIGGER trg_expense_bill_unpaid AFTER DELETE ON public.expenses
  FOR EACH ROW WHEN (OLD.bill_id IS NOT NULL) EXECUTE FUNCTION public.tg_expense_bill_unpaid();

-- The next due day is on the calendar, without the amount.
CREATE OR REPLACE FUNCTION public.tg_expense_bill_calendar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.calendar_events WHERE is_system AND linked_entity_type = 'expense_bill' AND linked_entity_id = OLD.id;
    RETURN OLD;
  END IF;
  UPDATE public.calendar_events
    SET title = 'Pay: ' || NEW.name, start_date = NEW.next_due, reminder_minutes_before = NEW.remind_days * 1440, status = 'pending'
    WHERE is_system AND linked_entity_type = 'expense_bill' AND linked_entity_id = NEW.id;
  IF NOT FOUND THEN
    INSERT INTO public.calendar_events (title, event_type, start_date, all_day, color, priority, status, is_system,
      reminder_minutes_before, linked_entity_type, linked_entity_id)
    VALUES ('Pay: ' || NEW.name, 'invoice', NEW.next_due, true, '#A02F14', 'high', 'pending', true,
      NEW.remind_days * 1440, 'expense_bill', NEW.id);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tg_expense_bill_calendar() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_expense_bill_calendar ON public.expense_bills;
CREATE TRIGGER trg_expense_bill_calendar AFTER INSERT OR UPDATE OR DELETE ON public.expense_bills
  FOR EACH ROW EXECUTE FUNCTION public.tg_expense_bill_calendar();

-- Staff can see what the shop system puts on the calendar, but not the bills.
DROP POLICY IF EXISTS "Only admins see bills" ON public.calendar_events;
CREATE POLICY "Only admins see bills" ON public.calendar_events AS RESTRICTIVE FOR SELECT TO authenticated
  USING (linked_entity_type IS DISTINCT FROM 'expense_bill' OR public.has_role(auth.uid(), 'admin'));

-- The same for the reminder: it goes to admins and opens the Expenses page.
CREATE OR REPLACE FUNCTION public.tg_notification_bill() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.calendar_events
             WHERE id::text = NEW.metadata->>'event_id' AND is_system AND linked_entity_type = 'expense_bill') THEN
    NEW.audience := 'admin';
    NEW.user_id := NULL;
    NEW.link := '/admin/expenses';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tg_notification_bill() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_notification_bill ON public.notifications;
CREATE TRIGGER trg_notification_bill BEFORE INSERT ON public.notifications
  FOR EACH ROW WHEN (NEW.type = 'calendar') EXECUTE FUNCTION public.tg_notification_bill();

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT to_regclass('public.expense_bills') IS NOT NULL AS regular_bills_ready;
