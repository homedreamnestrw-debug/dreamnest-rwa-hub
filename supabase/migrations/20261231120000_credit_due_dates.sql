-- Credit, step 2: the day a customer agreed to pay by, reminders that were sent, and a calendar entry for that day.
-- Needs 20261231090000_credit_payments_safe.sql and 20261229080000_regular_bills.sql. Safe to run more than once.
BEGIN;

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS credit_due date;
COMMENT ON COLUMN public.orders.credit_due IS 'Agreed day to pay a credit sale. Empty means 30 days after the sale.';

-- The same rules as creditDue() and isSale() in the app.
CREATE OR REPLACE FUNCTION public.credit_due_on(o public.orders) RETURNS date
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE(o.credit_due, (o.created_at AT TIME ZONE 'Africa/Kigali')::date + 30);
$$;
CREATE OR REPLACE FUNCTION public.is_open_credit(o public.orders) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT o.payment_status IN ('unpaid', 'partial') AND o.status <> 'cancelled' AND o.total > 0
    AND (o.channel <> 'online' OR o.payment_approved OR o.payment_status = 'partial' OR o.status IN ('shipped', 'delivered'));
$$;
REVOKE ALL ON FUNCTION public.credit_due_on(public.orders), public.is_open_credit(public.orders) FROM PUBLIC, anon, authenticated;

