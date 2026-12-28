-- Stock Hub step 3: shelf counts, and moves between branches that are confirmed on arrival.
-- Safe to run more than once.

-- 1. TABLES ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id uuid NOT NULL REFERENCES public.stock_locations(id) ON DELETE CASCADE,
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'cancelled')),
  started_by uuid, started_at timestamptz NOT NULL DEFAULT now(),
  finished_by uuid, finished_at timestamptz
);
-- "system_quantity" is what the system said at the moment of counting, so that a sale made
-- between counting and finishing is not mistaken for a difference.
CREATE TABLE IF NOT EXISTS public.stock_count_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  count_id uuid NOT NULL REFERENCES public.stock_counts(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE CASCADE,
  counted integer NOT NULL CHECK (counted >= 0),
  system_quantity integer NOT NULL,
  counted_by uuid, counted_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_count_lines_once ON public.stock_count_lines(count_id, (COALESCE(variant_id, product_id)));

CREATE TABLE IF NOT EXISTS public.stock_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_location_id uuid NOT NULL REFERENCES public.stock_locations(id) ON DELETE CASCADE,
  to_location_id uuid NOT NULL REFERENCES public.stock_locations(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'on_the_way' CHECK (status IN ('on_the_way', 'arrived', 'cancelled')),
  sent_by uuid, sent_at timestamptz NOT NULL DEFAULT now(),
  closed_by uuid, closed_at timestamptz,
  CHECK (from_location_id <> to_location_id)
);
CREATE INDEX IF NOT EXISTS idx_stock_transfers_open ON public.stock_transfers(sent_at) WHERE status = 'on_the_way';
CREATE TABLE IF NOT EXISTS public.stock_transfer_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id uuid NOT NULL REFERENCES public.stock_transfers(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE CASCADE,
  quantity integer NOT NULL CHECK (quantity > 0),
  arrived_quantity integer
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_transfer_lines_once ON public.stock_transfer_lines(transfer_id, (COALESCE(variant_id, product_id)));

-- The team reads these tables; only the functions below write them.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['stock_counts', 'stock_count_lines', 'stock_transfers', 'stock_transfer_lines'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('DROP POLICY IF EXISTS "Team can read" ON public.%I', t);
    EXECUTE format('CREATE POLICY "Team can read" ON public.%I FOR SELECT TO authenticated USING (public.has_role(auth.uid(), ''admin'') OR public.has_role(auth.uid(), ''staff'') OR public.has_role(auth.uid(), ''stock_manager''))', t);
  END LOOP;
END $$;

-- 2. SHELF COUNTS ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_stock_team(p_location_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff') OR public.has_role(auth.uid(), 'stock_manager')) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF p_location_id IS NULL OR NOT public.can_access_location(p_location_id) THEN
    RAISE EXCEPTION 'You can only do this for your own branch' USING ERRCODE = '42501';
  END IF;
END $$;

-- Starts a count of one category, or of everything. An open count of the same shelf is continued.
CREATE OR REPLACE FUNCTION public.start_stock_count(p_location_id uuid, p_category_id uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_title text := 'Everything';
BEGIN
  PERFORM public.check_stock_team(p_location_id);
  PERFORM 1 FROM public.stock_locations WHERE id = p_location_id AND is_active FOR UPDATE; -- two people starting at once share one count
  IF NOT FOUND THEN RAISE EXCEPTION 'This branch is closed'; END IF;
  IF p_category_id IS NOT NULL THEN
    SELECT name INTO v_title FROM public.categories WHERE id = p_category_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'This category was not found'; END IF;
  END IF;
  SELECT id INTO v_id FROM public.stock_counts
    WHERE status = 'open' AND location_id = p_location_id AND category_id IS NOT DISTINCT FROM p_category_id AND title = v_title LIMIT 1;
  IF v_id IS NULL THEN
    INSERT INTO public.stock_counts (location_id, category_id, title, started_by) VALUES (p_location_id, p_category_id, v_title, auth.uid()) RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END $$;

-- Writes down what is on the shelf; an empty p_counted takes the line out again.
CREATE OR REPLACE FUNCTION public.count_stock_line(p_count_id uuid, p_product_id uuid, p_variant_id uuid DEFAULT NULL, p_counted integer DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.stock_counts%ROWTYPE; v_system integer;
BEGIN
  SELECT * INTO c FROM public.stock_counts WHERE id = p_count_id FOR UPDATE;
  PERFORM public.check_stock_team(c.location_id);
  IF c.status <> 'open' THEN RAISE EXCEPTION 'This count is finished'; END IF;
  IF p_counted IS NULL THEN
    DELETE FROM public.stock_count_lines WHERE count_id = p_count_id AND COALESCE(variant_id, product_id) = COALESCE(p_variant_id, p_product_id);
    RETURN;
  END IF;
  IF p_counted NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION 'Check the number'; END IF;
  IF p_variant_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.product_variants WHERE id = p_variant_id AND product_id = p_product_id) THEN RAISE EXCEPTION 'This option was not found'; END IF;
    SELECT quantity INTO v_system FROM public.variant_stock WHERE variant_id = p_variant_id AND location_id = c.location_id;
  ELSE
    IF EXISTS (SELECT 1 FROM public.product_variants WHERE product_id = p_product_id AND is_active) THEN RAISE EXCEPTION 'Choose the size or colour'; END IF;
    SELECT quantity INTO v_system FROM public.product_stock WHERE product_id = p_product_id AND location_id = c.location_id;
  END IF;
  INSERT INTO public.stock_count_lines (count_id, product_id, variant_id, counted, system_quantity, counted_by)
  VALUES (p_count_id, p_product_id, p_variant_id, p_counted, COALESCE(v_system, 0), auth.uid())
  ON CONFLICT (count_id, (COALESCE(variant_id, product_id))) DO UPDATE
    SET counted = EXCLUDED.counted, system_quantity = EXCLUDED.system_quantity, counted_by = EXCLUDED.counted_by, counted_at = now();
END $$;

-- Corrects the stock by each difference. What was not counted stays as it is. Answers with the number of corrections.
CREATE OR REPLACE FUNCTION public.finish_stock_count(p_count_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.stock_counts%ROWTYPE; i record; v_now integer; v_done integer := 0;
BEGIN
  SELECT * INTO c FROM public.stock_counts WHERE id = p_count_id FOR UPDATE;
  PERFORM public.check_stock_team(c.location_id);
  IF c.status <> 'open' THEN RAISE EXCEPTION 'This count is finished already'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stock_count_lines WHERE count_id = p_count_id) THEN RAISE EXCEPTION 'Nothing is counted yet'; END IF;
  FOR i IN SELECT * FROM public.stock_count_lines l WHERE count_id = p_count_id AND counted <> system_quantity
             -- a product that got sizes after it was counted has its stock there now
             AND (variant_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = l.product_id AND v.is_active))
           ORDER BY product_id, variant_id LOOP
    IF i.variant_id IS NOT NULL THEN
      SELECT quantity INTO v_now FROM public.variant_stock WHERE variant_id = i.variant_id AND location_id = c.location_id FOR UPDATE;
    ELSE
      SELECT quantity INTO v_now FROM public.product_stock WHERE product_id = i.product_id AND location_id = c.location_id FOR UPDATE;
    END IF;
    PERFORM public.change_stock(i.product_id, c.location_id, 'count', i.variant_id,
      GREATEST(i.counted - i.system_quantity, -GREATEST(COALESCE(v_now, 0), 0)), NULL, 'Shelf count: ' || c.title);
    v_done := v_done + 1;
  END LOOP;
  UPDATE public.stock_counts SET status = 'done', finished_by = auth.uid(), finished_at = now() WHERE id = p_count_id;
  RETURN v_done;
END $$;

CREATE OR REPLACE FUNCTION public.cancel_stock_count(p_count_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.stock_counts%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.stock_counts WHERE id = p_count_id FOR UPDATE;
  PERFORM public.check_stock_team(c.location_id);
  IF c.status <> 'open' THEN RAISE EXCEPTION 'This count is finished already'; END IF;
  UPDATE public.stock_counts SET status = 'cancelled', finished_by = auth.uid(), finished_at = now() WHERE id = p_count_id;
END $$;

-- 3. MOVES BETWEEN BRANCHES --------------------------------------------------
-- Changes one stock row and writes its history line. Only for the functions below, which check who asks.
CREATE OR REPLACE FUNCTION public.put_stock(p_product_id uuid, p_variant_id uuid, p_location_id uuid, p_change integer, p_type public.stock_movement_type, p_reason text, p_cause text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_before integer; v_name text;
BEGIN
  IF p_change = 0 THEN RETURN; END IF;
  IF p_variant_id IS NOT NULL THEN
    INSERT INTO public.variant_stock (variant_id, location_id, quantity) VALUES (p_variant_id, p_location_id, 0) ON CONFLICT (variant_id, location_id) DO NOTHING;
    SELECT quantity INTO v_before FROM public.variant_stock WHERE variant_id = p_variant_id AND location_id = p_location_id FOR UPDATE;
  ELSE
    INSERT INTO public.product_stock (product_id, location_id, quantity) VALUES (p_product_id, p_location_id, 0) ON CONFLICT (product_id, location_id) DO NOTHING;
    SELECT quantity INTO v_before FROM public.product_stock WHERE product_id = p_product_id AND location_id = p_location_id FOR UPDATE;
  END IF;
  IF v_before + p_change < 0 THEN
    SELECT p.name || COALESCE(', ' || v.variant_name, '') INTO v_name FROM public.products p LEFT JOIN public.product_variants v ON v.id = p_variant_id WHERE p.id = p_product_id;
    RAISE EXCEPTION 'Only % of % in this branch', v_before, v_name;
  END IF;
  IF p_variant_id IS NOT NULL THEN
    UPDATE public.variant_stock SET quantity = v_before + p_change WHERE variant_id = p_variant_id AND location_id = p_location_id;
  ELSE
    UPDATE public.product_stock SET quantity = v_before + p_change WHERE product_id = p_product_id AND location_id = p_location_id;
  END IF;
  INSERT INTO public.stock_movements (product_id, variant_id, location_id, movement_type, quantity, previous_stock, new_stock, reason, cause)
  VALUES (p_product_id, p_variant_id, p_location_id, p_type, p_change, v_before, v_before + p_change, p_reason, p_cause);
END $$;

-- Takes the pieces out of one branch. They reach the other one when somebody there confirms them.
-- p_items: [{"product_id", "variant_id", "quantity"}]. p_arrived: they are there already.
CREATE OR REPLACE FUNCTION public.send_stock(p_from uuid, p_to uuid, p_items jsonb, p_arrived boolean DEFAULT false) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_from text; v_to text; i record; v_pieces integer := 0;
BEGIN
  IF p_from IS NOT DISTINCT FROM p_to THEN RAISE EXCEPTION 'Choose two different branches'; END IF;
  -- Somebody tied to one branch sends from it, or asks for stock from another.
  PERFORM public.check_stock_team(CASE WHEN public.can_access_location(p_from) THEN p_from ELSE p_to END);
  SELECT name INTO v_from FROM public.stock_locations WHERE id = p_from;
  SELECT name INTO v_to FROM public.stock_locations WHERE id = p_to AND is_active;
  IF v_from IS NULL OR v_to IS NULL THEN RAISE EXCEPTION 'This branch is closed'; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Add at least one product'; END IF;

  INSERT INTO public.stock_transfers (from_location_id, to_location_id, sent_by) VALUES (p_from, p_to, auth.uid()) RETURNING id INTO v_id;
  -- The pieces still belong to the shop, so leaving a shelf is no reason for a "sold out" alert.
  PERFORM set_config('dreamnest.moving', 'on', true);
  FOR i IN SELECT x.product_id, x.variant_id, sum(x.quantity)::integer AS quantity, min(x.quantity) AS least
           FROM jsonb_to_recordset(p_items) AS x(product_id uuid, variant_id uuid, quantity integer) GROUP BY 1, 2 ORDER BY 1, 2 LOOP
    IF i.least IS NULL OR i.least < 1 THEN RAISE EXCEPTION 'Check the quantities'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = i.product_id)
      OR (i.variant_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.product_variants WHERE id = i.variant_id AND product_id = i.product_id)) THEN
      RAISE EXCEPTION 'A product no longer exists';
    END IF;
    IF i.variant_id IS NULL AND EXISTS (SELECT 1 FROM public.product_variants WHERE product_id = i.product_id AND is_active) THEN RAISE EXCEPTION 'Choose the size or colour'; END IF;
    PERFORM public.put_stock(i.product_id, i.variant_id, p_from, -i.quantity, 'transfer', 'Sent to ' || v_to);
    INSERT INTO public.stock_transfer_lines (transfer_id, product_id, variant_id, quantity) VALUES (v_id, i.product_id, i.variant_id, i.quantity);
    v_pieces := v_pieces + i.quantity;
  END LOOP;
  PERFORM set_config('dreamnest.moving', 'off', true);

  IF p_arrived THEN
    PERFORM public.receive_stock_move(v_id);
  ELSE
    PERFORM public.notify_staff('stock', v_pieces || CASE WHEN v_pieces = 1 THEN ' piece' ELSE ' pieces' END || ' on the way to ' || v_to,
      'From ' || v_from || '. Confirm them when they arrive.', '/admin/stock', jsonb_build_object('transfer_id', v_id));
  END IF;
  RETURN v_id;
END $$;

-- Confirms what arrived. p_lines: [{"line_id", "quantity"}], empty when everything did.
-- Missing pieces go back to the branch they came from, and with p_lost they are then written off there.
CREATE OR REPLACE FUNCTION public.receive_stock_move(p_transfer_id uuid, p_lines jsonb DEFAULT NULL, p_lost boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.stock_transfers%ROWTYPE; v_from text; v_to text; i record;
BEGIN
  SELECT * INTO t FROM public.stock_transfers WHERE id = p_transfer_id FOR UPDATE;
  PERFORM public.check_stock_team(t.to_location_id);
  IF t.status <> 'on_the_way' THEN RAISE EXCEPTION 'This move was confirmed or cancelled already'; END IF;
  SELECT name INTO v_from FROM public.stock_locations WHERE id = t.from_location_id;
  SELECT name INTO v_to FROM public.stock_locations WHERE id = t.to_location_id;
  FOR i IN SELECT l.*, CASE WHEN p_lines IS NULL THEN l.quantity ELSE x.quantity END AS here
           FROM public.stock_transfer_lines l
           LEFT JOIN jsonb_to_recordset(COALESCE(p_lines, '[]')) AS x(line_id uuid, quantity integer) ON x.line_id = l.id
           WHERE l.transfer_id = p_transfer_id ORDER BY l.product_id, l.variant_id LOOP
    IF i.here IS NULL OR i.here NOT BETWEEN 0 AND i.quantity THEN RAISE EXCEPTION 'Check the numbers that arrived'; END IF;
    PERFORM public.put_stock(i.product_id, i.variant_id, t.to_location_id, i.here, 'transfer', 'Arrived from ' || v_from);
    PERFORM public.put_stock(i.product_id, i.variant_id, t.from_location_id, i.quantity - i.here, 'transfer', 'Did not arrive in ' || v_to);
    IF p_lost THEN
      PERFORM public.put_stock(i.product_id, i.variant_id, t.from_location_id, i.here - i.quantity, 'adjustment', 'On the way to ' || v_to, 'lost');
    END IF;
    UPDATE public.stock_transfer_lines SET arrived_quantity = i.here WHERE id = i.id;
  END LOOP;
  UPDATE public.stock_transfers SET status = 'arrived', closed_by = auth.uid(), closed_at = now() WHERE id = p_transfer_id;
END $$;

-- Calls a move off: everything goes back to the branch it came from.
CREATE OR REPLACE FUNCTION public.cancel_stock_move(p_transfer_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.stock_transfers%ROWTYPE; i record;
BEGIN
  SELECT * INTO t FROM public.stock_transfers WHERE id = p_transfer_id FOR UPDATE;
  PERFORM public.check_stock_team(CASE WHEN public.can_access_location(t.from_location_id) THEN t.from_location_id ELSE t.to_location_id END);
  IF t.status <> 'on_the_way' THEN RAISE EXCEPTION 'This move was confirmed or cancelled already'; END IF;
  FOR i IN SELECT * FROM public.stock_transfer_lines WHERE transfer_id = p_transfer_id ORDER BY product_id, variant_id LOOP
    PERFORM public.put_stock(i.product_id, i.variant_id, t.from_location_id, i.quantity, 'transfer', 'Move cancelled');
  END LOOP;
  UPDATE public.stock_transfers SET status = 'cancelled', closed_by = auth.uid(), closed_at = now() WHERE id = p_transfer_id;
END $$;

-- 4. WHO MAY CALL WHAT, AND ALERTS -------------------------------------------
REVOKE ALL ON FUNCTION public.check_stock_team(uuid), public.put_stock(uuid, uuid, uuid, integer, public.stock_movement_type, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.start_stock_count(uuid, uuid), public.count_stock_line(uuid, uuid, uuid, integer), public.finish_stock_count(uuid), public.cancel_stock_count(uuid),
  public.send_stock(uuid, uuid, jsonb, boolean), public.receive_stock_move(uuid, jsonb, boolean), public.cancel_stock_move(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_stock_count(uuid, uuid), public.count_stock_line(uuid, uuid, uuid, integer), public.finish_stock_count(uuid), public.cancel_stock_count(uuid),
  public.send_stock(uuid, uuid, jsonb, boolean), public.receive_stock_move(uuid, jsonb, boolean), public.cancel_stock_move(uuid) TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_low_stock ON public.products;
CREATE TRIGGER trg_low_stock AFTER UPDATE OF stock_quantity ON public.products
  FOR EACH ROW WHEN (current_setting('dreamnest.moving', true) IS DISTINCT FROM 'on') EXECUTE FUNCTION public.tg_low_stock();
DROP TRIGGER IF EXISTS trg_low_stock ON public.product_variants;
CREATE TRIGGER trg_low_stock AFTER UPDATE OF stock_quantity ON public.product_variants
  FOR EACH ROW WHEN (current_setting('dreamnest.moving', true) IS DISTINCT FROM 'on') EXECUTE FUNCTION public.tg_low_stock();

NOTIFY pgrst, 'reload schema';

-- Shows 1 row. Both should be "true": step 2 is the update of the deliveries, step 3 is this one.
SELECT to_regprocedure('public.receive_delivery(uuid, uuid, jsonb, boolean)') IS NOT NULL AS step_2_ready,
       to_regprocedure('public.finish_stock_count(uuid)') IS NOT NULL AS step_3_ready;
