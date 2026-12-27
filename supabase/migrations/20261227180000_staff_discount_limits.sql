-- Largest discount per person, and an admin's approval above it.
-- Run the Staff page update (20261227150000) first. Safe to run more than once.
-- Nobody has a limit until an admin chooses one on the Staff page.
DO $$ BEGIN
  IF to_regclass('public.staff_invites') IS NULL THEN
    RAISE EXCEPTION 'Run the Staff page database update first, then this one';
  END IF;
END $$;

-- ---------- Tables ----------
-- No row means no limit. user_id is empty while an invited person has no account yet.
CREATE TABLE IF NOT EXISTS public.staff_discount_limits (
  email text PRIMARY KEY,
  user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  max_percent numeric(5,2) NOT NULL CHECK (max_percent BETWEEN 0 AND 100)
);

CREATE TABLE IF NOT EXISTS public.pos_discount_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  requested_name text NOT NULL,
  location_id uuid NOT NULL REFERENCES public.stock_locations(id) ON DELETE CASCADE,
  items jsonb NOT NULL,
  normal_total bigint NOT NULL,
  net_total bigint NOT NULL CHECK (net_total >= 0),
  reason text CHECK (char_length(reason) <= 300),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'refused', 'cancelled', 'used')),
  decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_name text,
  decided_at timestamptz,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pos_discount_requests_status ON public.pos_discount_requests (status, created_at);
CREATE INDEX IF NOT EXISTS idx_pos_discount_requests_person ON public.pos_discount_requests (requested_by, status);

