-- Orders, step 1: the typed name and phone are kept, statuses follow the goods, and cash on delivery is paid at the door.
-- Needs 20261231220000_egift_cards_pos.sql. Safe to run more than once.
BEGIN;

-- 1. A signed-in customer can order for someone else, so the name and phone they type are saved on the order too.
CREATE OR REPLACE FUNCTION public.place_online_order(p_order jsonb, p_items jsonb, p_voucher_code text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, order_number integer, subtotal bigint, delivery_fee bigint, discount_amount bigint, total bigint, payment_method payment_method)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    v_fee := CASE WHEN v_subtotal >= v_settings.free_delivery_from THEN 0 ELSE COALESCE(v_settings.delivery_fee, 0) END;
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
    left(v_name, 200),
    CASE WHEN v_user IS NULL THEN v_email END,
    left(v_phone, 50),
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
$function$;

-- An account that is deleted leaves its sales behind, without the person's details.
CREATE OR REPLACE FUNCTION public.delete_my_account()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  UPDATE public.orders   SET customer_id = NULL, guest_name = NULL, guest_phone = NULL, guest_email = NULL WHERE customer_id = v_uid;
  UPDATE public.invoices SET customer_id = NULL WHERE customer_id = v_uid;

  DELETE FROM public.user_roles WHERE user_id = v_uid;
  DELETE FROM public.profiles   WHERE user_id = v_uid;

  -- Removes the login itself (Google sign-in links and sessions cascade).
  DELETE FROM auth.users WHERE id = v_uid;
END;
$function$;

