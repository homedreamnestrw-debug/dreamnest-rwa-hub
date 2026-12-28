-- Stock Hub step 2: what to order, and deliveries that go into stock. Safe to run more than once.

-- 1. WHO SUPPLIES WHAT -------------------------------------------------------
-- Not readable by shoppers: the team reads it through get_admin_products_with_costs().
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS supplier_id uuid REFERENCES public.suppliers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_products_supplier ON public.products(supplier_id);
ALTER TABLE public.purchase_order_items ADD COLUMN IF NOT EXISTS received_quantity integer NOT NULL DEFAULT 0;

-- set_po_number numbers every order already; this second trigger only made numbers skip.
DROP TRIGGER IF EXISTS trg_generate_po_number ON public.purchase_orders;

-- 2. MAKING AN ORDER ---------------------------------------------------------
-- Makes a new order (p_order_id empty) or changes one that nothing has arrived for.
-- p_items: [{"product_id", "variant_id", "quantity", "unit_cost"}]
CREATE OR REPLACE FUNCTION public.save_purchase_order(
  p_supplier_id uuid, p_items jsonb, p_order_id uuid DEFAULT NULL, p_vat boolean DEFAULT false,
  p_expected_delivery date DEFAULT NULL, p_notes text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order uuid := p_order_id;
  v_subtotal bigint;
  v_tax bigint;
  i record;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'stock_manager')) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.suppliers WHERE id = p_supplier_id) THEN RAISE EXCEPTION 'Choose the supplier'; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Add at least one product';
  END IF;

  FOR i IN SELECT x.*, p.name AS product, v.id AS known_option,
             EXISTS (SELECT 1 FROM public.product_variants o WHERE o.product_id = p.id AND o.is_active) AS has_options
           FROM jsonb_to_recordset(p_items) AS x(product_id uuid, variant_id uuid, quantity integer, unit_cost bigint)
           LEFT JOIN public.products p ON p.id = x.product_id
           LEFT JOIN public.product_variants v ON v.id = x.variant_id AND v.product_id = x.product_id
  LOOP
    IF i.product IS NULL THEN RAISE EXCEPTION 'A product on this order no longer exists'; END IF;
    IF i.variant_id IS NOT NULL AND i.known_option IS NULL THEN RAISE EXCEPTION 'A size or colour of % no longer exists', i.product; END IF;
    IF i.variant_id IS NULL AND i.has_options THEN RAISE EXCEPTION 'Choose the size or colour of %', i.product; END IF;
    IF i.quantity IS NULL OR i.quantity NOT BETWEEN 1 AND 100000 THEN RAISE EXCEPTION 'Check the quantity of %', i.product; END IF;
    IF i.unit_cost IS NULL OR i.unit_cost NOT BETWEEN 0 AND 1000000000 THEN RAISE EXCEPTION 'Check the cost of %', i.product; END IF;
  END LOOP;

  SELECT sum(x.quantity * x.unit_cost) INTO v_subtotal FROM jsonb_to_recordset(p_items) AS x(quantity bigint, unit_cost bigint);
  v_tax := CASE WHEN p_vat THEN round(v_subtotal * 0.18) ELSE 0 END;

  IF v_order IS NULL THEN
    INSERT INTO public.purchase_orders (supplier_id, status, subtotal, tax, total, expected_delivery, notes, created_by)
    VALUES (p_supplier_id, 'draft', v_subtotal, v_tax, v_subtotal + v_tax, p_expected_delivery, NULLIF(btrim(p_notes), ''), auth.uid())
    RETURNING id INTO v_order;
  ELSE
    PERFORM 1 FROM public.purchase_orders WHERE id = v_order AND status IN ('draft', 'sent') FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'This order is closed'; END IF;
    IF EXISTS (SELECT 1 FROM public.purchase_order_items WHERE purchase_order_id = v_order AND received_quantity > 0) THEN
      RAISE EXCEPTION 'Part of this order has arrived, so it can no longer be changed';
    END IF;
    UPDATE public.purchase_orders SET supplier_id = p_supplier_id, subtotal = v_subtotal, tax = v_tax, total = v_subtotal + v_tax,
      expected_delivery = p_expected_delivery, notes = NULLIF(btrim(p_notes), '') WHERE id = v_order;
    DELETE FROM public.purchase_order_items WHERE purchase_order_id = v_order;
  END IF;

  INSERT INTO public.purchase_order_items (purchase_order_id, product_id, variant_id, quantity, unit_cost, total)
  SELECT v_order, x.product_id, x.variant_id, x.quantity, x.unit_cost, x.quantity * x.unit_cost
  FROM jsonb_to_recordset(p_items) AS x(product_id uuid, variant_id uuid, quantity integer, unit_cost bigint);

  -- A product without a supplier takes the one it is ordered from.
  UPDATE public.products SET supplier_id = p_supplier_id
  WHERE supplier_id IS NULL AND id IN (SELECT x.product_id FROM jsonb_to_recordset(p_items) AS x(product_id uuid));
  RETURN v_order;
END $$;

