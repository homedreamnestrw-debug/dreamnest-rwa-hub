-- POS: split payments and payment references, held sales, closing the day.
-- Safe to re-run. Existing sales are kept; only new tables and functions are added,
-- and complete_pos_sale learns to record how each sale was paid.

-- 1. How each fully paid POS sale was paid: one row per payment method.
--    Payments on credit sales stay in credit_payments, so nothing is counted twice.
CREATE TABLE IF NOT EXISTS public.pos_sale_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  location_id uuid REFERENCES public.stock_locations(id) ON DELETE SET NULL,
  payment_method public.payment_method NOT NULL,
  amount bigint NOT NULL CHECK (amount > 0),
  reference text CHECK (char_length(reference) <= 100),
  received_by uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS pos_sale_payments_order_idx ON public.pos_sale_payments (order_id);
CREATE INDEX IF NOT EXISTS pos_sale_payments_location_created_idx ON public.pos_sale_payments (location_id, created_at);
ALTER TABLE public.pos_sale_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pos_sale_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.pos_sale_payments TO authenticated;
GRANT ALL ON public.pos_sale_payments TO service_role;

DROP POLICY IF EXISTS "Staff can read POS payments" ON public.pos_sale_payments;
CREATE POLICY "Staff can read POS payments" ON public.pos_sale_payments FOR SELECT TO authenticated
  USING ((public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) AND public.can_access_location(location_id));
