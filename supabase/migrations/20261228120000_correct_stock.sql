-- Stock Hub step 1: stock that stays correct. Safe to run more than once.
-- The last statement lists every product whose total was wrong and has been corrected.
-- (On a second run that list is normally empty.)

DROP TABLE IF EXISTS pg_temp.stock_totals_before;
CREATE TEMP TABLE stock_totals_before AS SELECT id, stock_quantity FROM public.products;

-- 1. HISTORY -----------------------------------------------------------------
-- Why stock changed, for the changes people make by hand.
ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS cause text;
ALTER TABLE public.stock_movements DROP CONSTRAINT IF EXISTS stock_movements_cause_check;
ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_cause_check
  CHECK (cause IS NULL OR cause IN ('delivery', 'customer_return', 'damaged', 'lost', 'used_in_shop', 'count', 'product_form', 'import', 'direct'));
CREATE INDEX IF NOT EXISTS idx_stock_movements_created ON public.stock_movements(created_at DESC);

-- Every line says who did it, sales included.
CREATE OR REPLACE FUNCTION public.tg_stock_movement_person() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.performed_by := COALESCE(NEW.performed_by, auth.uid());
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_stock_movement_person ON public.stock_movements;
CREATE TRIGGER trg_stock_movement_person BEFORE INSERT ON public.stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.tg_stock_movement_person();

-- The team reads the history; only the database writes it.
DROP POLICY IF EXISTS "Admin staff or stock manager can manage stock movements" ON public.stock_movements;
DROP POLICY IF EXISTS "Team can read stock movements" ON public.stock_movements;
CREATE POLICY "Team can read stock movements" ON public.stock_movements FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff') OR public.has_role(auth.uid(), 'stock_manager'));

-- A stock row changed without going through a function still leaves a line.
CREATE OR REPLACE FUNCTION public.tg_log_direct_stock_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_before integer := 0;
  v_variant uuid;
  v_product uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN v_before := OLD.quantity; END IF;
  IF NEW.quantity = v_before THEN RETURN NULL; END IF;
  IF TG_TABLE_NAME = 'variant_stock' THEN
    v_variant := NEW.variant_id;
    SELECT product_id INTO v_product FROM public.product_variants WHERE id = v_variant;
  ELSE
    v_product := NEW.product_id;
  END IF;
  INSERT INTO public.stock_movements (product_id, variant_id, location_id, movement_type, quantity, previous_stock, new_stock, cause)
  VALUES (v_product, v_variant, NEW.location_id, 'adjustment', NEW.quantity - v_before, v_before, NEW.quantity, 'direct');
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_log_direct_stock_change ON public.product_stock;
CREATE TRIGGER trg_log_direct_stock_change AFTER INSERT OR UPDATE OF quantity ON public.product_stock
  FOR EACH ROW WHEN (current_user = 'authenticated') EXECUTE FUNCTION public.tg_log_direct_stock_change();
DROP TRIGGER IF EXISTS trg_log_direct_stock_change ON public.variant_stock;
CREATE TRIGGER trg_log_direct_stock_change AFTER INSERT OR UPDATE OF quantity ON public.variant_stock
  FOR EACH ROW WHEN (current_user = 'authenticated') EXECUTE FUNCTION public.tg_log_direct_stock_change();

