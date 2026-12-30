-- Shipments, step 1: follow an order from the supplier to the shop, with its papers, payments and expenses.
-- Needs 20261228150000_order_and_receive.sql and 20261229120000_drawer_expenses.sql. Safe to run more than once.
BEGIN;

-- 1. SHIPMENTS ---------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.shipment_number_seq;
CREATE TABLE IF NOT EXISTS public.shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_number text NOT NULL UNIQUE DEFAULT 'SHP-' || lpad(nextval('public.shipment_number_seq')::text, 4, '0'),
  cargo_company text CHECK (char_length(cargo_company) <= 120),
  tracking_number text CHECK (char_length(tracking_number) <= 120),
  expected_arrival date,
  cbm numeric(10,3) CHECK (cbm > 0),
  usd_rate numeric(12,4) CHECK (usd_rate > 0),
  cny_rate numeric(12,4) CHECK (cny_rate > 0),
  notes text CHECK (char_length(notes) <= 2000),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON COLUMN public.shipments.usd_rate IS 'RWF for 1 USD. Payments and orders in USD follow it, unless a payment has its own rate.';
DROP TRIGGER IF EXISTS trg_shipments_updated ON public.shipments;
CREATE TRIGGER trg_shipments_updated BEFORE UPDATE ON public.shipments FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- One row for each status that was reached, with its day. The same list as STEPS in src/lib/shipments.ts.
CREATE TABLE IF NOT EXISTS public.shipment_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL REFERENCES public.shipments(id) ON DELETE CASCADE,
  step text NOT NULL CHECK (step IN ('ordered', 'paid', 'at_cargo', 'loaded', 'departed', 'arrived', 'cleared', 'in_stock')),
  happened_on date NOT NULL,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shipment_id, step)
);

CREATE TABLE IF NOT EXISTS public.shipment_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL REFERENCES public.shipments(id) ON DELETE CASCADE,
  path text NOT NULL UNIQUE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  mime text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shipment_files_shipment_idx ON public.shipment_files (shipment_id);

ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipment_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipment_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shipments, public.shipment_steps, public.shipment_files FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.shipments, public.shipment_steps TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.shipment_files TO authenticated;
GRANT ALL ON public.shipments, public.shipment_steps, public.shipment_files TO service_role;
REVOKE ALL ON SEQUENCE public.shipment_number_seq FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "Stock team reads shipments" ON public.shipments;
CREATE POLICY "Stock team reads shipments" ON public.shipments FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'stock_manager'));
DROP POLICY IF EXISTS "Stock team reads shipment steps" ON public.shipment_steps;
CREATE POLICY "Stock team reads shipment steps" ON public.shipment_steps FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'stock_manager'));
DROP POLICY IF EXISTS "Stock team manages shipment files" ON public.shipment_files;
CREATE POLICY "Stock team manages shipment files" ON public.shipment_files FOR ALL TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'stock_manager'))
  WITH CHECK ((public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'stock_manager'))
    AND created_by = (SELECT auth.uid()) AND split_part(path, '/', 1) = shipment_id::text);

-- The files have their own private place: sales staff can open "documents", and these papers show what goods cost.
INSERT INTO storage.buckets (id, name, public) VALUES ('shipments', 'shipments', false) ON CONFLICT (id) DO UPDATE SET public = false;
DROP POLICY IF EXISTS "Stock team reads shipment papers" ON storage.objects;
CREATE POLICY "Stock team reads shipment papers" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'shipments' AND (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'stock_manager')));
DROP POLICY IF EXISTS "Stock team adds shipment papers" ON storage.objects;
CREATE POLICY "Stock team adds shipment papers" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'shipments' AND (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'stock_manager')));
DROP POLICY IF EXISTS "Stock team removes shipment papers" ON storage.objects;
CREATE POLICY "Stock team removes shipment papers" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'shipments' AND (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'stock_manager')));

-- 2. ORDERS IN DOLLARS OR RMB --------------------------------------------------
-- unit_cost and the totals stay in RWF, so every page that reads them keeps working.
ALTER TABLE public.purchase_orders
  ADD COLUMN IF NOT EXISTS shipment_id uuid REFERENCES public.shipments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'RWF',
  ADD COLUMN IF NOT EXISTS exchange_rate numeric(12,4);
ALTER TABLE public.purchase_orders DROP CONSTRAINT IF EXISTS purchase_orders_currency_check;
ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_currency_check
  CHECK (currency = 'RWF' OR (currency IN ('USD', 'CNY') AND exchange_rate IS NOT NULL AND exchange_rate > 0));