DROP POLICY IF EXISTS "Staff can record POS payments" ON public.pos_sale_payments;
CREATE POLICY "Staff can record POS payments" ON public.pos_sale_payments FOR INSERT TO authenticated
  WITH CHECK ((public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
    AND public.can_access_location(location_id) AND received_by = auth.uid());

-- Earlier paid POS sales get one row each, so today's figures are complete from the start.
INSERT INTO public.pos_sale_payments (order_id, location_id, payment_method, amount, received_by, created_at)
SELECT o.id, o.location_id, o.payment_method, o.total, o.served_by, o.created_at
  FROM public.orders o
 WHERE o.channel = 'in_store' AND o.payment_status = 'paid' AND o.total > 0
   AND o.payment_method IS NOT NULL AND o.payment_method <> 'voucher'
   AND NOT EXISTS (SELECT 1 FROM public.pos_sale_payments p WHERE p.order_id = o.id)
   AND NOT EXISTS (SELECT 1 FROM public.credit_payments c WHERE c.order_id = o.id);

-- 2. Sales put on hold, shared by everyone at the branch. Holding does not reserve stock.
CREATE TABLE IF NOT EXISTS public.pos_held_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id uuid NOT NULL REFERENCES public.stock_locations(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 100),
  item_count integer NOT NULL CHECK (item_count > 0),
  total bigint NOT NULL CHECK (total >= 0),
  draft jsonb NOT NULL,
  held_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pos_held_sales_location_idx ON public.pos_held_sales (location_id, created_at);
ALTER TABLE public.pos_held_sales ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pos_held_sales FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.pos_held_sales TO authenticated;
GRANT ALL ON public.pos_held_sales TO service_role;

DROP POLICY IF EXISTS "Staff can use held sales" ON public.pos_held_sales;
CREATE POLICY "Staff can use held sales" ON public.pos_held_sales FOR ALL TO authenticated
  USING ((public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) AND public.can_access_location(location_id))
  WITH CHECK ((public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
    AND public.can_access_location(location_id) AND held_by = auth.uid());

-- 3. Day closings. Written only by close_pos_day, never edited.
CREATE TABLE IF NOT EXISTS public.pos_day_closings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id uuid NOT NULL REFERENCES public.stock_locations(id) ON DELETE RESTRICT,
  period_start timestamptz NOT NULL,
  closed_at timestamptz NOT NULL,
  opening_cash bigint NOT NULL CHECK (opening_cash >= 0),
  cash_out bigint NOT NULL CHECK (cash_out >= 0),
  expected_cash bigint NOT NULL,
  counted_cash bigint NOT NULL CHECK (counted_cash >= 0),
  difference bigint NOT NULL,
  cash_left bigint NOT NULL CHECK (cash_left >= 0),
  summary jsonb NOT NULL,
  note text CHECK (char_length(note) <= 500),
  closed_by uuid NOT NULL
);
CREATE INDEX IF NOT EXISTS pos_day_closings_location_idx ON public.pos_day_closings (location_id, closed_at DESC);
ALTER TABLE public.pos_day_closings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pos_day_closings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.pos_day_closings TO authenticated;
GRANT ALL ON public.pos_day_closings TO service_role;

DROP POLICY IF EXISTS "Staff can read day closings" ON public.pos_day_closings;
CREATE POLICY "Staff can read day closings" ON public.pos_day_closings FOR SELECT TO authenticated
  USING ((public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) AND public.can_access_location(location_id));

-- 4. Money taken at a branch since its last closing (or since midnight in Kigali before the first one).
CREATE OR REPLACE FUNCTION public.pos_day_summary(p_location uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_from timestamptz;
  v_to timestamptz := clock_timestamp();
  v_opening bigint;
  v_sales jsonb;
  v_credit jsonb;
  v_refunds jsonb;
  v_count integer;
  v_total bigint;
  v_owed bigint;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
    OR p_location IS NULL OR NOT public.can_access_location(p_location) THEN
    RAISE EXCEPTION 'You cannot see the sales of this branch' USING ERRCODE = '42501';
  END IF;
  SELECT closed_at, cash_left INTO v_from, v_opening FROM public.pos_day_closings
    WHERE location_id = p_location ORDER BY closed_at DESC LIMIT 1;
  v_from := COALESCE(v_from, date_trunc('day', now() AT TIME ZONE 'Africa/Kigali') AT TIME ZONE 'Africa/Kigali');

  SELECT COALESCE(jsonb_object_agg(m, a), '{}') INTO v_sales FROM (
    SELECT p.payment_method::text AS m, sum(p.amount) AS a
      FROM public.pos_sale_payments p JOIN public.orders o ON o.id = p.order_id
     WHERE p.location_id = p_location AND p.created_at > v_from AND p.created_at <= v_to AND o.status <> 'cancelled'
     GROUP BY 1) s;
  SELECT COALESCE(jsonb_object_agg(m, a), '{}') INTO v_credit FROM (
    SELECT c.payment_method::text AS m, sum(c.amount) AS a
      FROM public.credit_payments c JOIN public.orders o ON o.id = c.order_id
     WHERE o.location_id = p_location AND c.created_at > v_from AND c.created_at <= v_to AND o.status <> 'cancelled'
     GROUP BY 1) s;
  -- Money received before this period on sales cancelled during it.
  SELECT COALESCE(jsonb_object_agg(m, a), '{}') INTO v_refunds FROM (
    SELECT x.m, sum(x.a) AS a FROM (
      SELECT p.order_id, p.payment_method::text AS m, p.amount AS a, p.created_at FROM public.pos_sale_payments p
      UNION ALL
      SELECT c.order_id, c.payment_method::text, c.amount, c.created_at FROM public.credit_payments c
    ) x JOIN public.orders o ON o.id = x.order_id
     WHERE o.location_id = p_location AND o.status = 'cancelled'
       AND o.cancelled_at > v_from AND o.cancelled_at <= v_to AND x.created_at <= v_from
     GROUP BY x.m) s;
  SELECT count(*), COALESCE(sum(o.total), 0),
         COALESCE(sum(CASE WHEN o.payment_status IN ('unpaid', 'partial') THEN o.total
           - COALESCE((SELECT sum(c.amount) FROM public.credit_payments c WHERE c.order_id = o.id), 0) ELSE 0 END), 0)
    INTO v_count, v_total, v_owed
    FROM public.orders o
   WHERE o.location_id = p_location AND o.channel = 'in_store' AND o.status <> 'cancelled'
     AND o.created_at > v_from AND o.created_at <= v_to;

  RETURN jsonb_build_object('period_start', v_from, 'period_end', v_to, 'opening_cash', COALESCE(v_opening, 0),
    'sales_count', v_count, 'sales_total', v_total, 'still_owed', v_owed,
    'sales', v_sales, 'credit_payments', v_credit, 'refunds', v_refunds,
    'cash_in', COALESCE((v_sales->>'cash')::bigint, 0) + COALESCE((v_credit->>'cash')::bigint, 0)
      - COALESCE((v_refunds->>'cash')::bigint, 0));
END;
$$;
REVOKE ALL ON FUNCTION public.pos_day_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pos_day_summary(uuid) TO authenticated;

-- 5. Close the day. The server works out the expected cash; the browser only sends what was counted.
CREATE OR REPLACE FUNCTION public.close_pos_day(
  p_location uuid, p_opening_cash bigint, p_cash_out bigint, p_counted_cash bigint,
  p_cash_left bigint DEFAULT 0, p_note text DEFAULT NULL
) RETURNS public.pos_day_closings
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_summary jsonb;
  v_expected bigint;
  v_row public.pos_day_closings;
BEGIN
  IF p_opening_cash IS NULL OR p_opening_cash < 0 OR p_cash_out IS NULL OR p_cash_out < 0
    OR p_counted_cash IS NULL OR p_counted_cash < 0 OR p_cash_left IS NULL OR p_cash_left < 0 OR p_cash_left > p_counted_cash THEN
    RAISE EXCEPTION 'Check the cash amounts';
  END IF;
  -- Wait for sales being saved right now, so none falls between two closings.
  PERFORM pg_advisory_xact_lock(hashtextextended('pos-day:' || p_location::text, 0));
  v_summary := public.pos_day_summary(p_location);
  v_expected := p_opening_cash + (v_summary->>'cash_in')::bigint - p_cash_out;
  INSERT INTO public.pos_day_closings (location_id, period_start, closed_at, opening_cash, cash_out, expected_cash,
    counted_cash, difference, cash_left, summary, note, closed_by)
  VALUES (p_location, (v_summary->>'period_start')::timestamptz, (v_summary->>'period_end')::timestamptz,
    p_opening_cash, p_cash_out, v_expected, p_counted_cash, p_counted_cash - v_expected, p_cash_left, v_summary,
    NULLIF(btrim(p_note), ''), auth.uid())
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION public.close_pos_day(uuid, bigint, bigint, bigint, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_pos_day(uuid, bigint, bigint, bigint, bigint, text) TO authenticated;

-- 6. complete_pos_sale: same checks as before, plus an optional p_order->'payments' list
--    [{method, amount, reference}]. Without the list it behaves as before.
CREATE OR REPLACE FUNCTION public.complete_pos_sale(
  p_order jsonb, p_items jsonb, p_tax_rate numeric,
  p_initial_payment bigint DEFAULT 0,
  p_voucher_code text DEFAULT NULL,
  p_voucher_amount bigint DEFAULT 0
) RETURNS TABLE(id uuid, order_number integer, receipt_id uuid)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_user uuid := auth.uid();
  v_location uuid := NULLIF(p_order->>'location_id', '')::uuid;
  v_order public.orders%ROWTYPE;
  v_receipt uuid;
  v_item jsonb;
  v_subtotal bigint := 0;
  v_discount bigint := (p_order->>'discount_amount')::bigint;
  v_total bigint := (p_order->>'total')::bigint;
  v_tax bigint := (p_order->>'tax_amount')::bigint;
  v_qty integer;
  v_price bigint;
  v_product uuid;
  v_variant uuid;
  v_method public.payment_method := NULLIF(p_order->>'payment_method', '')::public.payment_method;
  v_payment public.payment_status := (p_order->>'payment_status')::public.payment_status;
  v_payments jsonb := p_order->'payments';
  v_paid_now bigint;
BEGIN
  IF v_user IS NULL OR NOT (public.has_role(v_user, 'admin') OR public.has_role(v_user, 'staff')) THEN
    RAISE EXCEPTION 'Only administrators and staff can complete POS sales' USING ERRCODE = '42501';
  END IF;
  IF v_location IS NULL OR NOT public.can_access_location(v_location)
    OR NOT EXISTS (SELECT 1 FROM public.stock_locations WHERE stock_locations.id = v_location AND is_active) THEN
    RAISE EXCEPTION 'Choose an active branch you are permitted to sell from' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'A sale requires at least one item';
  END IF;
  IF p_tax_rate IS NULL OR p_tax_rate < 0 OR p_tax_rate > 100 OR p_initial_payment IS NULL OR p_initial_payment < 0
    OR p_voucher_amount IS NULL OR p_voucher_amount < 0 THEN
    RAISE EXCEPTION 'Invalid tax, payment or voucher amount';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_qty := (v_item->>'quantity')::integer;
    v_price := (v_item->>'unit_price')::bigint;
    v_product := (v_item->>'product_id')::uuid;
    v_variant := NULLIF(v_item->>'variant_id', '')::uuid;
    IF v_qty IS NULL OR v_qty <= 0 OR v_price IS NULL OR v_price < 0
      OR NOT EXISTS (SELECT 1 FROM public.products WHERE products.id = v_product AND is_active) THEN
      RAISE EXCEPTION 'Invalid or inactive sale item';
    END IF;
    IF v_variant IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.product_variants WHERE product_variants.id = v_variant AND product_id = v_product AND is_active
    ) THEN RAISE EXCEPTION 'Invalid or inactive product variant'; END IF;
    IF v_variant IS NULL AND EXISTS (SELECT 1 FROM public.product_variants WHERE product_id = v_product AND is_active) THEN
      RAISE EXCEPTION 'Choose a variant for this product';
    END IF;
    v_subtotal := v_subtotal + v_qty * v_price;
  END LOOP;
  IF v_discount IS NULL OR v_discount < 0 OR v_discount > v_subtotal OR v_total IS NULL
    OR v_total <> v_subtotal - v_discount OR (p_order->>'subtotal')::bigint IS DISTINCT FROM v_subtotal
    OR v_tax IS NULL OR v_tax < 0 OR v_tax > v_subtotal OR p_initial_payment > v_total
    OR p_voucher_amount > v_discount THEN RAISE EXCEPTION 'Invalid sale totals'; END IF;
  IF v_payment IS NULL OR v_payment NOT IN ('paid', 'partial', 'unpaid')
    OR (v_payment = 'partial' AND (p_initial_payment <= 0 OR p_initial_payment >= v_total))
    OR (v_payment = 'unpaid' AND p_initial_payment <> 0)
    OR (v_payment = 'paid' AND p_initial_payment > 0 AND p_initial_payment <> v_total)
    OR (v_payment <> 'paid' AND NULLIF(p_order->>'customer_id', '') IS NULL
      AND (NULLIF(btrim(p_order->>'guest_name'), '') IS NULL OR NULLIF(btrim(p_order->>'guest_phone'), '') IS NULL))
    OR ((v_payment = 'paid' OR p_initial_payment > 0) AND v_method IS NULL) THEN
    RAISE EXCEPTION 'Invalid payment or missing credit customer details';
  END IF;
  -- What the customer hands over now, and how. A sale fully covered by a voucher has no payment lines.
  v_paid_now := CASE WHEN p_initial_payment > 0 THEN p_initial_payment WHEN v_payment = 'paid' THEN v_total ELSE 0 END;
  IF v_payments IS NULL OR jsonb_typeof(v_payments) = 'null' THEN
    v_payments := CASE WHEN v_paid_now > 0
      THEN jsonb_build_array(jsonb_build_object('method', v_method, 'amount', v_paid_now)) ELSE '[]'::jsonb END;
  END IF;
  IF jsonb_typeof(v_payments) <> 'array' THEN RAISE EXCEPTION 'Invalid payment lines'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_payments) p
      WHERE (p->>'amount') IS NULL OR (p->>'amount')::bigint <= 0
        OR COALESCE(p->>'method', '') NOT IN ('cash', 'card', 'mtn_momo', 'airtel_money')
        OR char_length(COALESCE(p->>'reference', '')) > 100)
    OR (SELECT COALESCE(sum((p->>'amount')::bigint), 0) FROM jsonb_array_elements(v_payments) p) <> v_paid_now THEN
    RAISE EXCEPTION 'The payments do not add up to the amount to pay';
  END IF;
  -- Orders keep one method: the one that paid the most.
  IF jsonb_array_length(v_payments) > 0 THEN
    SELECT (p->>'method')::public.payment_method INTO v_method
      FROM jsonb_array_elements(v_payments) WITH ORDINALITY t(p, n) ORDER BY (p->>'amount')::bigint DESC, n LIMIT 1;
  END IF;
  -- Shared with other sales; a day closing at this branch waits for it.
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('pos-day:' || v_location::text, 0));
  INSERT INTO public.orders (customer_id, guest_name, guest_phone, guest_email, channel, status,
    payment_status, payment_method, subtotal, tax_amount, discount_amount, total, notes, location_id, served_by, shipping_address)
  VALUES (NULLIF(p_order->>'customer_id', '')::uuid, NULLIF(p_order->>'guest_name', ''),
    NULLIF(p_order->>'guest_phone', ''), NULLIF(p_order->>'guest_email', ''), 'in_store',
    CASE WHEN v_payment = 'paid' THEN 'delivered'::public.order_status ELSE 'pending'::public.order_status END,
    v_payment, v_method, v_subtotal, v_tax, v_discount, v_total, NULLIF(p_order->>'notes', ''), v_location, v_user,
    NULLIF(p_order->>'shipping_address', '')) RETURNING * INTO v_order;

  -- Existing item triggers lock and deduct the selected branch stock; any error rolls back the whole RPC.
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) ORDER BY value->>'product_id', value->>'variant_id' LOOP
    INSERT INTO public.order_items(order_id, product_id, variant_id, quantity, unit_price, discount, total)
    VALUES(v_order.id, (v_item->>'product_id')::uuid, NULLIF(v_item->>'variant_id', '')::uuid,
      (v_item->>'quantity')::integer, (v_item->>'unit_price')::bigint,
      COALESCE((v_item->>'discount')::bigint, 0), (v_item->>'quantity')::integer * (v_item->>'unit_price')::bigint);
  END LOOP;
  IF p_voucher_amount > 0 THEN
    IF NULLIF(p_voucher_code, '') IS NULL THEN RAISE EXCEPTION 'Missing voucher code'; END IF;
    PERFORM public.redeem_voucher(p_voucher_code, v_order.id, p_voucher_amount);
  END IF;
  INSERT INTO public.invoices(document_number, document_type, order_id, customer_id, subtotal, tax_rate,
    tax_amount, discount, total, status, paid_at, notes, location_id, created_by, client_name, client_phone, client_email, client_address)
  VALUES('TEMP', 'receipt', v_order.id, v_order.customer_id, v_subtotal, p_tax_rate, v_tax, v_discount, v_total,
    CASE WHEN v_payment = 'paid' THEN 'paid'::public.document_status ELSE 'sent'::public.document_status END,
    CASE WHEN v_payment = 'paid' THEN now() ELSE NULL END, v_order.notes, v_location, v_user,
    NULLIF(p_order->>'client_name', ''), NULLIF(p_order->>'client_phone', ''), NULLIF(p_order->>'client_email', ''),
    v_order.shipping_address) RETURNING invoices.id INTO v_receipt;
  INSERT INTO public.invoice_items(invoice_id, description, quantity, unit_price, tax, total)
    SELECT v_receipt, COALESCE(NULLIF(value->>'description', ''), 'Product'), (value->>'quantity')::integer,
      (value->>'unit_price')::bigint,
      round(((value->>'unit_price')::bigint * (value->>'quantity')::integer) * p_tax_rate / (100 + p_tax_rate))::bigint,
      (value->>'unit_price')::bigint * (value->>'quantity')::integer FROM jsonb_array_elements(p_items);
  IF p_initial_payment > 0 THEN
    INSERT INTO public.credit_payments(order_id, amount, payment_method, received_by, note, created_at)
      SELECT v_order.id, (p->>'amount')::bigint, (p->>'method')::public.payment_method, v_user,
        'Initial payment at POS' || COALESCE(' - ref ' || NULLIF(btrim(p->>'reference'), ''), ''), clock_timestamp()
        FROM jsonb_array_elements(v_payments) p;
  ELSE
    INSERT INTO public.pos_sale_payments(order_id, location_id, payment_method, amount, reference, received_by, created_at)
      SELECT v_order.id, v_location, (p->>'method')::public.payment_method, (p->>'amount')::bigint,
        NULLIF(btrim(p->>'reference'), ''), v_user, clock_timestamp()
        FROM jsonb_array_elements(v_payments) p;
  END IF;
  -- The order trigger already upserts guest contacts; preserve POS origin and TIN without duplicate inserts.
  UPDATE public.contacts SET tin = COALESCE(NULLIF(p_order->>'customer_tin', ''), tin), source = 'pos'
    WHERE (v_order.guest_phone IS NOT NULL AND phone = v_order.guest_phone)
       OR (v_order.guest_email IS NOT NULL AND email = v_order.guest_email);
  -- Staff are notified by the deferred notify_completed_pos_sale trigger.
  RETURN QUERY SELECT v_order.id, v_order.order_number, v_receipt;
END;
$$;
REVOKE ALL ON FUNCTION public.complete_pos_sale(jsonb,jsonb,numeric,bigint,text,bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_pos_sale(jsonb,jsonb,numeric,bigint,text,bigint) TO authenticated;

NOTIFY pgrst, 'reload schema';