-- 2. CHANGING STOCK ----------------------------------------------------------
-- p_change adds or takes out; p_counted sets the number found on the shelf. Exactly one of the two.
CREATE OR REPLACE FUNCTION public.change_stock(
  p_product_id uuid, p_location_id uuid, p_cause text, p_variant_id uuid DEFAULT NULL,
  p_change integer DEFAULT NULL, p_counted integer DEFAULT NULL, p_note text DEFAULT NULL
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_before integer;
  v_after integer;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff') OR public.has_role(auth.uid(), 'stock_manager')) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF p_location_id IS NULL OR NOT public.can_access_location(p_location_id) THEN
    RAISE EXCEPTION 'You can only change the stock of your own branch' USING ERRCODE = '42501';
  END IF;
  IF (p_change IS NULL) = (p_counted IS NULL) THEN RAISE EXCEPTION 'Give either a change or a counted number'; END IF;
  IF p_cause IS NULL OR p_cause = 'direct' THEN RAISE EXCEPTION 'Say what happened'; END IF;

  IF p_variant_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.product_variants WHERE id = p_variant_id AND product_id = p_product_id) THEN
      RAISE EXCEPTION 'This option was not found';
    END IF;
    INSERT INTO public.variant_stock (variant_id, location_id, quantity) VALUES (p_variant_id, p_location_id, 0)
      ON CONFLICT (variant_id, location_id) DO NOTHING;
    SELECT quantity INTO v_before FROM public.variant_stock
      WHERE variant_id = p_variant_id AND location_id = p_location_id FOR UPDATE;
  ELSE
    IF EXISTS (SELECT 1 FROM public.product_variants WHERE product_id = p_product_id AND is_active) THEN
      RAISE EXCEPTION 'Choose the size or colour';
    END IF;
    INSERT INTO public.product_stock (product_id, location_id, quantity) VALUES (p_product_id, p_location_id, 0)
      ON CONFLICT (product_id, location_id) DO NOTHING;
    SELECT quantity INTO v_before FROM public.product_stock
      WHERE product_id = p_product_id AND location_id = p_location_id FOR UPDATE;
  END IF;

  v_after := COALESCE(p_counted, v_before + p_change);
  IF v_after < 0 THEN RAISE EXCEPTION 'Only % in stock here', v_before; END IF;
  IF v_after = v_before THEN RETURN v_after; END IF;

  IF p_variant_id IS NOT NULL THEN
    UPDATE public.variant_stock SET quantity = v_after WHERE variant_id = p_variant_id AND location_id = p_location_id;
  ELSE
    UPDATE public.product_stock SET quantity = v_after WHERE product_id = p_product_id AND location_id = p_location_id;
  END IF;
  INSERT INTO public.stock_movements (product_id, variant_id, location_id, movement_type, quantity, previous_stock, new_stock, cause, reason)
  VALUES (p_product_id, p_variant_id, p_location_id,
    (CASE p_cause WHEN 'delivery' THEN 'restock' WHEN 'customer_return' THEN 'return' ELSE 'adjustment' END)::public.stock_movement_type,
    v_after - v_before, v_before, v_after, p_cause, NULLIF(btrim(p_note), ''));
  RETURN v_after;
