-- WhatsApp order requests + automatic bestsellers
-- Safe to re-run.

-- 1. Requests a shopper sends from the website to the DreamNest WhatsApp.
CREATE TABLE IF NOT EXISTS public.whatsapp_order_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('product', 'cart', 'wishlist')),
  items jsonb NOT NULL,
  subtotal numeric NOT NULL DEFAULT 0,
  user_id uuid NULL,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'converted', 'dismissed')),
  order_id uuid NULL REFERENCES public.orders(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS whatsapp_order_requests_status_created_idx
  ON public.whatsapp_order_requests (status, created_at DESC);

ALTER TABLE public.whatsapp_order_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff can read WhatsApp requests" ON public.whatsapp_order_requests;
CREATE POLICY "Staff can read WhatsApp requests" ON public.whatsapp_order_requests
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'));

DROP POLICY IF EXISTS "Staff can update WhatsApp requests" ON public.whatsapp_order_requests;
CREATE POLICY "Staff can update WhatsApp requests" ON public.whatsapp_order_requests
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'));

-- Shoppers never touch the table directly; they go through log_whatsapp_order_request.
REVOKE ALL ON public.whatsapp_order_requests FROM anon;
GRANT SELECT, UPDATE ON public.whatsapp_order_requests TO authenticated;
GRANT ALL ON public.whatsapp_order_requests TO service_role;

-- 2. Save a request. Prices are looked up here, never trusted from the browser.
-- p_items: [{ "product_id": uuid, "variant_id": uuid|null, "quantity": int }]
CREATE OR REPLACE FUNCTION public.log_whatsapp_order_request(p_ref text, p_kind text, p_items jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item jsonb;
  v_out jsonb := '[]'::jsonb;
  v_subtotal numeric := 0;
  v_qty int;
  v_pid uuid;
  v_vid uuid;
  v_name text;
  v_variant text;
  v_price numeric;
BEGIN
  IF p_ref IS NULL OR p_ref !~ '^DN-[A-Z0-9]{6}$' THEN
    RAISE EXCEPTION 'Invalid reference';
  END IF;
  IF p_kind NOT IN ('product', 'cart', 'wishlist') THEN
    RAISE EXCEPTION 'Invalid kind';
  END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 30 THEN
    RAISE EXCEPTION 'Invalid items';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_pid := (v_item->>'product_id')::uuid;
    v_vid := NULLIF(v_item->>'variant_id', '')::uuid;
    v_qty := LEAST(GREATEST(COALESCE((v_item->>'quantity')::int, 1), 1), 99);

    SELECT p.name, p.price INTO v_name, v_price
      FROM products p
     WHERE p.id = v_pid AND p.is_active AND p.is_online;
    IF NOT FOUND THEN CONTINUE; END IF;

    v_variant := NULL;
    IF v_vid IS NOT NULL THEN
      SELECT pv.variant_name, COALESCE(pv.price_override, v_price) INTO v_variant, v_price
        FROM product_variants pv
       WHERE pv.id = v_vid AND pv.product_id = v_pid AND pv.is_active;
      IF NOT FOUND THEN v_vid := NULL; END IF;
    END IF;

    v_out := v_out || jsonb_build_object(
      'product_id', v_pid, 'variant_id', v_vid, 'name', v_name,
      'variant_name', v_variant, 'quantity', v_qty, 'unit_price', v_price
    );
    v_subtotal := v_subtotal + v_price * v_qty;
  END LOOP;

  IF jsonb_array_length(v_out) = 0 THEN RETURN; END IF;

  INSERT INTO whatsapp_order_requests (ref, kind, items, subtotal, user_id)
  VALUES (p_ref, p_kind, v_out, v_subtotal, auth.uid())
  ON CONFLICT (ref) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.log_whatsapp_order_request(text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_whatsapp_order_request(text, text, jsonb) TO anon, authenticated;

-- 3. Bestsellers: products with the most units sold in paid, non-cancelled orders.
-- Returns only product ids in rank order (no sales figures are exposed).
DROP FUNCTION IF EXISTS public.get_bestseller_ids(int, int);
CREATE FUNCTION public.get_bestseller_ids(p_days int DEFAULT 60, p_limit int DEFAULT 8)
RETURNS TABLE (product_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT oi.product_id
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    JOIN products p ON p.id = oi.product_id
   WHERE o.created_at >= now() - make_interval(days => LEAST(GREATEST(p_days, 1), 365))
     AND o.status <> 'cancelled'
     AND o.payment_status IN ('paid', 'partial')
     AND p.is_active AND p.is_online
   GROUP BY oi.product_id
   ORDER BY SUM(oi.quantity) DESC
   LIMIT LEAST(GREATEST(p_limit, 1), 24);
$$;

REVOKE ALL ON FUNCTION public.get_bestseller_ids(int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_bestseller_ids(int, int) TO anon, authenticated;
