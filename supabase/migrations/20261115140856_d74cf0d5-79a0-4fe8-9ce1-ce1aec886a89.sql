ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS order_source text,
  ADD COLUMN IF NOT EXISTS referrer_id uuid,
  ADD COLUMN IF NOT EXISTS referral_points_awarded integer NOT NULL DEFAULT 0;
ALTER TABLE public.business_settings
  ADD COLUMN IF NOT EXISTS referral_points_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS referral_points_percent numeric NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION public.set_order_source(p_order_id uuid, p_source text, p_referrer uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE o RECORD; enabled boolean; pct numeric; pts integer := 0;
BEGIN
  IF NOT (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'staff')) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_source NOT IN ('walk_in','instagram','tiktok','whatsapp','referral','website','other') THEN RAISE EXCEPTION 'Invalid source'; END IF;
  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF o.id IS NULL OR NOT can_access_location(o.location_id) THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF p_source = 'referral' AND p_referrer IS NULL THEN RAISE EXCEPTION 'Pick a referrer'; END IF;
  IF p_source = 'referral' AND p_referrer = o.customer_id THEN RAISE EXCEPTION 'Customer cannot refer themselves'; END IF;
  -- reverse previous award
  IF o.referrer_id IS NOT NULL AND o.referral_points_awarded > 0 THEN
    UPDATE profiles SET loyalty_points = GREATEST(0, loyalty_points - o.referral_points_awarded) WHERE user_id = o.referrer_id;
    INSERT INTO loyalty_points_log(customer_id, points, type, description, order_id)
    VALUES (o.referrer_id, -o.referral_points_awarded, 'referral_reversal', 'Referral changed on order #' || o.order_number, o.id);
  END IF;
  IF p_source = 'referral' THEN
    SELECT referral_points_enabled, referral_points_percent INTO enabled, pct FROM business_settings LIMIT 1;
    IF COALESCE(enabled,false) AND o.status <> 'cancelled' THEN
      pts := floor(o.total * COALESCE(pct,0) / 100.0)::int;
      IF pts > 0 THEN
        UPDATE profiles SET loyalty_points = loyalty_points + pts WHERE user_id = p_referrer;
        INSERT INTO loyalty_points_log(customer_id, points, type, description, order_id)
        VALUES (p_referrer, pts, 'referral', 'Referral reward for order #' || o.order_number, o.id);
      END IF;
    END IF;
  END IF;
  UPDATE orders SET order_source = p_source,
    referrer_id = CASE WHEN p_source='referral' THEN p_referrer END,
    referral_points_awarded = pts WHERE id = p_order_id;
  RETURN pts;
END $$;
REVOKE EXECUTE ON FUNCTION public.set_order_source(uuid,text,uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.set_order_source(uuid,text,uuid) TO authenticated;