-- Shipments, step 2: what each piece really cost, and its new price.
-- Needs 20270103120000_shipments.sql. Safe to run more than once.
BEGIN;

-- 1. HOW THE COSTS OF A SHIPMENT ARE SHARED ----------------------------------------
-- Volume, tax groups, margins and prices while they are being filled in. The shape is CostingSettings in src/lib/landedCost.ts.
CREATE TABLE IF NOT EXISTS public.shipment_costing (
  shipment_id uuid PRIMARY KEY REFERENCES public.shipments(id) ON DELETE CASCADE,
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings) = 'object' AND pg_column_size(settings) < 200000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS trg_shipment_costing_updated ON public.shipment_costing;
CREATE TRIGGER trg_shipment_costing_updated BEFORE UPDATE ON public.shipment_costing FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2. WHAT WAS APPROVED -------------------------------------------------------------
-- One row for each product, or size and colour. All amounts are RWF for one piece.
CREATE TABLE IF NOT EXISTS public.shipment_costs (
  shipment_id uuid NOT NULL REFERENCES public.shipments(id) ON DELETE CASCADE,
  item_id uuid NOT NULL,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  goods bigint NOT NULL,
  fees bigint NOT NULL,
  duty bigint NOT NULL,
  vat bigint NOT NULL,
  landed_cost bigint NOT NULL CHECK (landed_cost BETWEEN 1 AND 1000000000),
  old_pieces integer NOT NULL,
  old_cost bigint NOT NULL,
  new_cost bigint NOT NULL,
  old_price bigint NOT NULL,
  new_price bigint NOT NULL CHECK (new_price BETWEEN 1 AND 1000000000),
  approved_by uuid DEFAULT auth.uid(),
  approved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (shipment_id, item_id)
);
COMMENT ON COLUMN public.shipment_costs.item_id IS 'The size or colour, or the product when it has none.';
COMMENT ON COLUMN public.shipment_costs.new_cost IS 'Average of the pieces that were in stock and the pieces of this shipment.';

-- 3. PAST PROFIT STAYS ---------------------------------------------------------------
-- What a piece cost when it was sold. A sale without a row here uses the cost price of today.
-- It has its own table, because customers can read the items of their own orders.
CREATE TABLE IF NOT EXISTS public.order_item_costs (
  order_item_id uuid PRIMARY KEY REFERENCES public.order_items(id) ON DELETE CASCADE,
  unit_cost bigint NOT NULL CHECK (unit_cost > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.shipment_costing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipment_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_item_costs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shipment_costing, public.shipment_costs, public.order_item_costs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.shipment_costing TO authenticated;
GRANT SELECT ON public.shipment_costs, public.order_item_costs TO authenticated;
GRANT ALL ON public.shipment_costing, public.shipment_costs, public.order_item_costs TO service_role;
DROP POLICY IF EXISTS "Admins manage shipment costing" ON public.shipment_costing;
CREATE POLICY "Admins manage shipment costing" ON public.shipment_costing FOR ALL TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin')) WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'));
DROP POLICY IF EXISTS "Admins read shipment costs" ON public.shipment_costs;
CREATE POLICY "Admins read shipment costs" ON public.shipment_costs FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));
DROP POLICY IF EXISTS "Admins read the cost of sales" ON public.order_item_costs;
CREATE POLICY "Admins read the cost of sales" ON public.order_item_costs FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));

