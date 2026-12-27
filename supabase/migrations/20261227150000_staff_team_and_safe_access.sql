-- Team page and safe access.
-- 1. Adding, changing, pausing and removing team members goes through the functions below,
--    so an admin can never lock everyone out and every change is written to a history.
-- 2. Staff can no longer do things around the screens that only an admin should do.
-- Safe to run more than once.

-- ---------- Tables ----------
CREATE TABLE IF NOT EXISTS public.staff_invites (
  email text PRIMARY KEY CHECK (email = lower(btrim(email)) AND email LIKE '%_@_%'),
  roles public.app_role[] NOT NULL,
  location_id uuid REFERENCES public.stock_locations(id) ON DELETE SET NULL,
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Paused people have no rows in user_roles, so every existing check already refuses them.
-- Their roles wait here until access is given back.
CREATE TABLE IF NOT EXISTS public.staff_paused (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  roles public.app_role[] NOT NULL,
  paused_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  paused_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.staff_access_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person text NOT NULL,
  action text NOT NULL,
  detail text,
  changed_by text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.staff_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_paused ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_access_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_invites, public.staff_paused, public.staff_access_log FROM anon, authenticated;
GRANT SELECT ON public.staff_access_log TO authenticated;
DROP POLICY IF EXISTS "Admins read staff history" ON public.staff_access_log;
CREATE POLICY "Admins read staff history" ON public.staff_access_log FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Roles are changed only through the functions below.
DROP POLICY IF EXISTS "Admins can insert roles" ON public.user_roles;
DROP POLICY IF EXISTS "Admins can update roles" ON public.user_roles;
DROP POLICY IF EXISTS "Admins can delete roles" ON public.user_roles;

-- ---------- Helpers, not callable from the app ----------
CREATE OR REPLACE FUNCTION public.staff_role_label(p_roles public.app_role[]) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN 'admin' = ANY(p_roles) THEN 'Admin'
    WHEN 'staff' = ANY(p_roles) AND 'stock_manager' = ANY(p_roles) THEN 'Sales and stock'
    WHEN 'stock_manager' = ANY(p_roles) THEN 'Stock manager'
    ELSE 'Sales' END $$;

CREATE OR REPLACE FUNCTION public.staff_access_text(p_roles public.app_role[], p_location uuid) RETURNS text
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT public.staff_role_label(p_roles) || ', ' || CASE WHEN 'admin' = ANY(p_roles) THEN 'all branches'
    ELSE COALESCE((SELECT name FROM public.stock_locations WHERE id = p_location), 'all branches') END $$;

CREATE OR REPLACE FUNCTION public.staff_log(p_user uuid, p_email text, p_action text, p_detail text, p_by uuid) RETURNS void
LANGUAGE sql SET search_path = public AS $$
  INSERT INTO public.staff_access_log(person, action, detail, changed_by) VALUES (
    COALESCE((SELECT NULLIF(btrim(full_name), '') FROM public.profiles WHERE user_id = p_user), p_email,
             (SELECT email FROM auth.users WHERE id = p_user), 'Unknown'),
    p_action, p_detail,
    COALESCE((SELECT NULLIF(btrim(full_name), '') FROM public.profiles WHERE user_id = p_by),
             (SELECT email FROM auth.users WHERE id = p_by))) $$;

-- Checks the caller, and makes changes wait for each other so two admins cannot remove one another at once.
CREATE OR REPLACE FUNCTION public.staff_require_admin() RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('staff_access'));
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'admin') THEN
    RAISE EXCEPTION 'Only an admin can manage the team' USING ERRCODE = '42501';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.staff_check_choice(p_roles public.app_role[], p_location uuid) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF COALESCE(cardinality(p_roles), 0) = 0 OR NOT p_roles <@ ARRAY['admin','staff','stock_manager']::public.app_role[] THEN
    RAISE EXCEPTION 'Choose what this person will do';
  END IF;
  IF p_location IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.stock_locations WHERE id = p_location AND is_active) THEN
    RAISE EXCEPTION 'Choose an active branch';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.staff_apply(p_user uuid, p_roles public.app_role[], p_location uuid) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  DELETE FROM public.user_roles WHERE user_id = p_user AND role <> 'customer' AND NOT role = ANY(p_roles);
  INSERT INTO public.user_roles(user_id, role) SELECT p_user, unnest(p_roles) ON CONFLICT (user_id, role) DO NOTHING;
  INSERT INTO public.profiles(user_id, assigned_location_id)
    VALUES (p_user, CASE WHEN 'admin' = ANY(p_roles) THEN NULL ELSE p_location END)
    ON CONFLICT (user_id) DO UPDATE SET assigned_location_id = EXCLUDED.assigned_location_id;
