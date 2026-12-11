-- Server-side online order placement.
-- place_online_order() prices every line from the database, checks product and
-- variant stock, applies the delivery fee and gift voucher, and writes the order,
-- its items and the voucher redemption in one transaction. The client only sends
-- what the shopper chose (items, quantities, contact and delivery details).
-- The old client-priced paths (create_guest_order and direct INSERTs into
-- orders/order_items by customers) are closed.

-- 1. Delivery fee: a flat fee per shipped order, set by the admin (0 = free delivery).
ALTER TABLE public.business_settings
  ADD COLUMN IF NOT EXISTS delivery_fee bigint NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0);
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivery_fee bigint NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0);

-- Expose the fee to the storefront.
DROP FUNCTION IF EXISTS public.get_public_business_settings();
CREATE OR REPLACE FUNCTION public.get_public_business_settings()
 RETURNS TABLE(
   address text, business_name text, city text, country text,
   created_at timestamp with time zone, currency text, email text, id uuid,
   logo_url text, loyalty_points_rate numeric, loyalty_redemption_rate numeric,
   loyalty_tiers jsonb, phone text, tagline text,
   updated_at timestamp with time zone, vat_percentage numeric,
   whatsapp_number text, receipt_header text, receipt_footer text,
   receipt_logo_url text, shop_enabled boolean, vouchers_enabled boolean,
   delivery_fee bigint
 )
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
  SELECT
    address, business_name, city, country, created_at, currency, email, id,
    logo_url, loyalty_points_rate, loyalty_redemption_rate, loyalty_tiers,
    phone, tagline, updated_at, vat_percentage, whatsapp_number,
    receipt_header, receipt_footer, receipt_logo_url, shop_enabled, vouchers_enabled,
    delivery_fee
  FROM public.business_settings
  LIMIT 1;
$$;
GRANT EXECUTE ON FUNCTION public.get_public_business_settings() TO anon, authenticated;