-- 4. APPROVE -------------------------------------------------------------------------
-- Gives every product of a received shipment its new cost and price, all or none.
-- Approving again corrects the first time: it starts from the cost and stock of before the shipment.
-- p_lines: product_id, variant_id, quantity, goods, fees, duty, vat, landed_cost, old_price (what the person saw), new_price.
CREATE OR REPLACE FUNCTION public.approve_shipment_costs(p_shipment uuid, p_lines jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_number text;
  v_count integer := 0;
  v_expected integer;
  v_stock integer; v_cost bigint; v_price bigint; v_new bigint; v_old_pieces integer; v_old_cost bigint;
  v_before public.shipment_costs;
  l record;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501'; END IF;
  SELECT shipment_number INTO v_number FROM public.shipments WHERE id = p_shipment FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This shipment no longer exists'; END IF;
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Say what each product cost'; END IF;
  IF EXISTS (SELECT 1 FROM public.purchase_orders WHERE shipment_id = p_shipment AND status IN ('draft', 'sent')) THEN
    RAISE EXCEPTION 'Receive the orders of this shipment first';
  END IF;

  SELECT count(DISTINCT COALESCE(i.variant_id, i.product_id)) INTO v_expected
    FROM public.purchase_order_items i JOIN public.purchase_orders o ON o.id = i.purchase_order_id
    WHERE o.shipment_id = p_shipment AND o.status = 'received' AND i.received_quantity > 0 AND i.product_id IS NOT NULL;

  IF (SELECT count(DISTINCT COALESCE(x->>'variant_id', x->>'product_id')) FROM jsonb_array_elements(p_lines) x) <> v_expected OR jsonb_array_length(p_lines) <> v_expected THEN
    RAISE EXCEPTION 'The orders of this shipment changed meanwhile. Open it again';
  END IF;

  FOR l IN SELECT x.*, COALESCE(x.variant_id, x.product_id) AS item_id, p.name || COALESCE(', ' || v.variant_name, '') AS name,
             (SELECT sum(i.received_quantity) FROM public.purchase_order_items i JOIN public.purchase_orders o ON o.id = i.purchase_order_id
              WHERE o.shipment_id = p_shipment AND o.status = 'received' AND i.product_id = x.product_id AND i.variant_id IS NOT DISTINCT FROM x.variant_id) AS arrived
           FROM jsonb_to_recordset(p_lines) AS x(product_id uuid, variant_id uuid, quantity integer, goods bigint, fees bigint, duty bigint, vat bigint,
             landed_cost bigint, old_price bigint, new_price bigint)
           LEFT JOIN public.products p ON p.id = x.product_id
           LEFT JOIN public.product_variants v ON v.id = x.variant_id AND v.product_id = x.product_id
           ORDER BY x.product_id, x.variant_id
  LOOP
    IF l.name IS NULL OR l.quantity IS DISTINCT FROM l.arrived THEN RAISE EXCEPTION 'The orders of this shipment changed meanwhile. Open it again'; END IF;
    IF l.landed_cost IS NULL OR l.landed_cost NOT BETWEEN 1 AND 1000000000 THEN RAISE EXCEPTION 'Check the cost of %', l.name; END IF;
    IF l.new_price IS NULL OR l.new_price NOT BETWEEN 1 AND 1000000000 THEN RAISE EXCEPTION 'Check the price of %', l.name; END IF;

    SELECT p.stock_quantity, p.cost_price, p.price INTO v_stock, v_cost, v_price FROM public.products p WHERE p.id = l.product_id FOR UPDATE;
    IF l.variant_id IS NOT NULL THEN
      SELECT v.stock_quantity, COALESCE(NULLIF(v.cost_price, 0), v_cost), COALESCE(v.price_override, v_price) INTO v_stock, v_cost, v_price
        FROM public.product_variants v WHERE v.id = l.variant_id FOR UPDATE;
    END IF;
    IF l.old_price IS DISTINCT FROM v_price THEN RAISE EXCEPTION 'The price of % was changed meanwhile. Open the shipment again', l.name; END IF;

    SELECT * INTO v_before FROM public.shipment_costs WHERE shipment_id = p_shipment AND item_id = l.item_id;
    IF FOUND THEN
      IF v_cost IS DISTINCT FROM v_before.new_cost THEN
        RAISE EXCEPTION 'The cost of % was changed after % was approved, so correct it in Products', l.name, v_number;
      END IF;
      v_old_pieces := v_before.old_pieces;
      v_old_cost := v_before.old_cost;
    ELSE
      v_old_pieces := GREATEST(0, v_stock - l.quantity);
      v_old_cost := COALESCE(v_cost, 0);
      -- Everything sold until now keeps the cost it had.
      IF v_old_cost > 0 THEN
        INSERT INTO public.order_item_costs (order_item_id, unit_cost)
        SELECT i.id, v_old_cost FROM public.order_items i
          WHERE i.product_id = l.product_id AND i.variant_id IS NOT DISTINCT FROM l.variant_id
        ON CONFLICT (order_item_id) DO NOTHING;
      END IF;
    END IF;
    v_new := CASE WHEN v_old_pieces > 0 AND v_old_cost > 0
      THEN round((v_old_pieces::numeric * v_old_cost + l.quantity::numeric * l.landed_cost) / (v_old_pieces + l.quantity)) ELSE l.landed_cost END;

    IF l.variant_id IS NULL THEN
      UPDATE public.products SET cost_price = v_new, price = l.new_price WHERE id = l.product_id;
    ELSE
      UPDATE public.product_variants SET cost_price = v_new, price_override = CASE WHEN l.new_price = v_price THEN price_override ELSE l.new_price END WHERE id = l.variant_id;
    END IF;
    INSERT INTO public.shipment_costs (shipment_id, item_id, product_id, variant_id, quantity, goods, fees, duty, vat, landed_cost, old_pieces, old_cost, new_cost, old_price, new_price)
    VALUES (p_shipment, l.item_id, l.product_id, l.variant_id, l.quantity, COALESCE(l.goods, 0), COALESCE(l.fees, 0), COALESCE(l.duty, 0), COALESCE(l.vat, 0),
      l.landed_cost, v_old_pieces, v_old_cost, v_new, v_price, l.new_price)
    ON CONFLICT (shipment_id, item_id) DO UPDATE SET quantity = EXCLUDED.quantity, goods = EXCLUDED.goods, fees = EXCLUDED.fees, duty = EXCLUDED.duty, vat = EXCLUDED.vat,
      landed_cost = EXCLUDED.landed_cost, new_cost = EXCLUDED.new_cost, new_price = EXCLUDED.new_price, approved_by = auth.uid(), approved_at = now();
    v_count := v_count + 1;
  END LOOP;
  IF v_count = 0 THEN RAISE EXCEPTION 'Nothing of this shipment has arrived'; END IF;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION public.approve_shipment_costs(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_shipment_costs(uuid, jsonb) TO authenticated;

-- 5. LEFT FROM STEP 1 ----------------------------------------------------------------
-- As before, but an expected day that is taken off the shipment also leaves the orders that got it from there.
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
        IF v_new.expected_arrival IS DISTINCT FROM o.expected_delivery AND (v_new.expected_arrival IS NOT NULL OR o.expected_delivery = v_old.expected_arrival) THEN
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

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Shows 1 row with "true" when everything is in place.
SELECT to_regprocedure('public.approve_shipment_costs(uuid, jsonb)') IS NOT NULL AS landed_costs_ready;