END $$;

-- ---------- Functions for the team page ----------
CREATE OR REPLACE FUNCTION public.staff_team()
RETURNS TABLE(user_id uuid, email text, full_name text, phone text, roles public.app_role[], location_id uuid,
              last_seen timestamptz, state text, since timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an admin can see the team' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT m.uid, u.email::text, p.full_name, p.phone, m.r, p.assigned_location_id,
           GREATEST(p.last_activity_at, u.last_sign_in_at), m.st, m.at
    FROM (
      SELECT ur.user_id AS uid, array_agg(ur.role ORDER BY ur.role) AS r, 'active' AS st, min(ur.created_at) AS at
        FROM public.user_roles ur WHERE ur.role <> 'customer' GROUP BY ur.user_id
      UNION ALL
      SELECT sp.user_id, sp.roles, 'paused', sp.paused_at FROM public.staff_paused sp
    ) m
    JOIN auth.users u ON u.id = m.uid
    LEFT JOIN public.profiles p ON p.user_id = m.uid
    UNION ALL
    SELECT NULL::uuid, i.email, NULL::text, NULL::text, i.roles, i.location_id, NULL::timestamptz,
           CASE WHEN EXISTS (SELECT 1 FROM auth.users x WHERE lower(x.email) = i.email AND x.email_confirmed_at IS NOT NULL)
                THEN 'signed_up' ELSE 'invited' END, i.created_at
    FROM public.staff_invites i;
END $$;

-- Adds someone who already has an account; otherwise keeps an invitation for that email.
CREATE OR REPLACE FUNCTION public.staff_add(p_email text, p_roles public.app_role[], p_location uuid DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_email text := lower(btrim(COALESCE(p_email, ''))); v_user uuid;
BEGIN
  PERFORM public.staff_require_admin();
  PERFORM public.staff_check_choice(p_roles, p_location);
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'Enter a full email address'; END IF;
  SELECT id INTO v_user FROM auth.users WHERE lower(email) = v_email AND email_confirmed_at IS NOT NULL LIMIT 1;
  IF v_user IS NULL THEN
    INSERT INTO public.staff_invites(email, roles, location_id, invited_by) VALUES (v_email, p_roles, p_location, auth.uid())
      ON CONFLICT (email) DO UPDATE SET roles = EXCLUDED.roles, location_id = EXCLUDED.location_id,
        invited_by = EXCLUDED.invited_by, created_at = now();
    PERFORM public.staff_log(NULL, v_email, 'Invited', public.staff_access_text(p_roles, p_location), auth.uid());
    RETURN 'invited';
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_user AND role <> 'customer')
     OR EXISTS (SELECT 1 FROM public.staff_paused WHERE user_id = v_user) THEN
    RAISE EXCEPTION 'This person is already on the team';
  END IF;
  PERFORM public.staff_apply(v_user, p_roles, p_location);
  DELETE FROM public.staff_invites WHERE email = v_email;
  PERFORM public.staff_log(v_user, v_email, 'Added', public.staff_access_text(p_roles, p_location), auth.uid());
  RETURN 'added';
END $$;

CREATE OR REPLACE FUNCTION public.staff_cancel_invite(p_email text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.staff_require_admin();
  DELETE FROM public.staff_invites WHERE email = lower(btrim(p_email));
  IF NOT FOUND THEN RAISE EXCEPTION 'This invitation is already gone'; END IF;
  PERFORM public.staff_log(NULL, lower(btrim(p_email)), 'Invitation cancelled', NULL, auth.uid());
END $$;

CREATE OR REPLACE FUNCTION public.staff_update(p_user uuid, p_roles public.app_role[], p_location uuid, p_name text, p_phone text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old public.app_role[]; v_old_location uuid; v_before text; v_after text; v_paused boolean;
BEGIN
  PERFORM public.staff_require_admin();
  SELECT roles INTO v_old FROM public.staff_paused WHERE user_id = p_user;
  v_paused := FOUND;
  IF NOT v_paused THEN
    SELECT array_agg(role) INTO v_old FROM public.user_roles WHERE user_id = p_user AND role <> 'customer';
  END IF;
  IF v_old IS NULL THEN RAISE EXCEPTION 'This person is no longer on the team'; END IF;
  IF p_user = auth.uid() AND NOT 'admin' = ANY(p_roles) THEN
    RAISE EXCEPTION 'You cannot take away your own admin access. Another admin can do it.';
  END IF;
  SELECT assigned_location_id INTO v_old_location FROM public.profiles WHERE user_id = p_user;
  -- A branch that was closed later may stay as it is; a new choice must be active.
  PERFORM public.staff_check_choice(p_roles, CASE WHEN p_location IS DISTINCT FROM v_old_location THEN p_location END);
  v_before := public.staff_access_text(v_old, v_old_location);
  v_after := public.staff_access_text(p_roles, p_location);
  IF v_paused THEN
    UPDATE public.staff_paused SET roles = p_roles WHERE user_id = p_user;
    UPDATE public.profiles SET assigned_location_id = CASE WHEN 'admin' = ANY(p_roles) THEN NULL ELSE p_location END WHERE user_id = p_user;
  ELSE
    PERFORM public.staff_apply(p_user, p_roles, p_location);
  END IF;
  UPDATE public.profiles SET full_name = COALESCE(NULLIF(btrim(p_name), ''), full_name), phone = NULLIF(btrim(p_phone), '')
    WHERE user_id = p_user;
  IF v_before <> v_after THEN
    PERFORM public.staff_log(p_user, NULL, 'Access changed', v_before || ' → ' || v_after, auth.uid());
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.staff_set_paused(p_user uuid, p_paused boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_roles public.app_role[];
BEGIN
  PERFORM public.staff_require_admin();
  IF p_user = auth.uid() THEN RAISE EXCEPTION 'You cannot pause your own access'; END IF;
  IF p_paused THEN
    SELECT array_agg(role) INTO v_roles FROM public.user_roles WHERE user_id = p_user AND role <> 'customer';
    IF v_roles IS NULL THEN RAISE EXCEPTION 'This person has no access to pause'; END IF;
    INSERT INTO public.staff_paused(user_id, roles, paused_by) VALUES (p_user, v_roles, auth.uid())
      ON CONFLICT (user_id) DO UPDATE SET roles = EXCLUDED.roles, paused_by = EXCLUDED.paused_by, paused_at = now();
    DELETE FROM public.user_roles WHERE user_id = p_user AND role <> 'customer';
  ELSE
    DELETE FROM public.staff_paused WHERE user_id = p_user RETURNING roles INTO v_roles;
    IF v_roles IS NULL THEN RAISE EXCEPTION 'This person is not paused'; END IF;
    INSERT INTO public.user_roles(user_id, role) SELECT p_user, unnest(v_roles) ON CONFLICT (user_id, role) DO NOTHING;
  END IF;
  PERFORM public.staff_log(p_user, NULL, CASE WHEN p_paused THEN 'Access paused' ELSE 'Access given back' END, NULL, auth.uid());
END $$;

CREATE OR REPLACE FUNCTION public.staff_remove(p_user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_removed integer; v_paused integer;
BEGIN
  PERFORM public.staff_require_admin();
  IF p_user = auth.uid() THEN RAISE EXCEPTION 'You cannot remove yourself. Another admin can do it.'; END IF;
  DELETE FROM public.user_roles WHERE user_id = p_user AND role <> 'customer';
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  DELETE FROM public.staff_paused WHERE user_id = p_user;
  GET DIAGNOSTICS v_paused = ROW_COUNT;
  IF v_removed + v_paused = 0 THEN RAISE EXCEPTION 'This person is no longer on the team'; END IF;
  UPDATE public.profiles SET assigned_location_id = NULL WHERE user_id = p_user;
  PERFORM public.staff_log(p_user, NULL, 'Removed from the team', NULL, auth.uid());
END $$;

-- An invited person joins when they prove the email is theirs: they opened the confirmation
-- email or used Google. Otherwise the invitation waits for an admin to let them in.
CREATE OR REPLACE FUNCTION public.tg_claim_staff_invite() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i public.staff_invites%ROWTYPE;
BEGIN
  IF NEW.email IS NULL OR NEW.email_confirmed_at IS NULL
     OR (NEW.confirmation_sent_at IS NULL AND COALESCE(NEW.raw_app_meta_data->>'provider', 'email') = 'email') THEN
    RETURN NEW;
  END IF;
  DELETE FROM public.staff_invites WHERE email = lower(NEW.email) RETURNING * INTO i;
  IF i.email IS NOT NULL THEN
    PERFORM public.staff_apply(NEW.id, i.roles, i.location_id);
    PERFORM public.staff_log(NEW.id, i.email, 'Joined', public.staff_access_text(i.roles, i.location_id), i.invited_by);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Staff invitation not applied: %', SQLERRM; -- never stop someone from signing up
  RETURN NEW;
END $$;
-- Runs after on_auth_user_created (alphabetical), which makes the profile.
DROP TRIGGER IF EXISTS zz_claim_staff_invite ON auth.users;
CREATE TRIGGER zz_claim_staff_invite AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.tg_claim_staff_invite();

-- ---------- Only admins: approve eGift Cards, delete orders and invoices ----------
DROP POLICY IF EXISTS "Only admins change vouchers" ON public.gift_vouchers;
CREATE POLICY "Only admins change vouchers" ON public.gift_vouchers AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Only admins delete orders" ON public.orders;
CREATE POLICY "Only admins delete orders" ON public.orders AS RESTRICTIVE FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Only admins delete invoices" ON public.invoices;
CREATE POLICY "Only admins delete invoices" ON public.invoices AS RESTRICTIVE FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Only admins change order items" ON public.order_items;
CREATE POLICY "Only admins change order items" ON public.order_items AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Only admins delete order items" ON public.order_items;
CREATE POLICY "Only admins delete order items" ON public.order_items AS RESTRICTIVE FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Staff still change the status of an order, but not its money. The database's own functions
-- (selling, cancelling, approving) run as another user and are not affected.
CREATE OR REPLACE FUNCTION public.tg_protect_order_money() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND NOT public.has_role(auth.uid(), 'admin')
     AND (NEW.subtotal, NEW.tax_amount, NEW.discount_amount, NEW.delivery_fee, NEW.total, NEW.payment_status, NEW.payment_method,
          NEW.payment_approved, NEW.payment_approved_by, NEW.payment_approved_at, NEW.served_by, NEW.location_id, NEW.created_at)
     IS DISTINCT FROM
         (OLD.subtotal, OLD.tax_amount, OLD.discount_amount, OLD.delivery_fee, OLD.total, OLD.payment_status, OLD.payment_method,
          OLD.payment_approved, OLD.payment_approved_by, OLD.payment_approved_at, OLD.served_by, OLD.location_id, OLD.created_at) THEN
    RAISE EXCEPTION 'Only an admin can change the amounts or the payment of an order' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_protect_order_money ON public.orders;
CREATE TRIGGER trg_protect_order_money BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.tg_protect_order_money();

-- ---------- Only admins and stock managers: products and prices ----------
DO $$
DECLARE t text; c text;
BEGIN
  FOREACH t IN ARRAY ARRAY['products', 'product_variants'] LOOP
    FOREACH c IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE'] LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Only stock managers ' || lower(c), t);
      EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR %s TO authenticated %s (public.has_role(auth.uid(), ''admin'') OR public.has_role(auth.uid(), ''stock_manager''))',
        'Only stock managers ' || lower(c), t, c, CASE c WHEN 'INSERT' THEN 'WITH CHECK' ELSE 'USING' END);
    END LOOP;
  END LOOP;
END $$;

-- ---------- Someone tied to one branch counts the stock of that branch only, and moves stock from or to it ----------
CREATE OR REPLACE FUNCTION public.tg_protect_branch_stock() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_before integer;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN
    IF public.can_access_location(OLD.location_id) THEN RETURN OLD; END IF;
  ELSE
    IF public.can_access_location(NEW.location_id)
       AND (TG_OP = 'INSERT' OR public.can_access_location(OLD.location_id)) THEN RETURN NEW; END IF;
    -- Saving a product writes back every branch; an unchanged amount is fine.
    IF TG_OP = 'UPDATE' THEN v_before := OLD.quantity;
    ELSIF TG_TABLE_NAME = 'product_stock' THEN
      SELECT quantity INTO v_before FROM public.product_stock WHERE product_id = NEW.product_id AND location_id = NEW.location_id;
    ELSE
      SELECT quantity INTO v_before FROM public.variant_stock WHERE variant_id = NEW.variant_id AND location_id = NEW.location_id;
    END IF;
    IF NEW.quantity = COALESCE(v_before, 0) AND (TG_OP = 'INSERT' OR NEW.location_id = OLD.location_id) THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'You can only change the stock of your own branch' USING ERRCODE = '42501';
END $$;
DROP TRIGGER IF EXISTS trg_protect_branch_stock ON public.product_stock;
CREATE TRIGGER trg_protect_branch_stock BEFORE INSERT OR UPDATE OR DELETE ON public.product_stock
  FOR EACH ROW EXECUTE FUNCTION public.tg_protect_branch_stock();
DROP TRIGGER IF EXISTS trg_protect_branch_stock ON public.variant_stock;
CREATE TRIGGER trg_protect_branch_stock BEFORE INSERT OR UPDATE OR DELETE ON public.variant_stock
  FOR EACH ROW EXECUTE FUNCTION public.tg_protect_branch_stock();

-- As before, plus the branch check.
CREATE OR REPLACE FUNCTION public.adjust_variant_stock(p_variant_id uuid, p_location_id uuid, p_new_quantity integer, p_movement_type stock_movement_type DEFAULT 'adjustment'::stock_movement_type, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE prev_qty integer; pid uuid;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'staff') OR public.has_role(auth.uid(),'stock_manager')) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF NOT public.can_access_location(p_location_id) THEN
    RAISE EXCEPTION 'You can only change the stock of your own branch' USING ERRCODE = '42501';
  END IF;
  IF p_new_quantity < 0 THEN RAISE EXCEPTION 'Quantity cannot be negative'; END IF;
  SELECT product_id INTO pid FROM public.product_variants WHERE id = p_variant_id;
  IF pid IS NULL THEN RAISE EXCEPTION 'Variant not found'; END IF;
  INSERT INTO public.variant_stock (variant_id, location_id, quantity)
  VALUES (p_variant_id, p_location_id, 0) ON CONFLICT (variant_id, location_id) DO NOTHING;
  SELECT quantity INTO prev_qty FROM public.variant_stock
    WHERE variant_id = p_variant_id AND location_id = p_location_id FOR UPDATE;
  UPDATE public.variant_stock SET quantity = p_new_quantity, updated_at = now()
    WHERE variant_id = p_variant_id AND location_id = p_location_id;
  INSERT INTO public.stock_movements (
    product_id, variant_id, location_id, movement_type,
    quantity, previous_stock, new_stock, reason, performed_by
  ) VALUES (
    pid, p_variant_id, p_location_id, p_movement_type,
    p_new_quantity - COALESCE(prev_qty, 0), COALESCE(prev_qty, 0), p_new_quantity,
    p_reason, auth.uid()
  );
END;
$function$;

-- As before, plus the branch check.
CREATE OR REPLACE FUNCTION public.transfer_stock(p_product_id uuid, p_from_location uuid, p_to_location uuid, p_quantity integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE src_qty integer; dst_qty integer; product_name text;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'staff') OR public.has_role(auth.uid(),'stock_manager')) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF NOT (public.can_access_location(p_from_location) OR public.can_access_location(p_to_location)) THEN
    RAISE EXCEPTION 'You can only move stock from or to your own branch' USING ERRCODE = '42501';
  END IF;
  IF p_quantity <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;
  IF p_from_location = p_to_location THEN RAISE EXCEPTION 'Source and destination must differ'; END IF;
  SELECT name INTO product_name FROM public.products WHERE id = p_product_id;
  SELECT quantity INTO src_qty FROM public.product_stock
    WHERE product_id = p_product_id AND location_id = p_from_location FOR UPDATE;
  IF src_qty IS NULL OR src_qty < p_quantity THEN
    RAISE EXCEPTION 'Insufficient stock at source for %: have %, need %',
      COALESCE(product_name, p_product_id::text), COALESCE(src_qty, 0), p_quantity;
  END IF;
  INSERT INTO public.product_stock (product_id, location_id, quantity)
  VALUES (p_product_id, p_to_location, 0) ON CONFLICT (product_id, location_id) DO NOTHING;
  SELECT quantity INTO dst_qty FROM public.product_stock
    WHERE product_id = p_product_id AND location_id = p_to_location FOR UPDATE;
  UPDATE public.product_stock SET quantity = quantity - p_quantity
    WHERE product_id = p_product_id AND location_id = p_from_location;
  UPDATE public.product_stock SET quantity = quantity + p_quantity
    WHERE product_id = p_product_id AND location_id = p_to_location;
  INSERT INTO public.stock_movements (product_id, location_id, movement_type, quantity, previous_stock, new_stock, reason, performed_by)
  VALUES (p_product_id, p_from_location, 'transfer', -p_quantity, src_qty, src_qty - p_quantity, 'Transfer out', auth.uid());
  INSERT INTO public.stock_movements (product_id, location_id, movement_type, quantity, previous_stock, new_stock, reason, performed_by)
  VALUES (p_product_id, p_to_location, 'transfer', p_quantity, dst_qty, dst_qty + p_quantity, 'Transfer in', auth.uid());
END;
$function$;

-- As before, plus the branch check.
CREATE OR REPLACE FUNCTION public.transfer_variant_stock(p_variant_id uuid, p_from_location uuid, p_to_location uuid, p_quantity integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE src_qty integer; dst_qty integer; pid uuid; vname text;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'staff') OR public.has_role(auth.uid(),'stock_manager')) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF NOT (public.can_access_location(p_from_location) OR public.can_access_location(p_to_location)) THEN
    RAISE EXCEPTION 'You can only move stock from or to your own branch' USING ERRCODE = '42501';
  END IF;
  IF p_quantity <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;
  IF p_from_location = p_to_location THEN RAISE EXCEPTION 'Source and destination must differ'; END IF;
  SELECT product_id, variant_name INTO pid, vname FROM public.product_variants WHERE id = p_variant_id;
  SELECT quantity INTO src_qty FROM public.variant_stock
    WHERE variant_id = p_variant_id AND location_id = p_from_location FOR UPDATE;
  IF src_qty IS NULL OR src_qty < p_quantity THEN
    RAISE EXCEPTION 'Insufficient variant stock at source for %: have %, need %',
      COALESCE(vname, p_variant_id::text), COALESCE(src_qty, 0), p_quantity;
  END IF;
  INSERT INTO public.variant_stock (variant_id, location_id, quantity)
  VALUES (p_variant_id, p_to_location, 0) ON CONFLICT (variant_id, location_id) DO NOTHING;
  SELECT quantity INTO dst_qty FROM public.variant_stock
    WHERE variant_id = p_variant_id AND location_id = p_to_location FOR UPDATE;
  UPDATE public.variant_stock SET quantity = quantity - p_quantity
    WHERE variant_id = p_variant_id AND location_id = p_from_location;
  UPDATE public.variant_stock SET quantity = quantity + p_quantity
    WHERE variant_id = p_variant_id AND location_id = p_to_location;
  INSERT INTO public.stock_movements (product_id, variant_id, location_id, movement_type, quantity, previous_stock, new_stock, reason, performed_by)
  VALUES (pid, p_variant_id, p_from_location, 'transfer', -p_quantity, src_qty, src_qty - p_quantity, 'Variant transfer out', auth.uid());
  INSERT INTO public.stock_movements (product_id, variant_id, location_id, movement_type, quantity, previous_stock, new_stock, reason, performed_by)
  VALUES (pid, p_variant_id, p_to_location, 'transfer', p_quantity, dst_qty, dst_qty + p_quantity, 'Variant transfer in', auth.uid());
