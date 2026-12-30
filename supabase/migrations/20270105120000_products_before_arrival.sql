-- Shipments, step 3: new products are prepared, hidden, while the goods travel. Approving the arrival puts them in the shop.
-- Needs 20270104120000_landed_costs.sql. Safe to run more than once.
BEGIN;

-- 1. NEW PRODUCTS ON THEIR WAY -------------------------------------------------------
-- They are ordinary products that are not active, so nobody can buy or see them yet. This says which ones wait for a shipment.
CREATE TABLE IF NOT EXISTS public.pending_products (
  product_id uuid PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
  shipment_id uuid REFERENCES public.shipments(id) ON DELETE SET NULL,
  live_at timestamptz,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pending_products_shipment_idx ON public.pending_products (shipment_id);
ALTER TABLE public.pending_products ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pending_products FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.pending_products TO authenticated;
GRANT ALL ON public.pending_products TO service_role;
DROP POLICY IF EXISTS "Stock team reads pending products" ON public.pending_products;
CREATE POLICY "Stock team reads pending products" ON public.pending_products FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'stock_manager'));

-- Stock managers prepare products, so they may add photos too.
DROP POLICY IF EXISTS "Stock managers upload product images" ON storage.objects;
CREATE POLICY "Stock managers upload product images" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'product-images' AND public.has_role((SELECT auth.uid()), 'stock_manager'));

-- 2. A SUPPLIER'S LIST BECOMES AN ORDER ------------------------------------------------
-- All or none. A line has product_id (and variant_id) of a product the shop has, or name and category_id of a new one.
-- New lines with the same name become one product with sizes or colours. Other fields: variant_name, attributes, images,
-- supplier_name, quantity, unit_price (order in USD or RMB) or unit_cost (RWF), cbm (one piece).
CREATE OR REPLACE FUNCTION public.add_shipment_list(p_shipment uuid, p_supplier uuid, p_lines jsonb, p_currency text DEFAULT 'RWF', p_rate numeric DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ship public.shipments;
  v_order uuid;
  v_product uuid; v_variant uuid;
  v_name text; v_option text; v_category text; v_prefix text; v_sku text; v_slug text; v_try integer; v_next integer;
  v_new jsonb := '{}';
  v_items jsonb := '[]';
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
        VALUES (v_name, v_slug, v_sku, (l->>'category_id')::uuid, p_supplier, 0, 0,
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
    v_items := v_items || (jsonb_build_object('product_id', v_product, 'variant_id', v_variant, 'quantity', l->'quantity', 'supplier_name', l->'supplier_name')
      || CASE WHEN p_currency = 'RWF' THEN jsonb_build_object('unit_cost', l->'unit_cost') ELSE jsonb_build_object('unit_price', l->'unit_price') END);
    IF (l->>'cbm')::numeric > 0 THEN v_cbm := v_cbm || jsonb_build_object(COALESCE(v_variant, v_product)::text, (l->>'cbm')::numeric); END IF;
  END LOOP;

  -- The choices shoppers get: every size and colour of the new products.
  UPDATE public.products p SET variant_attributes = o.choices
    FROM (SELECT product_id, jsonb_object_agg(k, vals) AS choices FROM (
            SELECT v.product_id, a.key AS k, jsonb_agg(DISTINCT a.value) AS vals FROM public.product_variants v, jsonb_each_text(v.attributes) a
            WHERE v.product_id IN (SELECT (value->>'id')::uuid FROM jsonb_each(v_new)) GROUP BY v.product_id, a.key) g GROUP BY product_id) o
    WHERE p.id = o.product_id;

  -- save_purchase_order wants one unnested array of items and checks quantities, prices and options.
  v_order := public.save_purchase_order(p_supplier_id => p_supplier, p_items => v_items, p_expected_delivery => v_ship.expected_arrival, p_currency => p_currency,
    p_rate => COALESCE(CASE p_currency WHEN 'USD' THEN v_ship.usd_rate WHEN 'CNY' THEN v_ship.cny_rate END, p_rate));
  UPDATE public.purchase_orders SET shipment_id = p_shipment,
    status = CASE WHEN EXISTS (SELECT 1 FROM public.shipment_steps WHERE shipment_id = p_shipment) THEN 'sent' ELSE status END WHERE id = v_order;

  -- The volumes go where the costs are worked out. A volume that was typed there stays.
  IF v_cbm <> '{}' THEN
    INSERT INTO public.shipment_costing (shipment_id, settings) VALUES (p_shipment, '{}') ON CONFLICT (shipment_id) DO NOTHING;
    UPDATE public.shipment_costing SET settings = jsonb_set(settings, '{lines}', COALESCE(settings->'lines', '{}') || (
      SELECT jsonb_object_agg(c.key, jsonb_build_object('cbm', c.value) || jsonb_strip_nulls(COALESCE(settings->'lines'->c.key, '{}'))) FROM jsonb_each(v_cbm) c))
      WHERE shipment_id = p_shipment;
  END IF;
  RETURN v_order;
END $$;
REVOKE ALL ON FUNCTION public.add_shipment_list(uuid, uuid, jsonb, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_shipment_list(uuid, uuid, jsonb, text, numeric) TO authenticated;

-- 3. APPROVING PUTS NEW PRODUCTS IN THE SHOP -----------------------------------------
-- As before, and at the end the new products that arrived come out of hiding with their new price.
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

  -- New products of this shipment are for sale from now on, online too when they have a photo.
  UPDATE public.products p SET is_active = true,
      is_online = p.category_id IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(p.images) i WHERE i <> ALL (COALESCE(p.hidden_images, '{}'))),
      price = CASE WHEN p.price > 0 THEN p.price ELSE COALESCE((SELECT min(v.price_override) FROM public.product_variants v WHERE v.product_id = p.id AND v.is_active), 0) END
    FROM public.pending_products w
    WHERE w.product_id = p.id AND w.live_at IS NULL AND NOT p.is_active AND p.id IN (SELECT (x->>'product_id')::uuid FROM jsonb_array_elements(p_lines) x);
  UPDATE public.pending_products SET live_at = now()
    WHERE live_at IS NULL AND product_id IN (SELECT (x->>'product_id')::uuid FROM jsonb_array_elements(p_lines) x);
  RETURN v_count;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Shows 1 row with "true" when everything is in place.
SELECT to_regprocedure('public.add_shipment_list(uuid, uuid, jsonb, text, numeric)') IS NOT NULL AS products_before_arrival_ready;