-- 2. Confirming takes the goods out of the stock, once, and never for a cancelled order.
CREATE OR REPLACE FUNCTION public.approve_order_payment(order_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  o public.orders%ROWTYPE;
  item record;
  v_loc uuid;
  v_before integer;
  v_missing text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can approve payments'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = approve_order_payment.order_id FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF o.payment_approved THEN RAISE EXCEPTION 'This payment was already approved'; END IF;
  IF o.status = 'cancelled' THEN RAISE EXCEPTION 'This order was cancelled. Ask the customer to order again.'; END IF;

  -- The order's own branch first, then the others.
  SELECT l.id INTO v_loc FROM public.stock_locations l
  WHERE l.is_active AND NOT EXISTS (
    SELECT 1 FROM (SELECT i.product_id, i.variant_id, sum(i.quantity) AS quantity FROM public.order_items i
                   WHERE i.order_id = o.id AND i.product_id IS NOT NULL GROUP BY 1, 2) n
    WHERE n.quantity > COALESCE(CASE WHEN n.variant_id IS NOT NULL
      THEN (SELECT s.quantity FROM public.variant_stock s WHERE s.variant_id = n.variant_id AND s.location_id = l.id)
      ELSE (SELECT s.quantity FROM public.product_stock s WHERE s.product_id = n.product_id AND s.location_id = l.id) END, 0))
  ORDER BY (l.id IS NOT DISTINCT FROM o.location_id) DESC, l.created_at LIMIT 1;

  IF v_loc IS NULL THEN
    SELECT string_agg(p.name || COALESCE(', ' || v.variant_name, '') || ' (needs ' || n.quantity || '; ' || COALESCE((
        SELECT string_agg(l.name || ' ' || COALESCE(CASE WHEN n.variant_id IS NOT NULL
            THEN (SELECT s.quantity FROM public.variant_stock s WHERE s.variant_id = n.variant_id AND s.location_id = l.id)
            ELSE (SELECT s.quantity FROM public.product_stock s WHERE s.product_id = n.product_id AND s.location_id = l.id) END, 0), ', ' ORDER BY l.created_at)
        FROM public.stock_locations l WHERE l.is_active), 'no open branch') || ')', '. ')
      INTO v_missing
    FROM (SELECT i.product_id, i.variant_id, sum(i.quantity) AS quantity FROM public.order_items i
          WHERE i.order_id = o.id AND i.product_id IS NOT NULL GROUP BY 1, 2) n
    JOIN public.products p ON p.id = n.product_id LEFT JOIN public.product_variants v ON v.id = n.variant_id;
    RAISE EXCEPTION 'No branch has everything in this order: %. Move or add stock, then approve again.', COALESCE(v_missing, 'no open branch');
  END IF;

  UPDATE public.orders SET payment_approved = true, payment_approved_by = auth.uid(), payment_approved_at = now(),
      -- Cash on delivery is confirmed now and paid at the door. An order that already left keeps its status.
      payment_status = CASE WHEN o.payment_method = 'cash' AND o.total > 0 THEN o.payment_status ELSE 'paid' END,
      status = CASE WHEN o.status = 'pending' THEN 'processing' ELSE o.status END, location_id = v_loc
  WHERE id = o.id;

  FOR item IN SELECT i.product_id, i.variant_id, sum(i.quantity)::integer AS quantity FROM public.order_items i
              WHERE i.order_id = o.id AND i.product_id IS NOT NULL GROUP BY 1, 2 ORDER BY 1, 2 LOOP
    IF item.variant_id IS NOT NULL THEN
      SELECT quantity INTO v_before FROM public.variant_stock WHERE variant_id = item.variant_id AND location_id = v_loc FOR UPDATE;
    ELSE
      SELECT quantity INTO v_before FROM public.product_stock WHERE product_id = item.product_id AND location_id = v_loc FOR UPDATE;
    END IF;
    -- A sale in the shop may have taken the last one a moment ago.
    IF v_before < item.quantity THEN RAISE EXCEPTION 'The stock changed just now. Please approve again.'; END IF;
    IF item.variant_id IS NOT NULL THEN
      UPDATE public.variant_stock SET quantity = quantity - item.quantity WHERE variant_id = item.variant_id AND location_id = v_loc;
    ELSE
      UPDATE public.product_stock SET quantity = quantity - item.quantity WHERE product_id = item.product_id AND location_id = v_loc;
    END IF;
    INSERT INTO public.stock_movements (product_id, variant_id, location_id, movement_type, quantity, previous_stock, new_stock, reason)
    VALUES (item.product_id, item.variant_id, v_loc, 'sale', item.quantity, v_before, v_before - item.quantity, 'Sale, order #' || o.order_number);
  END LOOP;
END $function$;

-- 3. Which way an order can go, however the change is made.
CREATE OR REPLACE FUNCTION public.tg_guard_order_status() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.status = 'cancelled' THEN
    RAISE EXCEPTION 'Order #% was cancelled. Please make a new order.', OLD.order_number;
  END IF;
  IF NEW.channel <> 'online' OR NEW.status IN ('pending', 'cancelled') THEN RETURN NEW; END IF;
  IF NOT NEW.payment_approved THEN
    RAISE EXCEPTION 'Order #% is not confirmed yet, so its goods are still in the stock. An admin confirms it first.', NEW.order_number;
  END IF;
  IF NEW.status = 'delivered' AND NEW.payment_method = 'cash' AND NEW.payment_status = 'unpaid'
     AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Record the payment of order #% first', NEW.order_number;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tg_guard_order_status() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_guard_order_status ON public.orders;
CREATE TRIGGER trg_guard_order_status BEFORE UPDATE OF status ON public.orders
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.tg_guard_order_status();

-- 4. What happened with an order. Written by the database only.
CREATE TABLE IF NOT EXISTS public.order_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  kind text NOT NULL,
  note text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS idx_order_events_order ON public.order_events(order_id);
ALTER TABLE public.order_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_events TO authenticated;
GRANT ALL ON public.order_events TO service_role;
DROP POLICY IF EXISTS "Team reads order events of its branch" ON public.order_events;
CREATE POLICY "Team reads order events of its branch" ON public.order_events FOR SELECT TO authenticated
  USING ((public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'staff'))
    AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND public.can_access_location(o.location_id)));

CREATE OR REPLACE FUNCTION public.tg_order_events() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.payment_approved AND NOT OLD.payment_approved THEN
    INSERT INTO public.order_events (order_id, kind) VALUES (NEW.id, 'confirmed');
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.order_events (order_id, kind) VALUES (NEW.id, NEW.status::text);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.tg_order_events() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_order_events ON public.orders;
CREATE TRIGGER trg_order_events AFTER UPDATE OF status, payment_approved ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.tg_order_events();