END;
$function$;

-- ---------- Customers cannot give themselves loyalty points or a branch ----------
CREATE OR REPLACE FUNCTION public.tg_protect_profile_fields() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND NOT public.has_role(auth.uid(), 'admin') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.loyalty_points := 0;
      NEW.assigned_location_id := NULL;
    ELSE
      NEW.loyalty_points := OLD.loyalty_points;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_protect_profile_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_fields BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.tg_protect_profile_fields();

-- ---------- Who may call what ----------
REVOKE ALL ON FUNCTION public.staff_role_label(public.app_role[]), public.staff_access_text(public.app_role[], uuid),
  public.staff_log(uuid, text, text, text, uuid), public.staff_require_admin(), public.staff_check_choice(public.app_role[], uuid),
  public.staff_apply(uuid, public.app_role[], uuid), public.tg_claim_staff_invite() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_team(), public.staff_add(text, public.app_role[], uuid), public.staff_cancel_invite(text),
  public.staff_update(uuid, public.app_role[], uuid, text, text), public.staff_set_paused(uuid, boolean),
  public.staff_remove(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_team(), public.staff_add(text, public.app_role[], uuid), public.staff_cancel_invite(text),
  public.staff_update(uuid, public.app_role[], uuid, text, text), public.staff_set_paused(uuid, boolean),
  public.staff_remove(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
