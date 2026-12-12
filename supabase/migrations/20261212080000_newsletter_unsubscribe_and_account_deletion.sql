-- Newsletter unsubscribe + customer self-service account deletion.
-- Safe to re-run.

-- 1. Unsubscribe by email. Works for guests (unsubscribe page) and signed-in
--    customers. Returns nothing, so it never reveals whether an email was on the list.
CREATE OR REPLACE FUNCTION public.unsubscribe_newsletter(p_email text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.newsletter_subscribers
  WHERE lower(email) = lower(trim(p_email));
$$;

REVOKE ALL ON FUNCTION public.unsubscribe_newsletter(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unsubscribe_newsletter(text) TO anon, authenticated, service_role;

-- 2. Is the signed-in customer's email on the newsletter list?
CREATE OR REPLACE FUNCTION public.my_newsletter_status()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.newsletter_subscribers
    WHERE lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      AND coalesce(auth.jwt() ->> 'email', '') <> ''
  );
$$;

REVOKE ALL ON FUNCTION public.my_newsletter_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_newsletter_status() TO authenticated, service_role;

-- 3. Customer deletes their own account.
--    Personal data (profile, cart, wishlist, reviews, points, sessions, newsletter)
--    is deleted. Orders and invoices are kept for tax records but unlinked from the
--    account. Staff accounts and customers with orders still in progress are refused.
CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_uid AND role <> 'customer') THEN
    RAISE EXCEPTION 'Staff accounts cannot be deleted here. Please ask an admin.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.orders
    WHERE customer_id = v_uid AND status IN ('pending', 'processing', 'shipped')
  ) THEN
    RAISE EXCEPTION 'You have an order in progress. Please wait until it is delivered or cancelled, or contact us.';
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;

  IF v_email IS NOT NULL THEN
    DELETE FROM public.newsletter_subscribers WHERE lower(email) = lower(v_email);
  END IF;

  DELETE FROM public.cart_items         WHERE user_id = v_uid;
  DELETE FROM public.wishlist_items     WHERE user_id = v_uid;
  DELETE FROM public.reviews            WHERE user_id = v_uid;
  DELETE FROM public.loyalty_points_log WHERE customer_id = v_uid;
  DELETE FROM public.push_subscriptions WHERE user_id = v_uid;
  DELETE FROM public.notification_reads WHERE user_id = v_uid;
  DELETE FROM public.notifications      WHERE user_id = v_uid;
  DELETE FROM public.active_sessions    WHERE user_id = v_uid;
  DELETE FROM public.password_history   WHERE user_id = v_uid;
  UPDATE public.auth_logs SET user_id = NULL WHERE user_id = v_uid;

  -- Keep sales records, unlinked from the deleted account.
  UPDATE public.orders   SET customer_id = NULL WHERE customer_id = v_uid;
  UPDATE public.invoices SET customer_id = NULL WHERE customer_id = v_uid;

  DELETE FROM public.user_roles WHERE user_id = v_uid;
  DELETE FROM public.profiles   WHERE user_id = v_uid;

  -- Removes the login itself (Google sign-in links and sessions cascade).
  DELETE FROM auth.users WHERE id = v_uid;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated, service_role;