-- 2. The order placement function.
CREATE OR REPLACE FUNCTION public.place_online_order(
  p_order jsonb,
  p_items jsonb,
  p_voucher_code text DEFAULT NULL
) RETURNS TABLE(
  id uuid, order_number integer, subtotal bigint, delivery_fee bigint,
  discount_amount bigint, total bigint, payment_method public.payment_method
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user uuid := auth.uid();
  v_settings public.business_settings%ROWTYPE;
  v_delivery public.delivery_method;
  v_method public.payment_method;
  v_line record;
  v_subtotal bigint := 0;
  v_fee bigint := 0;
  v_discount bigint := 0;
  v_total bigint;
  v_voucher_balance bigint;
  v_order public.orders%ROWTYPE;
  v_name text := NULLIF(btrim(p_order->>'guest_name'), '');
  v_phone text := NULLIF(btrim(p_order->>'guest_phone'), '');
  v_email text := NULLIF(btrim(p_order->>'guest_email'), '');
  v_address text := NULLIF(btrim(p_order->>'shipping_address'), '');
  v_city text := NULLIF(btrim(p_order->>'shipping_city'), '');
BEGIN
  SELECT * INTO v_settings FROM public.business_settings LIMIT 1;
  IF v_settings.id IS NOT NULL AND v_settings.shop_enabled = false THEN
    RAISE EXCEPTION 'The online shop is currently closed';
  END IF;

  -- Basic shape checks
  IF jsonb_typeof(p_order) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid order';
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Your cart is empty';
  END IF;
  IF jsonb_array_length(p_items) > 100 THEN
    RAISE EXCEPTION 'Too many items in one order';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) e
    WHERE jsonb_typeof(e.value) IS DISTINCT FROM 'object'
      OR NOT (e.value ? 'product_id')
      OR (e.value->>'quantity') IS NULL
      OR (e.value->>'quantity') !~ '^[0-9]{1,4}$'
      OR (e.value->>'quantity')::integer NOT BETWEEN 1 AND 1000
  ) THEN
    RAISE EXCEPTION 'Invalid item quantity';
  END IF;

  v_delivery := COALESCE(NULLIF(p_order->>'delivery_method', ''), 'ship')::public.delivery_method;
  IF v_delivery = 'ship' AND v_address IS NULL THEN
    RAISE EXCEPTION 'Please enter your shipping address';
  END IF;
  IF v_user IS NULL AND (v_name IS NULL OR v_phone IS NULL) THEN
    RAISE EXCEPTION 'Name and phone are required';
  END IF;

  -- Price and stock every line from the database. Lines for the same product and
  -- variant are combined so stock is checked against the total quantity.
  FOR v_line IN
    WITH req AS (
      SELECT (e.value->>'product_id')::uuid AS product_id,
             NULLIF(e.value->>'variant_id', '')::uuid AS variant_id,
             (e.value->>'quantity')::integer AS quantity
      FROM jsonb_array_elements(p_items) e
    )
    SELECT r.product_id, r.variant_id, sum(r.quantity)::integer AS quantity,
           p.name, p.is_active AS p_active, p.is_online, p.stock_quantity AS p_stock, p.price AS p_price,
           v.id AS v_id, v.is_active AS v_active, v.stock_quantity AS v_stock, v.price_override,
           v.variant_name,
           EXISTS (SELECT 1 FROM public.product_variants pv
                   WHERE pv.product_id = r.product_id AND pv.is_active) AS has_variants
    FROM req r
    LEFT JOIN public.products p ON p.id = r.product_id
    LEFT JOIN public.product_variants v ON v.id = r.variant_id AND v.product_id = r.product_id
    GROUP BY r.product_id, r.variant_id, p.id, v.id
    ORDER BY r.product_id, r.variant_id
  LOOP
    IF v_line.name IS NULL OR NOT v_line.p_active OR NOT v_line.is_online THEN
      RAISE EXCEPTION '% is no longer available', COALESCE(v_line.name, 'An item in your cart');
    END IF;
    IF v_line.variant_id IS NOT NULL THEN
      IF v_line.v_id IS NULL OR NOT v_line.v_active THEN
        RAISE EXCEPTION '% (%) is no longer available', v_line.name, COALESCE(v_line.variant_name, 'option');
      END IF;
      IF v_line.v_stock < v_line.quantity THEN
        RAISE EXCEPTION '% (%): only % left (you requested %)',
          v_line.name, v_line.variant_name, GREATEST(v_line.v_stock, 0), v_line.quantity;
      END IF;
      v_subtotal := v_subtotal + v_line.quantity * COALESCE(v_line.price_override, v_line.p_price);
    ELSE
      IF v_line.has_variants THEN
        RAISE EXCEPTION 'Please choose an option for %', v_line.name;
      END IF;
      IF v_line.p_stock < v_line.quantity THEN
        RAISE EXCEPTION '%: only % left (you requested %)',
          v_line.name, GREATEST(v_line.p_stock, 0), v_line.quantity;
      END IF;
      v_subtotal := v_subtotal + v_line.quantity * v_line.p_price;
    END IF;
  END LOOP;

  -- Delivery fee applies to shipped orders only.
  IF v_delivery = 'ship' THEN
    v_fee := COALESCE(v_settings.delivery_fee, 0);
  END IF;

  -- Gift voucher covers as much of the amount due as its balance allows.
  IF NULLIF(btrim(p_voucher_code), '') IS NOT NULL THEN
    IF v_settings.id IS NOT NULL AND v_settings.vouchers_enabled = false THEN
      RAISE EXCEPTION 'Gift vouchers are not accepted right now';
    END IF;
    SELECT gv.balance INTO v_voucher_balance
    FROM public.gift_vouchers gv
    WHERE gv.code = upper(btrim(p_voucher_code))
      AND gv.status = 'active' AND gv.payment_approved = true
      AND gv.expires_at > now() AND gv.balance > 0
    FOR UPDATE;
    IF v_voucher_balance IS NULL THEN
      RAISE EXCEPTION 'Invalid, expired, or already redeemed voucher code';
    END IF;
    v_discount := LEAST(v_voucher_balance, v_subtotal + v_fee);
  END IF;

  v_total := v_subtotal + v_fee - v_discount;

  IF v_total = 0 THEN
    v_method := 'voucher';
  ELSE
    v_method := NULLIF(p_order->>'payment_method', '')::public.payment_method;
    IF v_method IS NULL OR v_method NOT IN ('mtn_momo', 'cash') THEN
      RAISE EXCEPTION 'Please choose MoMo or cash on delivery';
    END IF;
  END IF;

  -- Payment is ALWAYS unpaid/unapproved here; only approve_order_payment may change it
  -- (and that is where stock is deducted for online orders).
  INSERT INTO public.orders (
    channel, status, payment_status, payment_method,
    subtotal, tax_amount, discount_amount, delivery_fee, total,
    shipping_address, shipping_city, notes,
    customer_id, guest_name, guest_email, guest_phone,
    delivery_method, marketing_opt_in, save_info,
    payment_approved, payment_approved_by, payment_approved_at
  ) VALUES (
    'online', 'pending', 'unpaid', v_method,
    v_subtotal, 0, v_discount, v_fee, v_total,
    CASE WHEN v_delivery = 'pickup' THEN 'Store Pickup' ELSE v_address END,
    CASE WHEN v_delivery = 'pickup' THEN 'Store Pickup' ELSE COALESCE(v_city, 'Kigali') END,
    NULLIF(btrim(p_order->>'notes'), ''),
    v_user,
    CASE WHEN v_user IS NULL THEN v_name END,
    CASE WHEN v_user IS NULL THEN v_email END,
    CASE WHEN v_user IS NULL THEN v_phone END,
    v_delivery,
    COALESCE((p_order->>'marketing_opt_in')::boolean, false),
    COALESCE((p_order->>'save_info')::boolean, false),
    false, NULL, NULL
  ) RETURNING * INTO v_order;

  INSERT INTO public.order_items (order_id, product_id, variant_id, quantity, unit_price, discount, total)
  SELECT v_order.id, r.product_id, r.variant_id, r.quantity,
         COALESCE(v.price_override, p.price), 0, r.quantity * COALESCE(v.price_override, p.price)
  FROM (
    SELECT (e.value->>'product_id')::uuid AS product_id,
           NULLIF(e.value->>'variant_id', '')::uuid AS variant_id,
           sum((e.value->>'quantity')::integer)::integer AS quantity
    FROM jsonb_array_elements(p_items) e
    GROUP BY 1, 2
  ) r
  JOIN public.products p ON p.id = r.product_id
  LEFT JOIN public.product_variants v ON v.id = r.variant_id
  ORDER BY r.product_id, r.variant_id;

  IF v_discount > 0 THEN
    PERFORM public.redeem_voucher(p_voucher_code, v_order.id, v_discount);
  END IF;

  RETURN QUERY SELECT v_order.id, v_order.order_number, v_subtotal, v_fee, v_discount, v_total, v_method;
END;
$$;
REVOKE ALL ON FUNCTION public.place_online_order(jsonb, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.place_online_order(jsonb, jsonb, text) TO anon, authenticated;

-- 3. Close the client-priced paths.
REVOKE EXECUTE ON FUNCTION public.create_guest_order(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS "Authenticated customers can create own orders" ON public.orders;
DROP POLICY IF EXISTS "Authenticated users can insert items into own orders" ON public.order_items;
