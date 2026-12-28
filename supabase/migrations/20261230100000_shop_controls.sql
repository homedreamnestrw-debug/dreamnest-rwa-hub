-- Settings > Selling online and Shop details: free delivery from an amount, the pay code, opening hours.
BEGIN;

ALTER TABLE public.business_settings
  ADD COLUMN IF NOT EXISTS free_delivery_from bigint CHECK (free_delivery_from > 0),
  ADD COLUMN IF NOT EXISTS pay_code text NOT NULL DEFAULT '23001518' CHECK (pay_code ~ '^[0-9]{3,12}$'),
  ADD COLUMN IF NOT EXISTS pay_code_name text NOT NULL DEFAULT 'DREAMNEST LTD' CHECK (char_length(btrim(pay_code_name)) BETWEEN 2 AND 60),
  ADD COLUMN IF NOT EXISTS opening_hours jsonb CHECK (jsonb_typeof(opening_hours->'week') = 'array' AND jsonb_array_length(opening_hours->'week') = 7 AND jsonb_typeof(opening_hours->'closed') = 'array');

-- Show them to visitors.
DROP FUNCTION IF EXISTS public.get_public_business_settings();
CREATE FUNCTION public.get_public_business_settings()
RETURNS TABLE(
  address text, business_name text, city text, country text, created_at timestamptz, currency text, email text, id uuid,
  logo_url text, loyalty_points_rate numeric, loyalty_redemption_rate numeric, loyalty_tiers jsonb, phone text, tagline text,
  updated_at timestamptz, vat_percentage numeric, whatsapp_number text, receipt_header text, receipt_footer text,
  receipt_logo_url text, shop_enabled boolean, vouchers_enabled boolean, delivery_fee bigint,
  free_delivery_from bigint, pay_code text, pay_code_name text, opening_hours jsonb
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT address, business_name, city, country, created_at, currency, email, id,
    logo_url, loyalty_points_rate, loyalty_redemption_rate, loyalty_tiers, phone, tagline,
    updated_at, vat_percentage, whatsapp_number, receipt_header, receipt_footer,
    receipt_logo_url, shop_enabled, vouchers_enabled, delivery_fee,
    free_delivery_from, pay_code, pay_code_name, opening_hours
  FROM public.business_settings LIMIT 1;
$$;
GRANT EXECUTE ON FUNCTION public.get_public_business_settings() TO anon, authenticated, service_role;

-- Orders: no delivery fee from the chosen amount. Only this line of place_online_order changes.
DO $$
DECLARE
  v_code text := pg_get_functiondef('public.place_online_order(jsonb, jsonb, text)'::regprocedure);
  v_old constant text := 'v_fee := COALESCE(v_settings.delivery_fee, 0);';
  v_new constant text := 'v_fee := CASE WHEN v_subtotal >= v_settings.free_delivery_from THEN 0 ELSE COALESCE(v_settings.delivery_fee, 0) END;';
BEGIN
  IF position(v_new IN v_code) > 0 THEN RETURN; END IF;
  IF position(v_old IN v_code) = 0 THEN RAISE EXCEPTION 'place_online_order is not the expected version, nothing was changed'; END IF;
  EXECUTE replace(v_code, v_old, v_new);
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
SELECT position('free_delivery_from' IN pg_get_functiondef('public.place_online_order(jsonb, jsonb, text)'::regprocedure)) > 0 AS ready;