-- 3. RECEIVING A DELIVERY ----------------------------------------------------
-- Adds what arrived to the stock of one branch. The order stays open for what is missing, unless p_close.
-- p_lines: [{"item_id", "quantity", "before"}]; "before" is what had arrived when the person looked, so
-- that the same delivery entered twice, or by two people, is refused the second time.
CREATE OR REPLACE FUNCTION public.receive_delivery(p_order_id uuid, p_location_id uuid, p_lines jsonb, p_close boolean DEFAULT false)
RETURNS public.po_status
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order public.purchase_orders%ROWTYPE;
  v_status public.po_status;
  i record;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'stock_manager')) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_order FROM public.purchase_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This order was not found'; END IF;
  IF v_order.status NOT IN ('draft', 'sent') THEN RAISE EXCEPTION 'This order is closed already'; END IF;
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Say what arrived'; END IF;

  FOR i IN SELECT x.quantity, x.before, t.id, t.product_id, t.variant_id, t.received_quantity, p.name AS product
           FROM jsonb_to_recordset(p_lines) AS x(item_id uuid, quantity integer, before integer)
           LEFT JOIN public.purchase_order_items t ON t.id = x.item_id AND t.purchase_order_id = p_order_id
           LEFT JOIN public.products p ON p.id = t.product_id
           ORDER BY t.product_id, t.variant_id, t.id
  LOOP
    IF i.id IS NULL THEN RAISE EXCEPTION 'This order was changed meanwhile. Open it again'; END IF;
    IF i.quantity IS NULL OR i.quantity NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Check the numbers that arrived'; END IF;
    IF i.before IS DISTINCT FROM i.received_quantity THEN
      RAISE EXCEPTION 'A delivery of this order was entered meanwhile. Open it again';
    END IF;
    CONTINUE WHEN i.quantity = 0;
    IF i.product IS NULL THEN RAISE EXCEPTION 'A product on this order no longer exists'; END IF;
    PERFORM public.change_stock(i.product_id, p_location_id, 'delivery', i.variant_id, i.quantity, NULL, 'Order ' || v_order.po_number);
    UPDATE public.purchase_order_items SET received_quantity = received_quantity + i.quantity WHERE id = i.id;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM public.purchase_order_items WHERE purchase_order_id = p_order_id AND received_quantity > 0) THEN
    RAISE EXCEPTION 'Nothing has arrived for this order. Cancel it instead';
  END IF;
  v_status := CASE WHEN p_close OR NOT EXISTS (SELECT 1 FROM public.purchase_order_items
                     WHERE purchase_order_id = p_order_id AND received_quantity < quantity)
              THEN 'received' ELSE 'sent' END;
  UPDATE public.purchase_orders SET status = v_status WHERE id = p_order_id;
  RETURN v_status;
END $$;

REVOKE ALL ON FUNCTION public.save_purchase_order(uuid, jsonb, uuid, boolean, date, text), public.receive_delivery(uuid, uuid, jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_purchase_order(uuid, jsonb, uuid, boolean, date, text), public.receive_delivery(uuid, uuid, jsonb, boolean) TO authenticated, service_role;

-- "Received" without counting used to leave the stock as it was. Now only a delivery can do that,
-- and an order that has arrived, wholly or partly, cannot be cancelled or opened again.
CREATE OR REPLACE FUNCTION public.tg_guard_purchase_order_status() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF NEW.status = 'received' THEN RAISE EXCEPTION 'Receive the delivery, so that it is added to the stock'; END IF;
  IF OLD.status = 'received' THEN RAISE EXCEPTION 'This order has arrived already'; END IF;
  IF EXISTS (SELECT 1 FROM public.purchase_order_items WHERE purchase_order_id = OLD.id AND received_quantity > 0) THEN
    RAISE EXCEPTION 'Part of this order has arrived already';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_purchase_order_status ON public.purchase_orders;
CREATE TRIGGER trg_guard_purchase_order_status BEFORE UPDATE OF status ON public.purchase_orders
  FOR EACH ROW WHEN (current_user = 'authenticated') EXECUTE FUNCTION public.tg_guard_purchase_order_status();

-- 4. LEFT FROM STEP 1 --------------------------------------------------------
-- A stock row deleted by hand leaves a line too. (Deleting a whole product or option does not come here.)
CREATE OR REPLACE FUNCTION public.tg_log_direct_stock_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row jsonb := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  v_before integer := CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE OLD.quantity END;
  v_after integer := CASE WHEN TG_OP = 'DELETE' THEN 0 ELSE NEW.quantity END;
  v_variant uuid := (v_row->>'variant_id')::uuid;
  v_product uuid := (v_row->>'product_id')::uuid;
BEGIN
  IF v_after = v_before THEN RETURN NULL; END IF;
  IF v_variant IS NOT NULL THEN SELECT product_id INTO v_product FROM public.product_variants WHERE id = v_variant; END IF;
  INSERT INTO public.stock_movements (product_id, variant_id, location_id, movement_type, quantity, previous_stock, new_stock, cause)
  VALUES (v_product, v_variant, (v_row->>'location_id')::uuid, 'adjustment', v_after - v_before, v_before, v_after, 'direct');
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_log_direct_stock_delete ON public.product_stock;
CREATE TRIGGER trg_log_direct_stock_delete AFTER DELETE ON public.product_stock
  FOR EACH ROW WHEN (current_user = 'authenticated') EXECUTE FUNCTION public.tg_log_direct_stock_change();
DROP TRIGGER IF EXISTS trg_log_direct_stock_delete ON public.variant_stock;
CREATE TRIGGER trg_log_direct_stock_delete AFTER DELETE ON public.variant_stock
  FOR EACH ROW WHEN (current_user = 'authenticated') EXECUTE FUNCTION public.tg_log_direct_stock_change();

NOTIFY pgrst, 'reload schema';

-- Shows 1 row with "true" when everything is in place.
SELECT to_regprocedure('public.receive_delivery(uuid, uuid, jsonb, boolean)') IS NOT NULL AS ready;
