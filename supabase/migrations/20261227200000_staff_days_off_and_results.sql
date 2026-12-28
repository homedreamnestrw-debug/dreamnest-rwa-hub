-- Days off for the team, and each person's results for the Staff page. Safe to run more than once.

-- ---------- Days off ----------
-- The reason is only for the person and the admins. The team sees approved days on the calendar, without the reason.
CREATE TABLE IF NOT EXISTS public.staff_days_off (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  person text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  note text CHECK (char_length(note) <= 300),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'refused', 'cancelled')),
  decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date BETWEEN start_date AND start_date + 120)
);
CREATE INDEX IF NOT EXISTS idx_staff_days_off_person ON public.staff_days_off (user_id, start_date);
ALTER TABLE public.staff_days_off ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_days_off FROM anon, authenticated;
GRANT SELECT ON public.staff_days_off TO authenticated;
DROP POLICY IF EXISTS "Admins and the person read days off" ON public.staff_days_off;
CREATE POLICY "Admins and the person read days off" ON public.staff_days_off FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- Approved days stand on the calendar, and leave it when they are cancelled or the person's account is deleted.
CREATE OR REPLACE FUNCTION public.tg_days_off_calendar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    DELETE FROM public.calendar_events WHERE is_system AND linked_entity_type = 'staff_days_off' AND linked_entity_id = OLD.id;
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.status = 'approved' THEN
    INSERT INTO public.calendar_events(title, event_type, start_date, end_date, is_system, linked_entity_type, linked_entity_id, reminder_minutes_before)
      VALUES (NEW.person || ' is off', 'staff', NEW.start_date, NULLIF(NEW.end_date, NEW.start_date), true, 'staff_days_off', NEW.id, NULL);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_days_off_calendar ON public.staff_days_off;
CREATE TRIGGER trg_days_off_calendar AFTER INSERT OR UPDATE OF status OR DELETE ON public.staff_days_off
  FOR EACH ROW EXECUTE FUNCTION public.tg_days_off_calendar();

CREATE OR REPLACE FUNCTION public.days_off_text(p_from date, p_to date) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT to_char(p_from, 'FMDD Mon') || CASE WHEN p_to > p_from THEN ' to ' || to_char(p_to, 'FMDD Mon') ELSE '' END $$;

