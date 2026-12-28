-- Credit, step 3: how much a customer may owe, and an admin's approval above it or when the customer is late.
-- Needs 20261231120000_credit_due_dates.sql. Safe to run more than once.
BEGIN;

-- One customer = the same phone number, however it was typed, else the account. The same rule as customerKey() in the app.
CREATE OR REPLACE FUNCTION public.credit_customer_key(p_customer uuid, p_phone text) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  v_phone text;
  d text;
BEGIN
  FOREACH v_phone IN ARRAY ARRAY[p_phone, (SELECT phone FROM public.profiles WHERE user_id = p_customer LIMIT 1)] LOOP
    d := regexp_replace(regexp_replace(COALESCE(v_phone, ''), '\D', '', 'g'), '^00', '');
    IF d ~ '^07\d{8}$' THEN RETURN '25' || d; END IF;
    IF d ~ '^7\d{8}$' THEN RETURN '250' || d; END IF;
    IF length(d) >= 10 AND d !~ '^0' THEN RETURN d; END IF;
  END LOOP;
  RETURN COALESCE(p_customer::text, NULLIF(p_phone, ''));
END $$;

-- The key '*' is the limit for every customer without an own one. No row means no limit.
CREATE TABLE IF NOT EXISTS public.credit_limits (
  customer_key text PRIMARY KEY CHECK (char_length(customer_key) BETWEEN 1 AND 200),
  customer_name text,
  max_owed bigint NOT NULL CHECK (max_owed >= 0),
  set_by uuid DEFAULT auth.uid(),
  set_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pos_credit_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  requested_name text NOT NULL,
  location_id uuid NOT NULL REFERENCES public.stock_locations(id) ON DELETE CASCADE,
  customer_key text NOT NULL,
  customer_name text NOT NULL,
  -- What stays open on this sale, and how the customer stood when the seller asked.
  amount bigint NOT NULL CHECK (amount > 0),
  owed_before bigint NOT NULL,
  days_late integer NOT NULL,
  max_owed bigint,
  due date NOT NULL,
  reason text CHECK (char_length(reason) <= 300),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'refused', 'cancelled', 'used')),
  decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_name text,
  decided_at timestamptz,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pos_credit_requests_status ON public.pos_credit_requests (status, created_at);
CREATE INDEX IF NOT EXISTS idx_pos_credit_requests_person ON public.pos_credit_requests (requested_by, status);