-- 5. Cash on delivery is not credit while it is on its way. It becomes credit when it was handed over without the money.
-- The same rules as isSale() and cashOnTheWay() in the app.
CREATE OR REPLACE FUNCTION public.is_open_credit(o public.orders) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT o.payment_status IN ('unpaid', 'partial') AND o.status <> 'cancelled' AND o.total > 0
    AND (o.channel <> 'online' OR o.payment_approved OR o.payment_status = 'partial' OR o.status IN ('shipped', 'delivered'))
    AND NOT (o.channel = 'online' AND COALESCE(o.payment_method::text, '') = 'cash' AND o.payment_status = 'unpaid' AND o.status <> 'delivered');
$$;
REVOKE ALL ON FUNCTION public.is_open_credit(public.orders) FROM PUBLIC, anon, authenticated;

-- The customer pays when the order is handed over. The money counts in the till of the branch that sent the goods.
-- p_batch is made by the page, so pressing Save twice records the payment once.
CREATE OR REPLACE FUNCTION public.receive_delivery_payment(p_order uuid, p_method text, p_batch uuid, p_reference text DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders;
  v_open bigint;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN
    RAISE EXCEPTION 'You cannot record payments' USING ERRCODE = '42501';
  END IF;
  IF p_batch IS NULL THEN RAISE EXCEPTION 'Please reload the page'; END IF;
  IF p_method IS NULL OR p_method NOT IN ('cash', 'mtn_momo', 'airtel_money', 'card', 'bank_transfer') THEN
    RAISE EXCEPTION 'Choose how the customer paid';
  END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order;
  IF NOT FOUND OR NOT public.can_access_location(o.location_id) THEN
    RAISE EXCEPTION 'This order belongs to another branch' USING ERRCODE = '42501';
  END IF;
  -- A day closing of this branch waits for the payment, or the payment for the closing.
  IF o.location_id IS NOT NULL THEN PERFORM pg_advisory_xact_lock_shared(hashtextextended('pos-day:' || o.location_id::text, 0)); END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  SELECT amount INTO v_open FROM public.credit_payments WHERE batch_id = p_batch AND order_id = o.id;
  IF FOUND THEN RETURN v_open; END IF;
  IF o.channel <> 'online' OR NOT o.payment_approved OR o.status = 'cancelled' THEN
    RAISE EXCEPTION 'Order #% is not on its way', o.order_number;
  END IF;
  v_open := o.total - COALESCE((SELECT sum(amount) FROM public.credit_payments WHERE order_id = o.id), 0);
  IF o.payment_status NOT IN ('unpaid', 'partial') OR v_open <= 0 THEN RAISE EXCEPTION 'Order #% is already paid', o.order_number; END IF;
  INSERT INTO public.credit_payments (order_id, amount, payment_method, reference, received_by, batch_id, created_at)
    VALUES (o.id, v_open, p_method::public.payment_method, NULLIF(btrim(p_reference), ''), auth.uid(), p_batch, clock_timestamp());
  UPDATE public.orders SET status = 'delivered' WHERE id = o.id AND status <> 'delivered';
  PERFORM public.notify_staff('payment', 'Order #' || o.order_number || ' delivered and paid',
    to_char(v_open, 'FM999,999,999,999') || ' RWF received', '/admin/orders', jsonb_build_object('order_id', o.id, 'amount', v_open));
  RETURN v_open;
END $$;
REVOKE ALL ON FUNCTION public.receive_delivery_payment(uuid, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_delivery_payment(uuid, text, uuid, text) TO authenticated;

-- Cash on delivery that is still on its way leaves the calendar of credit sales.
SELECT count(public.credit_sale_calendar(o)) FROM public.orders o
  WHERE o.channel = 'online' AND o.payment_method = 'cash' AND o.payment_status = 'unpaid';

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Shows true when everything is in place.
SELECT to_regclass('public.order_events') IS NOT NULL
   AND to_regprocedure('public.receive_delivery_payment(uuid,text,uuid,text)') IS NOT NULL AS ready;