END $$;
REVOKE ALL ON FUNCTION public.change_stock(uuid, uuid, text, uuid, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_stock(uuid, uuid, text, uuid, integer, integer, text) TO authenticated, service_role;

-- 3. TOTALS ------------------------------------------------------------------
-- The total of a product is what its open branches hold. Leave out the product to recount all.
CREATE OR REPLACE FUNCTION public.recount_stock(p_product_id uuid DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.product_variants v SET stock_quantity = n.total
  FROM (SELECT pv.id, COALESCE(sum(s.quantity) FILTER (WHERE l.is_active), 0)::integer AS total
        FROM public.product_variants pv
        LEFT JOIN public.variant_stock s ON s.variant_id = pv.id
        LEFT JOIN public.stock_locations l ON l.id = s.location_id
        WHERE p_product_id IS NULL OR pv.product_id = p_product_id GROUP BY pv.id) n
  WHERE v.id = n.id AND v.stock_quantity IS DISTINCT FROM n.total;

  UPDATE public.products p SET stock_quantity = n.total
  FROM (SELECT pr.id, CASE WHEN EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = pr.id AND v.is_active)
          THEN COALESCE((SELECT sum(v.stock_quantity) FROM public.product_variants v WHERE v.product_id = pr.id AND v.is_active), 0)
          ELSE COALESCE((SELECT sum(s.quantity) FROM public.product_stock s JOIN public.stock_locations l ON l.id = s.location_id
                         WHERE s.product_id = pr.id AND l.is_active), 0) END::integer AS total
        FROM public.products pr WHERE p_product_id IS NULL OR pr.id = p_product_id) n
  WHERE p.id = n.id AND p.stock_quantity IS DISTINCT FROM n.total;
END $$;
REVOKE ALL ON FUNCTION public.recount_stock(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sync_product_total_stock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.recount_stock(COALESCE(NEW.product_id, OLD.product_id));
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.sync_variant_total_stock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_product uuid;
BEGIN
  SELECT product_id INTO v_product FROM public.product_variants WHERE id = COALESCE(NEW.variant_id, OLD.variant_id);
  IF v_product IS NOT NULL THEN PERFORM public.recount_stock(v_product); END IF;
  RETURN NULL;
END $$;

-- Adding, removing or switching off an option changes the total of its product.
DROP TRIGGER IF EXISTS trg_recount_on_option_change ON public.product_variants;
CREATE TRIGGER trg_recount_on_option_change AFTER INSERT OR DELETE OR UPDATE OF is_active ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.sync_product_total_stock();

-- A closed branch cannot sell, so its stock leaves the totals until it opens again.
CREATE OR REPLACE FUNCTION public.tg_recount_on_branch_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN PERFORM public.recount_stock(); END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_recount_on_branch_change ON public.stock_locations;
CREATE TRIGGER trg_recount_on_branch_change AFTER UPDATE OF is_active ON public.stock_locations
  FOR EACH ROW EXECUTE FUNCTION public.tg_recount_on_branch_change();

-- The total is always worked out from the branches, never typed (an import used to set it to 0).
CREATE OR REPLACE FUNCTION public.tg_keep_stock_total() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    NEW.stock_quantity := CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE OLD.stock_quantity END;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_keep_stock_total ON public.products;
CREATE TRIGGER trg_keep_stock_total BEFORE INSERT OR UPDATE OF stock_quantity ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.tg_keep_stock_total();
DROP TRIGGER IF EXISTS trg_keep_stock_total ON public.product_variants;
CREATE TRIGGER trg_keep_stock_total BEFORE INSERT OR UPDATE OF stock_quantity ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.tg_keep_stock_total();

CREATE OR REPLACE FUNCTION public.get_product_variants(p_product_id uuid)
RETURNS TABLE(id uuid, variant_name text, sku text, price_override bigint, compare_at_price bigint, attributes jsonb, is_active boolean, image_url text, stock_quantity integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT v.id, v.variant_name, v.sku, v.price_override, v.compare_at_price, v.attributes, v.is_active, v.image_url,
    COALESCE(v.stock_quantity, 0)::integer
  FROM public.product_variants v JOIN public.products p ON p.id = v.product_id
  WHERE v.product_id = p_product_id AND v.is_active AND p.is_active
  ORDER BY v.created_at;
$$;

-- Correct today's totals before the new alerts exist, so this sends no notifications.
DROP TRIGGER IF EXISTS notify_low_stock ON public.products;
DROP TRIGGER IF EXISTS trg_calendar_low_stock ON public.products;
DROP TRIGGER IF EXISTS trg_low_stock ON public.products;
DROP TRIGGER IF EXISTS trg_low_stock ON public.product_variants;
SELECT public.recount_stock();

-- 4. ALERTS PER SIZE AND COLOUR ----------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_low_stock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p record;
  v_name text;
  v_low text;
  v_fell boolean;
BEGIN
  SELECT pr.id, pr.name, pr.is_active, pr.low_stock_threshold,
         EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = pr.id AND v.is_active) AS has_options
    INTO p FROM public.products pr
    WHERE pr.id = CASE WHEN TG_TABLE_NAME = 'products' THEN NEW.id ELSE (to_jsonb(NEW)->>'product_id')::uuid END;
  IF p.id IS NULL OR (TG_TABLE_NAME = 'products' AND p.has_options) THEN RETURN NULL; END IF;

  v_name := p.name || CASE WHEN TG_TABLE_NAME = 'product_variants' THEN ', ' || (to_jsonb(NEW)->>'variant_name') ELSE '' END;
  v_fell := p.is_active AND NEW.is_active AND NEW.stock_quantity < OLD.stock_quantity
    AND NEW.stock_quantity <= p.low_stock_threshold
    AND (OLD.stock_quantity > p.low_stock_threshold OR NEW.stock_quantity <= 0);
  IF v_fell THEN
    PERFORM public.notify_staff('stock',
      CASE WHEN NEW.stock_quantity <= 0 THEN 'Sold out: ' ELSE 'Low stock: ' END || v_name,
      CASE WHEN NEW.stock_quantity <= 0 THEN 'None left in any branch' ELSE 'Only ' || NEW.stock_quantity || ' left (alert at ' || p.low_stock_threshold || ')' END,
      '/admin/stock?view=low-stock', jsonb_build_object('product_id', p.id));
  END IF;

  -- One calendar reminder per product, naming the options that are low.
  IF p.has_options THEN
    SELECT string_agg(variant_name || ': ' || stock_quantity || ' left', ', ' ORDER BY stock_quantity, variant_name) INTO v_low
      FROM public.product_variants WHERE product_id = p.id AND is_active AND stock_quantity <= p.low_stock_threshold;
  ELSIF NEW.stock_quantity <= p.low_stock_threshold THEN
    v_low := 'Only ' || NEW.stock_quantity || ' left';
  END IF;
  IF v_low IS NULL THEN
    UPDATE public.calendar_events SET status = 'completed'
      WHERE is_system AND status = 'pending' AND linked_entity_type = 'product' AND linked_entity_id = p.id;
  ELSE
    UPDATE public.calendar_events SET notes = v_low
      WHERE is_system AND status = 'pending' AND linked_entity_type = 'product' AND linked_entity_id = p.id;
    IF NOT FOUND AND v_fell THEN
      INSERT INTO public.calendar_events (title, event_type, start_date, all_day, color, priority, status, is_system, linked_entity_type, linked_entity_id, notes)
      VALUES ('Restock: ' || p.name, 'operations', (now() AT TIME ZONE 'Africa/Kigali')::date, true, '#DC2626', 'high', 'pending', true, 'product', p.id, v_low);
    END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_low_stock AFTER UPDATE OF stock_quantity ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.tg_low_stock();
CREATE TRIGGER trg_low_stock AFTER UPDATE OF stock_quantity ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.tg_low_stock();

-- 5. ORDERS ------------------------------------------------------------------
-- Cancelling a paid order puts its stock back through a function the team may not call itself.
-- cancel_order checks the role and the branch, so it can do that for them.
ALTER FUNCTION public.cancel_order(uuid, text, boolean) SECURITY DEFINER;

-- A payment is approved once, and the stock leaves a branch that has everything in the order.
CREATE OR REPLACE FUNCTION public.approve_order_payment(order_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
      payment_status = 'paid', status = 'processing', location_id = v_loc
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
END $$;

-- Same as before, but the history names the order.
CREATE OR REPLACE FUNCTION public.deduct_stock_on_order_item()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  prev_stock INTEGER;
  product_name TEXT;
  order_channel text;
  order_approved boolean;
  order_loc uuid;
  order_no text;
  target_loc uuid;
BEGIN
  SELECT channel, payment_approved, location_id, COALESCE(order_number::text, '') INTO order_channel, order_approved, order_loc, order_no
  FROM public.orders WHERE id = NEW.order_id;

  IF order_approved = true OR order_channel = 'in_store' THEN
    target_loc := order_loc;
    IF target_loc IS NULL THEN
      SELECT id INTO target_loc FROM public.stock_locations WHERE is_active = true ORDER BY created_at LIMIT 1;
    END IF;

    SELECT name INTO product_name FROM public.products WHERE id = NEW.product_id;

    -- VARIANT path
    IF NEW.variant_id IS NOT NULL THEN
      IF target_loc IS NOT NULL THEN
        SELECT quantity INTO prev_stock FROM public.variant_stock
          WHERE variant_id = NEW.variant_id AND location_id = target_loc FOR UPDATE;

        IF prev_stock IS NULL THEN
          INSERT INTO public.variant_stock (variant_id, location_id, quantity)
          VALUES (NEW.variant_id, target_loc, 0)
          ON CONFLICT (variant_id, location_id) DO NOTHING;
          prev_stock := 0;
        END IF;

        IF COALESCE(prev_stock, 0) < NEW.quantity THEN
          RAISE EXCEPTION 'Insufficient variant stock for product %: have %, need % at this location',
            COALESCE(product_name, NEW.product_id::text), COALESCE(prev_stock, 0), NEW.quantity;
        END IF;

        UPDATE public.variant_stock
          SET quantity = quantity - NEW.quantity
          WHERE variant_id = NEW.variant_id AND location_id = target_loc;

        INSERT INTO public.stock_movements (product_id, variant_id, location_id, movement_type, quantity, previous_stock, new_stock, reason)
        VALUES (NEW.product_id, NEW.variant_id, target_loc, 'sale', NEW.quantity, prev_stock, prev_stock - NEW.quantity, 'Sale, order #' || order_no);
        RETURN NEW;
      END IF;
    END IF;

    -- PRODUCT path (no variant)
    IF target_loc IS NOT NULL THEN
      SELECT quantity INTO prev_stock FROM public.product_stock
        WHERE product_id = NEW.product_id AND location_id = target_loc FOR UPDATE;

      IF prev_stock IS NULL THEN
        INSERT INTO public.product_stock (product_id, location_id, quantity)
        VALUES (NEW.product_id, target_loc, 0)
        ON CONFLICT (product_id, location_id) DO NOTHING;
        prev_stock := 0;
      END IF;

      IF COALESCE(prev_stock, 0) < NEW.quantity THEN
        RAISE EXCEPTION 'Insufficient stock for product %: have %, need % at this location',
          COALESCE(product_name, NEW.product_id::text), COALESCE(prev_stock, 0), NEW.quantity;
      END IF;

      UPDATE public.product_stock
        SET quantity = quantity - NEW.quantity
        WHERE product_id = NEW.product_id AND location_id = target_loc;

      INSERT INTO public.stock_movements (product_id, variant_id, location_id, movement_type, quantity, previous_stock, new_stock, reason)
      VALUES (NEW.product_id, NEW.variant_id, target_loc, 'sale', NEW.quantity, prev_stock, prev_stock - NEW.quantity, 'Sale, order #' || order_no);
    ELSE
      SELECT stock_quantity INTO prev_stock FROM public.products WHERE id = NEW.product_id FOR UPDATE;
      IF COALESCE(prev_stock, 0) < NEW.quantity THEN
        RAISE EXCEPTION 'Insufficient stock for product %: have %, need %',
          COALESCE(product_name, NEW.product_id::text), COALESCE(prev_stock, 0), NEW.quantity;
      END IF;
      UPDATE public.products SET stock_quantity = stock_quantity - NEW.quantity WHERE id = NEW.product_id;
      INSERT INTO public.stock_movements (product_id, variant_id, movement_type, quantity, previous_stock, new_stock, reason)
      VALUES (NEW.product_id, NEW.variant_id, 'sale', NEW.quantity, prev_stock, prev_stock - NEW.quantity, 'Sale, order #' || order_no);
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;


NOTIFY pgrst, 'reload schema';

-- Products whose total was wrong and is now corrected:
SELECT p.name AS product, b.stock_quantity AS total_before, p.stock_quantity AS total_now
FROM public.products p JOIN pg_temp.stock_totals_before b ON b.id = p.id
WHERE b.stock_quantity IS DISTINCT FROM p.stock_quantity ORDER BY p.name;
