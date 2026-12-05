CREATE OR REPLACE FUNCTION public.tg_notify_new_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- POS notifications are sent by complete_pos_sale after items and receipt exist.
  IF NEW.channel = 'in_store' THEN RETURN NEW; END IF;
  PERFORM public.notify_staff('order', 'New ' || NEW.channel::text || ' order #' || NEW.order_number,
    'Total: ' || NEW.total::text, '/admin/orders',
    jsonb_build_object('order_id', NEW.id, 'order_number', NEW.order_number));
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_notify_new_order() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.complete_pos_sale(
  p_order jsonb, p_items jsonb, p_tax_rate numeric,
  p_initial_payment bigint DEFAULT 0,
  p_voucher_code text DEFAULT NULL,
  p_voucher_amount bigint DEFAULT 0
) RETURNS TABLE(id uuid, order_number integer, receipt_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
    INSERT INTO public.credit_payments(order_id, amount, payment_method, received_by, note)
      VALUES(v_order.id, p_initial_payment, v_method, v_user, 'Initial payment at POS');
  END IF;
  -- The order trigger already upserts guest contacts; preserve POS origin and TIN without duplicate inserts.
  UPDATE public.contacts SET tin = COALESCE(NULLIF(p_order->>'customer_tin', ''), tin), source = 'pos'
    WHERE (v_order.guest_phone IS NOT NULL AND phone = v_order.guest_phone)
       OR (v_order.guest_email IS NOT NULL AND email = v_order.guest_email);
  PERFORM public.notify_staff('order', 'New in_store order #' || v_order.order_number,
    'Total: ' || v_order.total::text, '/admin/orders',
    jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number));
  RETURN QUERY SELECT v_order.id, v_order.order_number, v_receipt;
END;
$$;
REVOKE ALL ON FUNCTION public.complete_pos_sale(jsonb,jsonb,numeric,bigint,text,bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_pos_sale(jsonb,jsonb,numeric,bigint,text,bigint) TO authenticated;

DELETE FROM public.notification_reads WHERE notification_id IN (
  SELECT n.id FROM public.notifications n WHERE n.id IN ('4b22226d-3078-495a-9959-0bbdeca170e1','0e4832c9-27cc-4d91-a98b-0db299922bbb')
  AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id::text = n.metadata->>'order_id')
);
DELETE FROM public.notifications n WHERE n.id IN ('4b22226d-3078-495a-9959-0bbdeca170e1','0e4832c9-27cc-4d91-a98b-0db299922bbb')
  AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id::text = n.metadata->>'order_id');