CREATE INDEX IF NOT EXISTS purchase_orders_shipment_idx ON public.purchase_orders (shipment_id);
ALTER TABLE public.purchase_order_items ADD COLUMN IF NOT EXISTS unit_price numeric(14,2);
COMMENT ON COLUMN public.purchase_order_items.unit_price IS 'Price of one piece in the currency of the order. Empty for orders in RWF.';
ALTER TABLE public.purchase_order_items ADD COLUMN IF NOT EXISTS supplier_name text;
COMMENT ON COLUMN public.purchase_order_items.supplier_name IS 'What the supplier calls the product on the invoice, often in Chinese. The shop keeps its own name.';

-- Works out the RWF amounts of an order again from its own currency.
CREATE OR REPLACE FUNCTION public.recalculate_purchase_order(p_order_id uuid, p_rate numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_subtotal bigint; v_vat boolean;
BEGIN
  SELECT tax > 0 INTO v_vat FROM public.purchase_orders WHERE id = p_order_id FOR UPDATE;
  UPDATE public.purchase_order_items SET unit_cost = round(unit_price * p_rate), total = quantity * round(unit_price * p_rate)
    WHERE purchase_order_id = p_order_id AND unit_price IS NOT NULL;
  SELECT COALESCE(sum(total), 0) INTO v_subtotal FROM public.purchase_order_items WHERE purchase_order_id = p_order_id;
  UPDATE public.purchase_orders SET exchange_rate = p_rate, subtotal = v_subtotal,
    tax = CASE WHEN v_vat THEN round(v_subtotal * 0.18) ELSE 0 END,
    total = v_subtotal + CASE WHEN v_vat THEN round(v_subtotal * 0.18) ELSE 0 END
    WHERE id = p_order_id;
END $$;
REVOKE ALL ON FUNCTION public.recalculate_purchase_order(uuid, numeric) FROM PUBLIC, anon, authenticated;

-- As before, plus the currency. p_items may then hold "unit_price" instead of "unit_cost", and always "supplier_name".
DROP FUNCTION IF EXISTS public.save_purchase_order(uuid, jsonb, uuid, boolean, date, text);
CREATE OR REPLACE FUNCTION public.save_purchase_order(
  p_supplier_id uuid, p_items jsonb, p_order_id uuid DEFAULT NULL, p_vat boolean DEFAULT false,
  p_expected_delivery date DEFAULT NULL, p_notes text DEFAULT NULL, p_currency text DEFAULT 'RWF', p_rate numeric DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order uuid := p_order_id;
  v_rate numeric := p_rate;
  v_shipment public.shipments;
  v_items jsonb;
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
  IF p_currency IS NULL OR p_currency NOT IN ('RWF', 'USD', 'CNY') THEN RAISE EXCEPTION 'Choose RWF, USD or RMB'; END IF;

  IF p_currency = 'RWF' THEN
    v_rate := NULL;
    v_items := p_items;
  ELSE
    -- An order in a shipment follows the rate of that shipment.
    SELECT s.* INTO v_shipment FROM public.shipments s JOIN public.purchase_orders o ON o.shipment_id = s.id WHERE o.id = p_order_id;
    v_rate := COALESCE(CASE p_currency WHEN 'USD' THEN v_shipment.usd_rate ELSE v_shipment.cny_rate END, p_rate);
    IF v_rate IS NULL OR v_rate <= 0 OR v_rate > 100000 THEN RAISE EXCEPTION 'Write the exchange rate'; END IF;
    SELECT jsonb_agg(x || jsonb_build_object('unit_cost', round((x->>'unit_price')::numeric * v_rate))) INTO v_items FROM jsonb_array_elements(p_items) x;
  END IF;

  FOR i IN SELECT x.*, p.name AS product, v.id AS known_option,
             EXISTS (SELECT 1 FROM public.product_variants o WHERE o.product_id = p.id AND o.is_active) AS has_options
           FROM jsonb_to_recordset(v_items) AS x(product_id uuid, variant_id uuid, quantity integer, unit_cost bigint, unit_price numeric)
           LEFT JOIN public.products p ON p.id = x.product_id
           LEFT JOIN public.product_variants v ON v.id = x.variant_id AND v.product_id = x.product_id
  LOOP
    IF i.product IS NULL THEN RAISE EXCEPTION 'A product on this order no longer exists'; END IF;
    IF i.variant_id IS NOT NULL AND i.known_option IS NULL THEN RAISE EXCEPTION 'A size or colour of % no longer exists', i.product; END IF;
    IF i.variant_id IS NULL AND i.has_options THEN RAISE EXCEPTION 'Choose the size or colour of %', i.product; END IF;
    IF i.quantity IS NULL OR i.quantity NOT BETWEEN 1 AND 100000 THEN RAISE EXCEPTION 'Check the quantity of %', i.product; END IF;
    IF i.unit_cost IS NULL OR i.unit_cost NOT BETWEEN 0 AND 1000000000 THEN RAISE EXCEPTION 'Check the cost of %', i.product; END IF;
  END LOOP;

  SELECT sum(x.quantity * x.unit_cost) INTO v_subtotal FROM jsonb_to_recordset(v_items) AS x(quantity bigint, unit_cost bigint);
  v_tax := CASE WHEN p_vat THEN round(v_subtotal * 0.18) ELSE 0 END;

  IF v_order IS NULL THEN
    INSERT INTO public.purchase_orders (supplier_id, status, subtotal, tax, total, expected_delivery, notes, created_by, currency, exchange_rate)
    VALUES (p_supplier_id, 'draft', v_subtotal, v_tax, v_subtotal + v_tax, p_expected_delivery, NULLIF(btrim(p_notes), ''), auth.uid(), p_currency, v_rate)
    RETURNING id INTO v_order;
  ELSE
    PERFORM 1 FROM public.purchase_orders WHERE id = v_order AND status IN ('draft', 'sent') FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'This order is closed'; END IF;
    IF EXISTS (SELECT 1 FROM public.purchase_order_items WHERE purchase_order_id = v_order AND received_quantity > 0) THEN
      RAISE EXCEPTION 'Part of this order has arrived, so it can no longer be changed';
    END IF;
    UPDATE public.purchase_orders SET supplier_id = p_supplier_id, subtotal = v_subtotal, tax = v_tax, total = v_subtotal + v_tax,
      expected_delivery = p_expected_delivery, notes = NULLIF(btrim(p_notes), ''), currency = p_currency, exchange_rate = v_rate WHERE id = v_order;
    DELETE FROM public.purchase_order_items WHERE purchase_order_id = v_order;
  END IF;

  INSERT INTO public.purchase_order_items (purchase_order_id, product_id, variant_id, quantity, unit_cost, total, unit_price, supplier_name)
  SELECT v_order, x.product_id, x.variant_id, x.quantity, x.unit_cost, x.quantity * x.unit_cost, CASE WHEN p_currency <> 'RWF' THEN x.unit_price END,
    NULLIF(left(btrim(x.supplier_name), 300), '')
  FROM jsonb_to_recordset(v_items) AS x(product_id uuid, variant_id uuid, quantity integer, unit_cost bigint, unit_price numeric, supplier_name text);

  -- A product without a supplier takes the one it is ordered from.
  UPDATE public.products SET supplier_id = p_supplier_id
  WHERE supplier_id IS NULL AND id IN (SELECT x.product_id FROM jsonb_to_recordset(p_items) AS x(product_id uuid));
  RETURN v_order;
END $$;
REVOKE ALL ON FUNCTION public.save_purchase_order(uuid, jsonb, uuid, boolean, date, text, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_purchase_order(uuid, jsonb, uuid, boolean, date, text, text, numeric) TO authenticated, service_role;

-- 3. PAYMENTS AND EXPENSES OF A SHIPMENT -----------------------------------------
-- They are ordinary expenses with a shipment, always "Stock payment": goods lower the profit when they are sold.
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS shipment_id uuid REFERENCES public.shipments(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS shipment_part text,
  ADD COLUMN IF NOT EXISTS currency text,
  ADD COLUMN IF NOT EXISTS foreign_amount numeric(14,2),
  ADD COLUMN IF NOT EXISTS own_rate boolean;
COMMENT ON COLUMN public.expenses.own_rate IS 'True: the RWF amount was typed for this payment. False: it follows the rate of the shipment.';
ALTER TABLE public.expenses DROP CONSTRAINT IF EXISTS expenses_shipment_check;
ALTER TABLE public.expenses ADD CONSTRAINT expenses_shipment_check CHECK (shipment_id IS NULL OR (
  COALESCE(shipment_part IN ('supplier', 'source', 'landed'), false) AND COALESCE(currency IN ('RWF', 'USD', 'CNY'), false)
  AND (currency = 'RWF' OR COALESCE(foreign_amount > 0, false))));
CREATE INDEX IF NOT EXISTS expenses_shipment_idx ON public.expenses (shipment_id) WHERE shipment_id IS NOT NULL;

-- Runs after trg_expense_drawer (by name).
CREATE OR REPLACE FUNCTION public.tg_expense_shipment() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_rate numeric;
BEGIN
  IF NEW.shipment_id IS NULL THEN
    NEW.shipment_part := NULL; NEW.currency := NULL; NEW.foreign_amount := NULL; NEW.own_rate := NULL;
    RETURN NEW;
  END IF;
  NEW.category := 'Stock payment';
  NEW.from_drawer := false;
  IF NEW.currency = 'RWF' THEN
    NEW.foreign_amount := NULL; NEW.own_rate := NULL;
  ELSE
    NEW.own_rate := COALESCE(NEW.own_rate, false);
    IF NOT NEW.own_rate THEN
      SELECT CASE NEW.currency WHEN 'USD' THEN usd_rate WHEN 'CNY' THEN cny_rate END INTO v_rate FROM public.shipments WHERE id = NEW.shipment_id;
      IF v_rate IS NULL THEN RAISE EXCEPTION 'Set the exchange rate of the shipment first'; END IF;
      NEW.amount := round(NEW.foreign_amount * v_rate);
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_expense_shipment ON public.expenses;
CREATE TRIGGER trg_expense_shipment BEFORE INSERT OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.tg_expense_shipment();

-- 4. WHAT THE PAGE CALLS ---------------------------------------------------------
-- Makes or changes a shipment. p_orders are all supplier orders it carries.
CREATE OR REPLACE FUNCTION public.save_shipment(p_shipment jsonb, p_orders uuid[], p_id uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin boolean := public.has_role(auth.uid(), 'admin');
  v_id uuid := p_id;
  v_old public.shipments;
  v_new public.shipments;
  o record;
BEGIN
  IF NOT (v_admin OR public.has_role(auth.uid(), 'stock_manager')) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF v_id IS NULL THEN
    INSERT INTO public.shipments (created_by) VALUES (auth.uid()) RETURNING * INTO v_old;
    v_id := v_old.id;
  ELSE
    SELECT * INTO v_old FROM public.shipments WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'This shipment no longer exists'; END IF;
  END IF;
  UPDATE public.shipments SET
    cargo_company = NULLIF(btrim(p_shipment->>'cargo_company'), ''), tracking_number = NULLIF(btrim(p_shipment->>'tracking_number'), ''),
    expected_arrival = (p_shipment->>'expected_arrival')::date, cbm = (p_shipment->>'cbm')::numeric,
    usd_rate = (p_shipment->>'usd_rate')::numeric, cny_rate = (p_shipment->>'cny_rate')::numeric,
    notes = NULLIF(btrim(p_shipment->>'notes'), '')
    WHERE id = v_id RETURNING * INTO v_new;

  -- Money that follows the rate of the shipment moves with it.
  IF EXISTS (SELECT 1 FROM public.expenses WHERE shipment_id = v_id AND own_rate = false
      AND ((currency = 'USD' AND v_new.usd_rate IS DISTINCT FROM v_old.usd_rate) OR (currency = 'CNY' AND v_new.cny_rate IS DISTINCT FROM v_old.cny_rate))) THEN
    IF NOT v_admin THEN RAISE EXCEPTION 'Payments use this rate. Only an admin can change it now'; END IF;
    UPDATE public.expenses SET foreign_amount = foreign_amount WHERE shipment_id = v_id AND own_rate = false;
  END IF;

  FOR o IN SELECT p.id, p.status, p.shipment_id, p.po_number, p.currency, p.exchange_rate, p.expected_delivery,
             EXISTS (SELECT 1 FROM public.purchase_order_items i WHERE i.purchase_order_id = p.id AND i.received_quantity > 0) AS arrived
           FROM public.purchase_orders p WHERE p.id = ANY (COALESCE(p_orders, '{}')) OR p.shipment_id = v_id ORDER BY p.id FOR UPDATE OF p
  LOOP
    IF o.id = ANY (COALESCE(p_orders, '{}')) THEN
      IF o.shipment_id IS NOT NULL AND o.shipment_id <> v_id THEN RAISE EXCEPTION 'Order % is in another shipment', o.po_number; END IF;
      IF o.shipment_id IS NULL THEN
        IF o.status NOT IN ('draft', 'sent') OR o.arrived THEN RAISE EXCEPTION 'Order % has arrived or is closed', o.po_number; END IF;
        UPDATE public.purchase_orders SET shipment_id = v_id WHERE id = o.id;
      END IF;
      IF o.status IN ('draft', 'sent') AND NOT o.arrived THEN
        IF v_new.expected_arrival IS NOT NULL AND v_new.expected_arrival IS DISTINCT FROM o.expected_delivery THEN
          UPDATE public.purchase_orders SET expected_delivery = v_new.expected_arrival WHERE id = o.id;
        END IF;
        IF (CASE o.currency WHEN 'USD' THEN v_new.usd_rate WHEN 'CNY' THEN v_new.cny_rate END) <> o.exchange_rate THEN
          PERFORM public.recalculate_purchase_order(o.id, CASE o.currency WHEN 'USD' THEN v_new.usd_rate ELSE v_new.cny_rate END);
        END IF;
      END IF;
    ELSE
      IF o.arrived THEN RAISE EXCEPTION 'Order % has arrived with this shipment, so it stays in it', o.po_number; END IF;
      UPDATE public.purchase_orders SET shipment_id = NULL WHERE id = o.id;
    END IF;
  END LOOP;
  RETURN v_id;
END $$;

-- Marks a status with its day, or takes the mark off (p_day empty).
CREATE OR REPLACE FUNCTION public.set_shipment_step(p_shipment uuid, p_step text, p_day date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'stock_manager')) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.shipments WHERE id = p_shipment FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This shipment no longer exists'; END IF;
  IF p_step = 'in_stock' THEN RAISE EXCEPTION 'Receive the orders of this shipment, so that they are added to the stock'; END IF;
  IF p_day IS NULL THEN
    DELETE FROM public.shipment_steps WHERE shipment_id = p_shipment AND step = p_step;
    RETURN;
  END IF;
  IF p_day > (now() AT TIME ZONE 'Africa/Kigali')::date THEN RAISE EXCEPTION 'The day is in the future'; END IF;
  INSERT INTO public.shipment_steps (shipment_id, step, happened_on, created_by) VALUES (p_shipment, p_step, p_day, auth.uid())
    ON CONFLICT (shipment_id, step) DO UPDATE SET happened_on = EXCLUDED.happened_on, created_by = EXCLUDED.created_by;
  -- Goods on their way were ordered.
  UPDATE public.purchase_orders SET status = 'sent' WHERE shipment_id = p_shipment AND status = 'draft';
END $$;

-- "In stock" comes by itself when the last order of the shipment is received.
CREATE OR REPLACE FUNCTION public.tg_shipment_in_stock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.purchase_orders WHERE shipment_id = NEW.shipment_id AND status IN ('draft', 'sent'))
    AND EXISTS (SELECT 1 FROM public.purchase_orders WHERE shipment_id = NEW.shipment_id AND status = 'received') THEN
    INSERT INTO public.shipment_steps (shipment_id, step, happened_on, created_by)
    VALUES (NEW.shipment_id, 'in_stock', (now() AT TIME ZONE 'Africa/Kigali')::date, auth.uid()) ON CONFLICT (shipment_id, step) DO NOTHING;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_shipment_in_stock ON public.purchase_orders;
CREATE TRIGGER trg_shipment_in_stock AFTER UPDATE OF status ON public.purchase_orders
  FOR EACH ROW WHEN (NEW.shipment_id IS NOT NULL AND NEW.status IS DISTINCT FROM OLD.status) EXECUTE FUNCTION public.tg_shipment_in_stock();

-- Removes a shipment made by mistake. Its orders stay.
CREATE OR REPLACE FUNCTION public.delete_shipment(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'stock_manager')) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.shipments WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This shipment no longer exists'; END IF;
  IF EXISTS (SELECT 1 FROM public.expenses WHERE shipment_id = p_id) THEN RAISE EXCEPTION 'Payments or expenses are recorded for this shipment. Delete those first'; END IF;
  IF EXISTS (SELECT 1 FROM public.purchase_orders o JOIN public.purchase_order_items i ON i.purchase_order_id = o.id
             WHERE o.shipment_id = p_id AND i.received_quantity > 0) THEN RAISE EXCEPTION 'Goods of this shipment are in stock already'; END IF;
  DELETE FROM public.shipments WHERE id = p_id;
END $$;

REVOKE ALL ON FUNCTION public.save_shipment(jsonb, uuid[], uuid), public.set_shipment_step(uuid, text, date), public.delete_shipment(uuid), public.tg_shipment_in_stock() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_shipment(jsonb, uuid[], uuid), public.set_shipment_step(uuid, text, date), public.delete_shipment(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Shows 1 row with "true" when everything is in place.
SELECT to_regprocedure('public.save_shipment(jsonb, uuid[], uuid)') IS NOT NULL AS shipments_ready;
