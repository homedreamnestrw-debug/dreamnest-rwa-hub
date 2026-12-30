-- One list can hold the products of several suppliers. Each supplier gets its own order, a new supplier is added by itself, and a supplier may be unknown.
-- Needs 20270105120000_products_before_arrival.sql. Safe to run more than once.
BEGIN;

ALTER TABLE public.purchase_orders ALTER COLUMN supplier_id DROP NOT NULL;

-- 1. AN ORDER WITHOUT A SUPPLIER -------------------------------------------------------
-- As before, but the supplier can be left out and filled in later.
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
  IF p_supplier_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.suppliers WHERE id = p_supplier_id) THEN RAISE EXCEPTION 'Choose the supplier'; END IF;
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

-- 2. A LIST BECOMES ONE ORDER FOR EACH SUPPLIER ------------------------------------------
-- All or none. A line may have supplier_id, or supplier (a name). Without them it takes p_supplier, which may be empty.
-- The rest is as before: product_id (and variant_id) of a product the shop has, or name and category_id of a new one. Answers with the first order.
CREATE OR REPLACE FUNCTION public.add_shipment_list(p_shipment uuid, p_supplier uuid, p_lines jsonb, p_currency text DEFAULT 'RWF', p_rate numeric DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ship public.shipments;
  v_order uuid;
  v_product uuid; v_variant uuid;
  v_name text; v_option text; v_category text; v_prefix text; v_sku text; v_slug text; v_try integer; v_next integer;
  v_new jsonb := '{}';
  -- The lines of each supplier. 'none' holds those without one.
  v_orders jsonb := '{}';
  v_keys text[] := '{}';
  v_supplier uuid; v_key text; v_first uuid;
  v_cbm jsonb := '{}';
  l jsonb;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'stock_manager')) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_ship FROM public.shipments WHERE id = p_shipment FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This shipment no longer exists'; END IF;
  IF EXISTS (SELECT 1 FROM public.shipment_steps WHERE shipment_id = p_shipment AND step = 'in_stock')
    OR EXISTS (SELECT 1 FROM public.shipment_costs WHERE shipment_id = p_shipment) THEN
    RAISE EXCEPTION 'The goods of this shipment are in stock already';
  END IF;
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) NOT BETWEEN 1 AND 300 THEN
    RAISE EXCEPTION 'Add between 1 and 300 products at a time';
  END IF;

  -- The first rate that is typed becomes the rate of the shipment.
  IF p_currency = 'USD' AND v_ship.usd_rate IS NULL AND p_rate > 0 THEN UPDATE public.shipments SET usd_rate = p_rate WHERE id = p_shipment RETURNING * INTO v_ship; END IF;
  IF p_currency = 'CNY' AND v_ship.cny_rate IS NULL AND p_rate > 0 THEN UPDATE public.shipments SET cny_rate = p_rate WHERE id = p_shipment RETURNING * INTO v_ship; END IF;

  -- One list at a time makes new product codes.
  PERFORM pg_advisory_xact_lock(hashtext('add_shipment_list'));
  FOR l IN SELECT x FROM jsonb_array_elements(p_lines) x LOOP
    v_product := (l->>'product_id')::uuid;
    v_variant := (l->>'variant_id')::uuid;
    -- The supplier of this line: chosen, or by name, which is added when the shop does not have it yet.
    v_supplier := COALESCE((l->>'supplier_id')::uuid, p_supplier);
    v_name := left(regexp_replace(btrim(COALESCE(l->>'supplier', '')), '\s+', ' ', 'g'), 200);
    IF l->>'supplier_id' IS NULL AND v_name <> '' THEN
      SELECT id INTO v_supplier FROM public.suppliers WHERE lower(regexp_replace(btrim(name), '\s+', ' ', 'g')) = lower(v_name) ORDER BY created_at, id LIMIT 1;
      IF NOT FOUND THEN INSERT INTO public.suppliers (name) VALUES (v_name) RETURNING id INTO v_supplier; END IF;
    END IF;
    IF v_product IS NULL THEN
      v_name := left(regexp_replace(btrim(COALESCE(l->>'name', '')), '\s+', ' ', 'g'), 200);
      v_option := left(regexp_replace(btrim(COALESCE(l->>'variant_name', '')), '\s+', ' ', 'g'), 120);
      IF v_name = '' THEN RAISE EXCEPTION 'A new product has no name'; END IF;
      v_product := (v_new->lower(v_name)->>'id')::uuid;
      IF v_product IS NULL THEN
        SELECT name INTO v_category FROM public.categories WHERE id = (l->>'category_id')::uuid;
        IF NOT FOUND THEN RAISE EXCEPTION 'Choose the category of %', v_name; END IF;
        -- The same codes as in the product form: DN-BED-001.
        v_category := btrim(regexp_replace(upper(v_category), '[^A-Z0-9 ]', '', 'g'));
        v_prefix := CASE WHEN v_category = '' THEN 'GEN'
          WHEN array_length(regexp_split_to_array(v_category, '\s+'), 1) >= 3
            THEN (SELECT string_agg(left(w, 1), '' ORDER BY n) FROM unnest((regexp_split_to_array(v_category, '\s+'))[1:3]) WITH ORDINALITY u(w, n))
          ELSE rpad(left(regexp_replace(v_category, '\s+', '', 'g'), 3), 3, 'X') END;
        SELECT COALESCE(max(substring(upper(sku) FROM '^DN-' || v_prefix || '-(\d{1,6})$')::integer), 0) + 1 INTO v_next FROM public.products;
        v_sku := 'DN-' || v_prefix || '-' || lpad(v_next::text, 3, '0');
        v_slug := btrim(regexp_replace(regexp_replace(lower(v_name), '\s+', '-', 'g'), '[^a-z0-9-]', '', 'g'), '-');
        IF v_slug = '' THEN v_slug := lower(v_sku); END IF;
        v_try := 1;
        WHILE EXISTS (SELECT 1 FROM public.products WHERE slug = v_slug || CASE WHEN v_try > 1 THEN '-' || v_try ELSE '' END) LOOP v_try := v_try + 1; END LOOP;
        IF v_try > 1 THEN v_slug := v_slug || '-' || v_try; END IF;
        INSERT INTO public.products (name, slug, sku, category_id, supplier_id, price, cost_price, images, is_active, is_online)
        VALUES (v_name, v_slug, v_sku, (l->>'category_id')::uuid, v_supplier, 0, 0,
          ARRAY(SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(l->'images') = 'array' THEN l->'images' ELSE '[]' END)), false, false)
        RETURNING id INTO v_product;
        v_new := v_new || jsonb_build_object(lower(v_name), jsonb_build_object('id', v_product, 'options', v_option <> ''));
      ELSE
        IF v_option = '' OR NOT (v_new->lower(v_name)->>'options')::boolean THEN RAISE EXCEPTION '% is in the list more than once. Write the size or colour of each', v_name; END IF;
        UPDATE public.products SET images = images || ARRAY(SELECT i FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(l->'images') = 'array' THEN l->'images' ELSE '[]' END) i WHERE i <> ALL (images))
          WHERE id = v_product;
      END IF;
      IF v_option <> '' THEN
        IF EXISTS (SELECT 1 FROM public.product_variants WHERE product_id = v_product AND lower(variant_name) = lower(v_option)) THEN
          RAISE EXCEPTION '%, % is in the list twice', v_name, v_option;
        END IF;
        SELECT count(*) + 1 INTO v_next FROM public.product_variants WHERE product_id = v_product;
        INSERT INTO public.product_variants (product_id, variant_name, attributes, sku)
        SELECT v_product, v_option, CASE WHEN jsonb_typeof(l->'attributes') = 'object' THEN l->'attributes' ELSE jsonb_build_object('Size', v_option) END, sku || '-' || v_next
          FROM public.products WHERE id = v_product RETURNING id INTO v_variant;
      END IF;
    END IF;
    -- A product that was taken out of the shop comes back with these goods.
    INSERT INTO public.pending_products (product_id, shipment_id) SELECT id, p_shipment FROM public.products WHERE id = v_product AND NOT is_active
      ON CONFLICT (product_id) DO UPDATE SET shipment_id = CASE WHEN pending_products.live_at IS NULL THEN COALESCE(pending_products.shipment_id, EXCLUDED.shipment_id) ELSE EXCLUDED.shipment_id END, live_at = NULL;
    v_key := COALESCE(v_supplier::text, 'none');
    IF NOT v_orders ? v_key THEN v_keys := v_keys || v_key; END IF;
    v_orders := jsonb_set(v_orders, ARRAY[v_key], COALESCE(v_orders->v_key, '[]') || jsonb_build_array(jsonb_build_object('product_id', v_product, 'variant_id', v_variant, 'quantity', l->'quantity', 'supplier_name', l->'supplier_name')
      || CASE WHEN p_currency = 'RWF' THEN jsonb_build_object('unit_cost', l->'unit_cost') ELSE jsonb_build_object('unit_price', l->'unit_price') END));
    IF (l->>'cbm')::numeric > 0 THEN v_cbm := v_cbm || jsonb_build_object(COALESCE(v_variant, v_product)::text, (l->>'cbm')::numeric); END IF;
  END LOOP;

  -- The choices shoppers get: every size and colour of the new products.
  UPDATE public.products p SET variant_attributes = o.choices
    FROM (SELECT product_id, jsonb_object_agg(k, vals) AS choices FROM (
            SELECT v.product_id, a.key AS k, jsonb_agg(DISTINCT a.value) AS vals FROM public.product_variants v, jsonb_each_text(v.attributes) a
            WHERE v.product_id IN (SELECT (value->>'id')::uuid FROM jsonb_each(v_new)) GROUP BY v.product_id, a.key) g GROUP BY product_id) o
    WHERE p.id = o.product_id;

  -- One order for each supplier. save_purchase_order checks quantities, prices and options.
  FOREACH v_key IN ARRAY v_keys LOOP
    v_order := public.save_purchase_order(p_supplier_id => NULLIF(v_key, 'none')::uuid, p_items => v_orders->v_key, p_expected_delivery => v_ship.expected_arrival, p_currency => p_currency,
      p_rate => COALESCE(CASE p_currency WHEN 'USD' THEN v_ship.usd_rate WHEN 'CNY' THEN v_ship.cny_rate END, p_rate));
    UPDATE public.purchase_orders SET shipment_id = p_shipment,
      status = CASE WHEN EXISTS (SELECT 1 FROM public.shipment_steps WHERE shipment_id = p_shipment) THEN 'sent' ELSE status END WHERE id = v_order;
    v_first := COALESCE(v_first, v_order);
  END LOOP;

  -- The volumes go where the costs are worked out. A volume that was typed there stays.
  IF v_cbm <> '{}' THEN
    INSERT INTO public.shipment_costing (shipment_id, settings) VALUES (p_shipment, '{}') ON CONFLICT (shipment_id) DO NOTHING;
    UPDATE public.shipment_costing SET settings = jsonb_set(settings, '{lines}', COALESCE(settings->'lines', '{}') || (
      SELECT jsonb_object_agg(c.key, jsonb_build_object('cbm', c.value) || jsonb_strip_nulls(COALESCE(settings->'lines'->c.key, '{}'))) FROM jsonb_each(v_cbm) c))
      WHERE shipment_id = p_shipment;
  END IF;
  RETURN v_first;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Shows 1 row with "true" when everything is in place.
SELECT is_nullable = 'YES' AS list_with_suppliers_ready FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'purchase_orders' AND column_name = 'supplier_id';