-- What was done to get the money: a reminder was sent, or a new day was agreed. One line per sale, one batch per action.
CREATE TABLE IF NOT EXISTS public.credit_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('reminder', 'date')),
  new_due date,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'date') = (new_due IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_credit_followups_order ON public.credit_followups(order_id);
ALTER TABLE public.credit_followups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.credit_followups FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.credit_followups TO authenticated;
GRANT ALL ON public.credit_followups TO service_role;
DROP POLICY IF EXISTS "Admins read credit follow-ups" ON public.credit_followups;
CREATE POLICY "Admins read credit follow-ups" ON public.credit_followups FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- The day changes only through the two functions below.
CREATE OR REPLACE FUNCTION public.tg_protect_credit_due() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND NEW.credit_due IS DISTINCT FROM OLD.credit_due THEN
    RAISE EXCEPTION 'Change the pay-by date on the Credit page' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tg_protect_credit_due() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_protect_credit_due ON public.orders;
CREATE TRIGGER trg_protect_credit_due BEFORE UPDATE OF credit_due ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.tg_protect_credit_due();

CREATE OR REPLACE FUNCTION public.check_credit_due(p_due date) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Africa/Kigali')::date;
BEGIN
  IF p_due IS NULL OR p_due < today OR p_due > today + 366 THEN RAISE EXCEPTION 'Choose a day from today up to a year ahead'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.check_credit_due(date) FROM PUBLIC, anon, authenticated;

-- The day agreed at the counter, set once by the person who made the sale.
CREATE OR REPLACE FUNCTION public.set_first_credit_due(p_order uuid, p_due date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  PERFORM public.check_credit_due(p_due);
  UPDATE public.orders o SET credit_due = p_due
    WHERE o.id = p_order AND o.served_by = auth.uid() AND o.credit_due IS NULL AND o.created_at > now() - interval '1 hour'
      AND public.is_open_credit(o);
  IF NOT FOUND THEN RAISE EXCEPTION 'The pay-by date of this sale can only be changed on the Credit page'; END IF;
END $$;

-- An admin sent a reminder or agreed on a new day for these sales.
CREATE OR REPLACE FUNCTION public.follow_up_credit(p_orders uuid[], p_kind text, p_due date DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_count integer;
  v_batch uuid := gen_random_uuid();
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an admin can do this' USING ERRCODE = '42501';
  END IF;
  IF p_kind = 'date' THEN PERFORM public.check_credit_due(p_due); END IF;
  INSERT INTO public.credit_followups (batch_id, order_id, kind, new_due, created_by)
    SELECT v_batch, o.id, p_kind, CASE WHEN p_kind = 'date' THEN p_due END, auth.uid()
      FROM public.orders o WHERE o.id = ANY (p_orders) AND public.is_open_credit(o);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count = 0 THEN RAISE EXCEPTION 'These sales are already paid. Reload the page.'; END IF;
  IF p_kind = 'date' THEN
    UPDATE public.orders o SET credit_due = p_due WHERE o.id = ANY (p_orders) AND public.is_open_credit(o);
  END IF;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION public.set_first_credit_due(uuid, date), public.follow_up_credit(uuid[], text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_first_credit_due(uuid, date), public.follow_up_credit(uuid[], text, date) TO authenticated;

-- The pay-by day is on the calendar, without the amount, until the sale is paid.
CREATE OR REPLACE FUNCTION public.credit_sale_calendar(o public.orders) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_due date := public.credit_due_on(o);
  v_title text;
BEGIN
  IF NOT public.is_open_credit(o) THEN
    DELETE FROM public.calendar_events WHERE is_system AND linked_entity_type = 'credit_sale' AND linked_entity_id = o.id;
    RETURN;
  END IF;
  v_title := left('Credit due: ' || COALESCE((SELECT NULLIF(btrim(full_name), '') FROM public.profiles WHERE user_id = o.customer_id LIMIT 1),
    NULLIF(btrim(o.guest_name), ''), 'customer') || ', sale #' || o.order_number, 200);
  UPDATE public.calendar_events SET title = v_title, start_date = v_due, status = 'pending'
    WHERE is_system AND linked_entity_type = 'credit_sale' AND linked_entity_id = o.id;
  -- Days that were already over when this started are on the Credit page only.
  IF NOT FOUND AND v_due >= (now() AT TIME ZONE 'Africa/Kigali')::date THEN
    INSERT INTO public.calendar_events (title, event_type, start_date, all_day, color, priority, status, is_system,
      reminder_minutes_before, linked_entity_type, linked_entity_id)
    VALUES (v_title, 'invoice', v_due, true, '#A02F14', 'high', 'pending', true, 0, 'credit_sale', o.id);
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.tg_credit_sale_calendar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.calendar_events WHERE is_system AND linked_entity_type = 'credit_sale' AND linked_entity_id = OLD.id;
  ELSE
    PERFORM public.credit_sale_calendar(NEW);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.credit_sale_calendar(public.orders), public.tg_credit_sale_calendar() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_credit_sale_calendar_new ON public.orders;
CREATE TRIGGER trg_credit_sale_calendar_new AFTER INSERT ON public.orders
  FOR EACH ROW WHEN (NEW.payment_status IN ('unpaid', 'partial')) EXECUTE FUNCTION public.tg_credit_sale_calendar();
DROP TRIGGER IF EXISTS trg_credit_sale_calendar ON public.orders;
CREATE TRIGGER trg_credit_sale_calendar AFTER UPDATE OF payment_status, payment_approved, status, credit_due OR DELETE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.tg_credit_sale_calendar();

-- Bills and credit are for admins: on the calendar and in the reminder.
DROP POLICY IF EXISTS "Only admins see bills" ON public.calendar_events;
CREATE POLICY "Only admins see bills" ON public.calendar_events AS RESTRICTIVE FOR SELECT TO authenticated
  USING (COALESCE(linked_entity_type, '') NOT IN ('expense_bill', 'credit_sale') OR public.has_role(auth.uid(), 'admin'));
CREATE OR REPLACE FUNCTION public.tg_notification_bill() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_type text;
BEGIN
  SELECT linked_entity_type INTO v_type FROM public.calendar_events
    WHERE id::text = NEW.metadata->>'event_id' AND is_system AND linked_entity_type IN ('expense_bill', 'credit_sale');
  IF FOUND THEN
    NEW.audience := 'admin';
    NEW.user_id := NULL;
    NEW.link := CASE v_type WHEN 'credit_sale' THEN '/admin/credit' ELSE '/admin/expenses' END;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tg_notification_bill() FROM PUBLIC, anon, authenticated;

-- Sales that are open now.
SELECT count(public.credit_sale_calendar(o)) FROM public.orders o WHERE public.is_open_credit(o);

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Shows true when everything is in place.
SELECT to_regclass('public.credit_followups') IS NOT NULL
   AND to_regprocedure('public.follow_up_credit(uuid[],text,date)') IS NOT NULL AS ready;