-- Both are written only by the functions below.
ALTER TABLE public.staff_discount_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_discount_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_discount_limits, public.pos_discount_requests FROM anon, authenticated;
GRANT SELECT ON public.staff_discount_limits, public.pos_discount_requests TO authenticated;
DROP POLICY IF EXISTS "Admins read discount limits" ON public.staff_discount_limits;
CREATE POLICY "Admins read discount limits" ON public.staff_discount_limits FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Admins and the seller read discount requests" ON public.pos_discount_requests;
CREATE POLICY "Admins and the seller read discount requests" ON public.pos_discount_requests FOR SELECT TO authenticated
  USING (requested_by = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- ---------- Limits ----------
CREATE OR REPLACE FUNCTION public.staff_set_discount_limit(p_email text, p_max numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_email text := lower(btrim(p_email)); v_user uuid; v_old numeric;
BEGIN
  PERFORM public.staff_require_admin();
  IF v_email IS NULL OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'Enter a full email address'; END IF;
  IF p_max < 0 OR p_max > 100 THEN RAISE EXCEPTION 'The largest discount must be between 0 and 100 percent'; END IF;
  SELECT id INTO v_user FROM auth.users WHERE lower(email) = v_email AND email_confirmed_at IS NOT NULL LIMIT 1;
  SELECT max_percent INTO v_old FROM public.staff_discount_limits
    WHERE user_id = v_user OR (user_id IS NULL AND email = v_email) LIMIT 1;
  DELETE FROM public.staff_discount_limits WHERE email = v_email OR user_id = v_user;
  IF p_max IS NOT NULL THEN
    INSERT INTO public.staff_discount_limits(email, user_id, max_percent) VALUES (v_email, v_user, p_max);
  END IF;
  IF v_old IS DISTINCT FROM p_max THEN
    PERFORM public.staff_log(v_user, v_email, 'Largest discount changed',
      COALESCE(trim_scale(v_old)::text || '%', 'No limit') || ' → ' || COALESCE(trim_scale(p_max)::text || '%', 'No limit'), auth.uid());
  END IF;
END $$;

-- The limit chosen with an invitation follows the person when they join.
CREATE OR REPLACE FUNCTION public.tg_link_discount_limit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.staff_discount_limits l SET user_id = NEW.user_id FROM auth.users u
    WHERE u.id = NEW.user_id AND l.email = lower(u.email) AND l.user_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.staff_discount_limits x WHERE x.user_id = NEW.user_id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_link_discount_limit ON public.user_roles;
CREATE TRIGGER trg_link_discount_limit AFTER INSERT ON public.user_roles
  FOR EACH ROW WHEN (NEW.role <> 'customer') EXECUTE FUNCTION public.tg_link_discount_limit();

-- The signed-in seller's own limit; empty means no limit.
CREATE OR REPLACE FUNCTION public.my_discount_limit() RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT max_percent FROM public.staff_discount_limits
   WHERE user_id = auth.uid() AND NOT public.has_role(auth.uid(), 'admin') $$;

-- ---------- Requests ----------
-- One entry per product and option, in a fixed order, so two lists can be compared.
CREATE OR REPLACE FUNCTION public.pos_item_list(p_items jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT jsonb_agg(jsonb_build_object('product_id', p, 'variant_id', v, 'quantity', q) ORDER BY p, v)
  FROM (SELECT i->>'product_id' AS p, NULLIF(i->>'variant_id', '') AS v, sum((i->>'quantity')::integer) AS q
          FROM jsonb_array_elements(p_items) i GROUP BY 1, 2) t $$;

-- p_net is what the customer would pay for the goods, before any eGift Card.
CREATE OR REPLACE FUNCTION public.request_pos_discount(p_location uuid, p_items jsonb, p_net bigint, p_reason text DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_items jsonb; v_normal bigint; v_id uuid; v_name text; v_missing boolean;
BEGIN
  IF NOT public.has_role(auth.uid(), 'staff') THEN
    RAISE EXCEPTION 'Only sales staff can ask for a discount' USING ERRCODE = '42501';
  END IF;
  IF p_location IS NULL OR NOT public.can_access_location(p_location) THEN
    RAISE EXCEPTION 'Choose a branch you are permitted to sell from' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 200 OR p_net IS NULL OR p_net < 0
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) i WHERE COALESCE((i->>'quantity')::integer, 0) <= 0) THEN
    RAISE EXCEPTION 'Invalid discount request';
  END IF;
  -- Names and normal prices come from the database, not from the seller's screen.
  SELECT jsonb_agg(jsonb_build_object('product_id', i->>'product_id', 'variant_id', i->>'variant_id', 'quantity', (i->>'quantity')::integer,
           'name', p.name || COALESCE(' (' || v.variant_name || ')', ''), 'price', COALESCE(v.price_override, p.price))),
         sum((i->>'quantity')::integer * COALESCE(v.price_override, p.price)), bool_or(p.id IS NULL)
    INTO v_items, v_normal, v_missing
    FROM jsonb_array_elements(public.pos_item_list(p_items)) i
    LEFT JOIN public.products p ON p.id = (i->>'product_id')::uuid
    LEFT JOIN public.product_variants v ON v.id = (i->>'variant_id')::uuid AND v.product_id = p.id;
  IF v_missing THEN RAISE EXCEPTION 'A product in this sale no longer exists'; END IF;
  SELECT COALESCE(NULLIF(btrim(p.full_name), ''), u.email) INTO v_name
    FROM auth.users u LEFT JOIN public.profiles p ON p.user_id = u.id WHERE u.id = auth.uid();
  IF (SELECT count(*) FROM public.pos_discount_requests
       WHERE requested_by = auth.uid() AND status = 'pending' AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'You already have 10 requests waiting. Ask an admin to answer those first.';
  END IF;
  INSERT INTO public.pos_discount_requests(requested_by, requested_name, location_id, items, normal_total, net_total, reason)
    VALUES (auth.uid(), v_name, p_location, v_items, v_normal, p_net, NULLIF(btrim(p_reason), '')) RETURNING id INTO v_id;
  INSERT INTO public.notifications(audience, user_id, type, title, body, link, metadata)
    SELECT DISTINCT 'user', r.user_id, 'discount', 'Discount to approve',
           v_name || ' asks to sell for RWF ' || to_char(p_net, 'FM999,999,999,999') || ' instead of RWF ' || to_char(v_normal, 'FM999,999,999,999'),
           '/admin/finance', jsonb_build_object('discount_request_id', v_id)
      FROM public.user_roles r WHERE r.role = 'admin';
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.cancel_pos_discount(p_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.pos_discount_requests SET status = 'cancelled'
   WHERE id = p_id AND requested_by = auth.uid() AND status IN ('pending', 'approved') $$;

CREATE OR REPLACE FUNCTION public.decide_pos_discount(p_id uuid, p_approve boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an admin can approve a discount' USING ERRCODE = '42501';
  END IF;
  IF p_approve IS NULL THEN RAISE EXCEPTION 'Choose approve or refuse'; END IF;
  UPDATE public.pos_discount_requests SET status = CASE WHEN p_approve THEN 'approved' ELSE 'refused' END,
      decided_by = auth.uid(), decided_at = now(),
      decided_name = (SELECT COALESCE(NULLIF(btrim(p.full_name), ''), u.email) FROM auth.users u
                        LEFT JOIN public.profiles p ON p.user_id = u.id WHERE u.id = auth.uid())
    WHERE id = p_id AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'This request was already answered or cancelled'; END IF;
END $$;

-- ---------- The rule itself ----------
-- Checked when a sale is complete (all items and the eGift Card are in), whichever way it was written.
CREATE OR REPLACE FUNCTION public.tg_check_discount_limit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_max numeric; v_order public.orders%ROWTYPE; v_items jsonb; v_normal bigint; v_net bigint; v_request uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'staff') THEN RETURN NULL; END IF;
  v_max := public.my_discount_limit();
  IF v_max IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = NEW.order_id;
  IF v_order.id IS NULL THEN RETURN NULL; END IF;
  SELECT public.pos_item_list(jsonb_agg(jsonb_build_object('product_id', i.product_id, 'variant_id', i.variant_id, 'quantity', i.quantity))),
         sum(i.quantity * COALESCE(v.price_override, p.price))
    INTO v_items, v_normal
    FROM public.order_items i JOIN public.products p ON p.id = i.product_id
    LEFT JOIN public.product_variants v ON v.id = i.variant_id
    WHERE i.order_id = v_order.id;
  -- An eGift Card is money, not a discount.
  v_net := v_order.total - COALESCE(v_order.delivery_fee, 0) + LEAST(v_order.discount_amount,
    (SELECT COALESCE(sum(amount_used), 0) FROM public.voucher_redemptions WHERE order_id = v_order.id));
  IF v_normal - v_net <= ceil(v_normal * v_max / 100) THEN RETURN NULL; END IF;

  -- Each approval is good for one sale: the same items at the same branch, for at least the approved amount.
  SELECT id INTO v_request FROM public.pos_discount_requests
    WHERE requested_by = auth.uid() AND location_id = v_order.location_id AND v_net >= net_total
      AND public.pos_item_list(items) = v_items
      AND ((status = 'approved' AND decided_at > now() - interval '1 day') OR (status = 'used' AND order_id = v_order.id))
    ORDER BY status DESC, decided_at LIMIT 1 FOR UPDATE;
  IF v_request IS NULL THEN
    RAISE EXCEPTION 'This sale is % percent below the normal price. You can give up to % percent. Ask an admin to approve it.',
      round((v_normal - v_net) * 100.0 / v_normal), trim_scale(v_max) USING ERRCODE = '42501';
  END IF;
  UPDATE public.pos_discount_requests SET status = 'used', order_id = v_order.id WHERE id = v_request;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_check_discount_limit ON public.order_items;
CREATE CONSTRAINT TRIGGER trg_check_discount_limit AFTER INSERT ON public.order_items
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.tg_check_discount_limit();

-- Card payments are recorded only by the function that also lowers the card's balance.
DO $$
DECLARE c text;
BEGIN
  FOREACH c IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.voucher_redemptions', 'Only admins ' || lower(c) || ' redemptions');
    EXECUTE format('CREATE POLICY %I ON public.voucher_redemptions AS RESTRICTIVE FOR %s TO authenticated %s (public.has_role(auth.uid(), ''admin''))',
      'Only admins ' || lower(c) || ' redemptions', c, CASE c WHEN 'INSERT' THEN 'WITH CHECK' ELSE 'USING' END);
  END LOOP;
END $$;

-- ---------- Who may call what ----------
REVOKE ALL ON FUNCTION public.tg_link_discount_limit(), public.tg_check_discount_limit(), public.pos_item_list(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_set_discount_limit(text, numeric), public.my_discount_limit(),
  public.request_pos_discount(uuid, jsonb, bigint, text), public.cancel_pos_discount(uuid), public.decide_pos_discount(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_set_discount_limit(text, numeric), public.my_discount_limit(),
  public.request_pos_discount(uuid, jsonb, bigint, text), public.cancel_pos_discount(uuid), public.decide_pos_discount(uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