-- Both are written only by the functions below.
ALTER TABLE public.credit_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_credit_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.credit_limits, public.pos_credit_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.credit_limits, public.pos_credit_requests TO authenticated;
GRANT ALL ON public.credit_limits, public.pos_credit_requests TO service_role;
DROP POLICY IF EXISTS "Admins read credit limits" ON public.credit_limits;
CREATE POLICY "Admins read credit limits" ON public.credit_limits FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Admins and the seller read credit requests" ON public.pos_credit_requests;
CREATE POLICY "Admins and the seller read credit requests" ON public.pos_credit_requests FOR SELECT TO authenticated
  USING (requested_by = auth.uid() OR public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.set_credit_limit(p_key text, p_name text, p_max bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an admin can change a credit limit' USING ERRCODE = '42501';
  END IF;
  IF p_max IS NULL THEN DELETE FROM public.credit_limits WHERE customer_key = p_key; RETURN; END IF;
  IF p_max < 0 THEN RAISE EXCEPTION 'The limit cannot be below 0'; END IF;
  INSERT INTO public.credit_limits (customer_key, customer_name, max_owed) VALUES (p_key, NULLIF(btrim(p_name), ''), p_max)
    ON CONFLICT (customer_key) DO UPDATE SET customer_name = EXCLUDED.customer_name, max_owed = EXCLUDED.max_owed, set_by = auth.uid(), set_at = now();
END $$;

-- How a customer stands: what is open at all branches together, and how late the oldest part is. p_skip leaves one sale out.
CREATE OR REPLACE FUNCTION public.credit_standing(p_key text, p_skip uuid DEFAULT NULL, p_location uuid DEFAULT NULL)
RETURNS TABLE (owed bigint, owed_here bigint, days_late integer, max_owed bigint)
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH open AS (
    SELECT o.location_id, public.credit_due_on(o) AS due,
           o.total - COALESCE((SELECT sum(amount) FROM public.credit_payments WHERE order_id = o.id), 0) AS rest
      FROM public.orders o
     WHERE o.payment_status IN ('unpaid', 'partial') AND public.is_open_credit(o) AND o.id IS DISTINCT FROM p_skip
       AND public.credit_customer_key(o.customer_id, o.guest_phone) = p_key
  )
  SELECT COALESCE(sum(rest), 0)::bigint, COALESCE(sum(rest) FILTER (WHERE location_id = p_location), 0)::bigint,
         GREATEST(0, COALESCE((now() AT TIME ZONE 'Africa/Kigali')::date - min(due), 0)),
         COALESCE((SELECT l.max_owed FROM public.credit_limits l WHERE l.customer_key = p_key),
                  (SELECT l.max_owed FROM public.credit_limits l WHERE l.customer_key = '*'))
    FROM open WHERE rest > 0;
$$;

-- What the seller sees before selling on credit. "asks" is false for admins: they decide themselves.
CREATE OR REPLACE FUNCTION public.check_customer_credit(p_customer uuid, p_phone text, p_location uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_key text;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  v_key := public.credit_customer_key(p_customer, p_phone);
  RETURN (SELECT to_jsonb(s) || jsonb_build_object('key', v_key, 'asks', NOT public.has_role(auth.uid(), 'admin'))
            FROM public.credit_standing(v_key, NULL, p_location) s);
END $$;

-- ---------- Requests ----------
CREATE OR REPLACE FUNCTION public.request_pos_credit(
  p_location uuid, p_customer uuid, p_phone text, p_name text, p_amount bigint, p_due date, p_reason text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
  v_name text;
  v_key text := public.credit_customer_key(p_customer, p_phone);
  v_customer text := COALESCE((SELECT NULLIF(btrim(full_name), '') FROM public.profiles WHERE user_id = p_customer LIMIT 1), NULLIF(btrim(p_name), ''), p_phone);
BEGIN
  IF NOT public.has_role(auth.uid(), 'staff') THEN
    RAISE EXCEPTION 'Only sales staff can ask for this' USING ERRCODE = '42501';
  END IF;
  IF p_location IS NULL OR NOT public.can_access_location(p_location) THEN
    RAISE EXCEPTION 'Choose a branch you are permitted to sell from' USING ERRCODE = '42501';
  END IF;
  IF v_key IS NULL OR v_customer IS NULL THEN RAISE EXCEPTION 'Add the customer''s name and phone first'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Nothing stays open on this sale'; END IF;
  PERFORM public.check_credit_due(p_due);
  IF (SELECT count(*) FROM public.pos_credit_requests
       WHERE requested_by = auth.uid() AND status = 'pending' AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'You already have 10 requests waiting. Ask an admin to answer those first.';
  END IF;
  SELECT COALESCE(NULLIF(btrim(p.full_name), ''), u.email) INTO v_name
    FROM auth.users u LEFT JOIN public.profiles p ON p.user_id = u.id WHERE u.id = auth.uid();
  INSERT INTO public.pos_credit_requests (requested_by, requested_name, location_id, customer_key, customer_name, amount, owed_before, days_late, max_owed, due, reason)
    SELECT auth.uid(), v_name, p_location, v_key, left(v_customer, 200), p_amount, s.owed, s.days_late, s.max_owed, p_due, NULLIF(btrim(p_reason), '')
      FROM public.credit_standing(v_key) s RETURNING id INTO v_id;
  INSERT INTO public.notifications (audience, user_id, type, title, body, link, metadata)
    SELECT DISTINCT 'user', r.user_id, 'payment', 'Credit sale to approve',
           v_name || ' asks to sell to ' || left(v_customer, 200) || ' with RWF ' || to_char(p_amount, 'FM999,999,999,999') || ' to pay later',
           '/admin/finance', jsonb_build_object('credit_request_id', v_id)
      FROM public.user_roles r WHERE r.role = 'admin';
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.cancel_pos_credit(p_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.pos_credit_requests SET status = 'cancelled'
   WHERE id = p_id AND requested_by = auth.uid() AND status IN ('pending', 'approved') $$;

CREATE OR REPLACE FUNCTION public.decide_pos_credit(p_id uuid, p_approve boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an admin can approve this' USING ERRCODE = '42501';
  END IF;
  IF p_approve IS NULL THEN RAISE EXCEPTION 'Choose approve or refuse'; END IF;
  UPDATE public.pos_credit_requests SET status = CASE WHEN p_approve THEN 'approved' ELSE 'refused' END,
      decided_by = auth.uid(), decided_at = now(),
      decided_name = (SELECT COALESCE(NULLIF(btrim(p.full_name), ''), u.email) FROM auth.users u
                        LEFT JOIN public.profiles p ON p.user_id = u.id WHERE u.id = auth.uid())
    WHERE id = p_id AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'This request was already answered or cancelled'; END IF;
END $$;

-- ---------- The rule itself ----------
-- Checked when the sale is complete (what was paid now is in), whichever way it was written.
CREATE OR REPLACE FUNCTION public.tg_check_credit_limit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders;
  s record;
  v_key text;
  v_open bigint;
  v_request public.pos_credit_requests;
BEGIN
  IF NOT public.has_role(auth.uid(), 'staff') OR public.has_role(auth.uid(), 'admin') THEN RETURN NULL; END IF;
  SELECT * INTO o FROM public.orders WHERE id = NEW.id;
  IF NOT FOUND OR NOT public.is_open_credit(o) THEN RETURN NULL; END IF;
  v_open := o.total - COALESCE((SELECT sum(amount) FROM public.credit_payments WHERE order_id = o.id), 0);
  v_key := public.credit_customer_key(o.customer_id, o.guest_phone);
  IF v_open <= 0 OR v_key IS NULL THEN RETURN NULL; END IF;
  -- Two sales to the same customer at the same moment are checked one after the other.
  PERFORM pg_advisory_xact_lock(hashtextextended('credit-customer:' || v_key, 0));
  SELECT * INTO s FROM public.credit_standing(v_key, o.id);
  IF s.days_late = 0 AND (s.max_owed IS NULL OR s.owed + v_open <= s.max_owed) THEN RETURN NULL; END IF;

  -- Each approval is good for one sale to this customer at this branch, up to the approved amount.
  SELECT * INTO v_request FROM public.pos_credit_requests
    WHERE requested_by = auth.uid() AND location_id = o.location_id AND customer_key = v_key AND amount >= v_open
      AND status = 'approved' AND decided_at > now() - interval '1 day'
    ORDER BY decided_at LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    IF s.days_late > 0 THEN
      RAISE EXCEPTION 'This customer is % days late with an earlier sale. Take a payment first, or ask an admin.', s.days_late USING ERRCODE = '42501';
    END IF;
    RAISE EXCEPTION 'This customer would owe % RWF. The limit is %. Take a payment first, or ask an admin.',
      to_char(s.owed + v_open, 'FM999,999,999,999'), to_char(s.max_owed, 'FM999,999,999,999') USING ERRCODE = '42501';
  END IF;
  UPDATE public.pos_credit_requests SET status = 'used', order_id = o.id WHERE id = v_request.id;
  -- The day the admin agreed to counts.
  UPDATE public.orders SET credit_due = GREATEST(v_request.due, (now() AT TIME ZONE 'Africa/Kigali')::date) WHERE id = o.id;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_check_credit_limit ON public.orders;
CREATE CONSTRAINT TRIGGER trg_check_credit_limit AFTER INSERT ON public.orders
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.payment_status IN ('unpaid', 'partial'))
  EXECUTE FUNCTION public.tg_check_credit_limit();

-- Only admins can open the Credit page, so only they get messages that lead there.
CREATE OR REPLACE FUNCTION public.tg_notification_credit() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.audience := 'admin';
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_notification_credit ON public.notifications;
CREATE TRIGGER trg_notification_credit BEFORE INSERT ON public.notifications
  FOR EACH ROW WHEN (NEW.audience = 'staff' AND NEW.link = '/admin/credit') EXECUTE FUNCTION public.tg_notification_credit();

-- ---------- Who may call what ----------
REVOKE ALL ON FUNCTION public.credit_customer_key(uuid, text), public.credit_standing(text, uuid, uuid), public.tg_check_credit_limit(),
  public.tg_notification_credit() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_credit_limit(text, text, bigint), public.check_customer_credit(uuid, text, uuid),
  public.request_pos_credit(uuid, uuid, text, text, bigint, date, text), public.cancel_pos_credit(uuid), public.decide_pos_credit(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_credit_limit(text, text, bigint), public.check_customer_credit(uuid, text, uuid),
  public.request_pos_credit(uuid, uuid, text, text, bigint, date, text), public.cancel_pos_credit(uuid), public.decide_pos_credit(uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Shows true when everything is in place.
SELECT to_regclass('public.credit_limits') IS NOT NULL
   AND to_regprocedure('public.check_customer_credit(uuid,text,uuid)') IS NOT NULL AS ready;