-- For yourself: a request. An admin can also enter days for someone else; what an admin enters is approved at once.
CREATE OR REPLACE FUNCTION public.ask_days_off(p_from date, p_to date, p_note text DEFAULT NULL, p_user uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me uuid := auth.uid(); v_user uuid := COALESCE(p_user, auth.uid()); v_admin boolean := public.has_role(auth.uid(), 'admin'); v_person text; v_id uuid;
BEGIN
  IF v_me IS NULL OR NOT (v_admin OR public.has_role(v_me, 'staff') OR public.has_role(v_me, 'stock_manager')) OR (v_user <> v_me AND NOT v_admin) THEN
    RAISE EXCEPTION 'Only the team can ask for days off' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_user AND role <> 'customer') THEN
    RAISE EXCEPTION 'This person is not on the team';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN RAISE EXCEPTION 'The last day cannot be before the first day'; END IF;
  IF p_to > p_from + 120 THEN RAISE EXCEPTION 'Ask for at most 120 days at once'; END IF;
  IF p_from < (now() AT TIME ZONE 'Africa/Kigali')::date - 60 OR p_from > (now() AT TIME ZONE 'Africa/Kigali')::date + 730 THEN
    RAISE EXCEPTION 'Check the dates';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('days-off:' || v_user::text, 0));
  IF EXISTS (SELECT 1 FROM public.staff_days_off WHERE user_id = v_user AND status IN ('pending', 'approved')
             AND start_date <= p_to AND end_date >= p_from) THEN
    RAISE EXCEPTION 'Some of these days are already asked for or approved';
  END IF;
  SELECT COALESCE(NULLIF(btrim(p.full_name), ''), u.email) INTO v_person
    FROM auth.users u LEFT JOIN public.profiles p ON p.user_id = u.id WHERE u.id = v_user;
  INSERT INTO public.staff_days_off(user_id, person, start_date, end_date, note, status, decided_by, decided_at)
    VALUES (v_user, v_person, p_from, p_to, NULLIF(btrim(p_note), ''), CASE WHEN v_admin THEN 'approved' ELSE 'pending' END,
            CASE WHEN v_admin THEN v_me END, CASE WHEN v_admin THEN now() END) RETURNING id INTO v_id;
  IF NOT v_admin THEN
    INSERT INTO public.notifications(audience, user_id, type, title, body, link, metadata)
      SELECT DISTINCT 'user', r.user_id, 'days_off', 'Days off to approve', v_person || ' asks for ' || public.days_off_text(p_from, p_to),
             '/admin/staff', jsonb_build_object('days_off_id', v_id) FROM public.user_roles r WHERE r.role = 'admin';
  ELSIF v_user <> v_me THEN
    INSERT INTO public.notifications(audience, user_id, type, title, body, link, metadata)
      VALUES ('user', v_user, 'days_off', 'Days off entered for you', public.days_off_text(p_from, p_to), '/admin/home', jsonb_build_object('days_off_id', v_id));
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.decide_days_off(p_id uuid, p_approve boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.staff_days_off%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an admin can approve days off' USING ERRCODE = '42501';
  END IF;
  IF p_approve IS NULL THEN RAISE EXCEPTION 'Choose approve or refuse'; END IF;
  UPDATE public.staff_days_off SET status = CASE WHEN p_approve THEN 'approved' ELSE 'refused' END, decided_by = auth.uid(), decided_at = now()
    WHERE id = p_id AND status = 'pending' RETURNING * INTO d;
  IF d.id IS NULL THEN RAISE EXCEPTION 'This request was already answered or cancelled'; END IF;
  INSERT INTO public.notifications(audience, user_id, type, title, body, link, metadata)
    VALUES ('user', d.user_id, 'days_off', CASE WHEN p_approve THEN 'Your days off are approved' ELSE 'Your days off are not approved' END,
            public.days_off_text(d.start_date, d.end_date), '/admin/home', jsonb_build_object('days_off_id', d.id));
END $$;

-- The person can cancel until the first day; an admin can always cancel.
CREATE OR REPLACE FUNCTION public.cancel_days_off(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.staff_days_off%ROWTYPE; v_admin boolean := public.has_role(auth.uid(), 'admin');
BEGIN
  SELECT * INTO d FROM public.staff_days_off WHERE id = p_id AND (v_admin OR user_id = auth.uid()) FOR UPDATE;
  IF d.id IS NULL OR d.status NOT IN ('pending', 'approved') THEN RAISE EXCEPTION 'These days off are already cancelled or refused'; END IF;
  IF NOT v_admin AND d.status = 'approved' AND d.start_date <= (now() AT TIME ZONE 'Africa/Kigali')::date THEN
    RAISE EXCEPTION 'These days off have started. Ask an admin to change them.';
  END IF;
  UPDATE public.staff_days_off SET status = 'cancelled' WHERE id = d.id;
  IF d.user_id <> auth.uid() THEN
    INSERT INTO public.notifications(audience, user_id, type, title, body, link, metadata)
      VALUES ('user', d.user_id, 'days_off', 'Your days off were cancelled', public.days_off_text(d.start_date, d.end_date), '/admin/home', jsonb_build_object('days_off_id', d.id));
  ELSIF d.status = 'approved' AND NOT v_admin THEN
    INSERT INTO public.notifications(audience, user_id, type, title, body, link, metadata)
      SELECT DISTINCT 'user', r.user_id, 'days_off', 'Days off cancelled', d.person || ' will work ' || public.days_off_text(d.start_date, d.end_date),
             '/admin/staff', jsonb_build_object('days_off_id', d.id) FROM public.user_roles r WHERE r.role = 'admin';
  END IF;
END $$;

-- ---------- Results per person ----------
-- POS sales by the person who sold, for one month in Kigali. A sale is worth its total plus what an eGift Card paid,
-- as in Analytics. Discounts are lower item prices and the discount field together, without eGift Cards.
CREATE OR REPLACE FUNCTION public.staff_results(p_month date)
RETURNS TABLE(user_id uuid, sale_count bigint, sales_total bigint, discounts bigint, closings bigint, cash_difference bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_from timestamptz := date_trunc('month', p_month::timestamp) AT TIME ZONE 'Africa/Kigali';
  v_to timestamptz := (date_trunc('month', p_month::timestamp) + interval '1 month') AT TIME ZONE 'Africa/Kigali';
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an admin can see results' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH sold AS (
    SELECT o.served_by AS person, o.total + c.card AS value, GREATEST(o.discount_amount - c.card + i.lowered, 0) AS discount
      FROM public.orders o
      CROSS JOIN LATERAL (SELECT COALESCE(sum(r.amount_used), 0)::bigint AS card FROM public.voucher_redemptions r WHERE r.order_id = o.id) c
      CROSS JOIN LATERAL (SELECT COALESCE(sum(x.discount), 0)::bigint AS lowered FROM public.order_items x WHERE x.order_id = o.id) i
     WHERE o.served_by IS NOT NULL AND o.channel <> 'online' AND o.status <> 'cancelled' AND o.payment_status <> 'refunded'
       AND o.created_at >= v_from AND o.created_at < v_to
  ), sales AS (
    SELECT person, count(*) AS n, sum(value)::bigint AS total, sum(discount)::bigint AS given FROM sold GROUP BY person
  ), closed AS (
    SELECT d.closed_by AS person, count(*) AS n, sum(d.difference)::bigint AS diff
      FROM public.pos_day_closings d WHERE d.closed_at >= v_from AND d.closed_at < v_to GROUP BY d.closed_by
  )
  SELECT COALESCE(s.person, k.person), COALESCE(s.n, 0), COALESCE(s.total, 0), COALESCE(s.given, 0), COALESCE(k.n, 0), COALESCE(k.diff, 0)
    FROM sales s FULL JOIN closed k ON k.person = s.person;
END $$;

-- ---------- Who may call what ----------
REVOKE ALL ON FUNCTION public.tg_days_off_calendar(), public.days_off_text(date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ask_days_off(date, date, text, uuid), public.decide_days_off(uuid, boolean),
  public.cancel_days_off(uuid), public.staff_results(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ask_days_off(date, date, text, uuid), public.decide_days_off(uuid, boolean),
  public.cancel_days_off(uuid), public.staff_results(date) TO authenticated;

NOTIFY pgrst, 'reload schema';
