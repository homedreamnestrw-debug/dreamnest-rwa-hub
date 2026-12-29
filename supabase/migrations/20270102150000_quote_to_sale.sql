-- An accepted quote or proforma, or an invoice written by hand, becomes a sale: the order, its invoice, the stock and the money follow.
BEGIN;

-- Pieces that were sold but are not handed over yet. They are still in the stock, or still have to come in.
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS to_give integer NOT NULL DEFAULT 0;
ALTER TABLE public.order_items DROP CONSTRAINT IF EXISTS order_items_to_give_check;
ALTER TABLE public.order_items ADD CONSTRAINT order_items_to_give_check CHECK (to_give >= 0 AND to_give <= quantity);
CREATE INDEX IF NOT EXISTS order_items_to_give_idx ON public.order_items (order_id) WHERE to_give > 0;

-- The functions that move stock leave those pieces alone. Each text is looked for first, so nothing changes by half.
-- Line ends and spaces at the end of a line can differ from one database to the other, so they are tidied before looking.
DO $$
DECLARE
  c record;
  v_def text;
  v_new text;
  v_missing text := '';
  v_first text;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    (1, 'deduct_stock_on_order_item', 'NEW.quantity', '(NEW.quantity - NEW.to_give)'),
    (2, 'deduct_stock_on_order_item', 'BEGIN', 'IF NEW.to_give = NEW.quantity THEN RETURN NEW; END IF;'),
    (3, 'restore_order_stock', 'SELECT product_id, variant_id, quantity FROM public.order_items WHERE order_id = p_order_id',
      'SELECT product_id, variant_id, quantity - to_give AS quantity FROM public.order_items WHERE order_id = p_order_id AND quantity > to_give'),
    -- Goods that come back: first the pieces that never left.
    (4, 'return_order_items', 'COALESCE(x.damaged, false) AS damaged,', 'COALESCE(x.damaged, false) AS damaged, LEAST(x.quantity, i.to_give) AS never_left,'),
    (5, 'return_order_items', 'v_not_in_stock := v_not_in_stock + l.back;', 'v_not_in_stock := v_not_in_stock + l.back - l.never_left;'),
    (6, 'return_order_items', '''customer_return'', l.variant_id, l.back, NULL', '''customer_return'', l.variant_id, l.back - l.never_left, NULL'),
    (7, 'return_order_items', '''damaged'', l.variant_id, -l.back, NULL', '''damaged'', l.variant_id, l.never_left - l.back, NULL'),
    (8, 'return_order_items', 'SET quantity = quantity - l.back,', 'SET quantity = quantity - l.back, to_give = to_give - l.never_left,'),
    (9, 'return_order_items', 'SET payment_status = ''refunded'', stock_reverted = true, stock_restored_at = now() WHERE id = o.id;',
      E'SET payment_status = ''refunded'', stock_reverted = true, stock_restored_at = now() WHERE id = o.id;\n    UPDATE public.order_items SET to_give = 0 WHERE order_id = o.id;'),
    -- On a sale with VAT on top of the prices, the total is higher than the goods without being a mistake.
    (10, 'return_order_items', '- (o.total - v_debt - v_money)),', '- (o.total - v_debt - v_money) + CASE WHEN public.vat_on_top(o) THEN round(o.tax_amount::numeric * (o.total + v_card - p_amount) / (o.total + v_card)) ELSE 0 END),'),
    (11, 'return_order_items', 'UPDATE public.invoices SET', E'IF public.vat_on_top(o) THEN UPDATE public.orders SET tax_amount = GREATEST(0, total - subtotal - delivery_fee + discount_amount) WHERE id = o.id; END IF;\n  UPDATE public.invoices SET'),
    (12, 'make_order_document', 'CASE WHEN v_tax > 0 THEN ''included'' ELSE ''none'' END', 'CASE WHEN public.vat_on_top(o) THEN ''added'' WHEN v_tax > 0 THEN ''included'' ELSE ''none'' END'),
    -- A document that was sent and then changed waits until it is sent again, so nobody accepts a version they were not told about.
    (13, 'save_document', 'WHEN status IN (''accepted'', ''declined'', ''expired'') THEN ''draft''',
      'WHEN status IN (''accepted'', ''declined'', ''expired'') OR (status IN (''sent'', ''overdue'') AND v_paid = 0 AND (v_before IS DISTINCT FROM v_after OR i.total <> v_total)) THEN ''draft''')
  ) x(n, name, old, new) ORDER BY n LOOP
    SELECT pg_get_functiondef(p.oid) INTO STRICT v_def FROM pg_proc p WHERE p.proname = c.name AND p.pronamespace = 'public'::regnamespace;
    v_def := regexp_replace(v_def, '[ \t\r]+\n', E'\n', 'g');
    CONTINUE WHEN position(c.new IN v_def) > 0;
    -- Part 2 goes right after the first BEGIN of the function, whatever follows it.
    v_new := CASE WHEN c.n = 2 THEN regexp_replace(v_def, '(\n\s*BEGIN)\M', E'\\1\n  ' || c.new, 'i') ELSE replace(v_def, c.old, c.new) END;
    IF v_new = v_def THEN
      v_missing := v_missing || CASE WHEN v_missing = '' THEN '' ELSE ', ' END || c.n || ' (' || c.name || ')';
      v_first := COALESCE(v_first, v_def);
    ELSE
      EXECUTE v_new;
    END IF;
  END LOOP;
  IF v_missing <> '' THEN
    RAISE EXCEPTION 'These parts look different here: %. Nothing was changed. Please send this whole message to Claude.', v_missing USING DETAIL = v_first;
  END IF;
END $$;

-- True when the prices on the order are without VAT and the VAT comes on top.
CREATE OR REPLACE FUNCTION public.vat_on_top(o public.orders) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT o.channel = 'in_store' AND o.tax_amount > 0 AND o.total = o.subtotal - o.discount_amount + o.delivery_fee + o.tax_amount;
$$;

-- p_lines: one line for every product on the document: {item_id, product_id, variant_id, cost, in_shop}.
-- A line without a product is new and is added to the products, hidden from the website.
CREATE OR REPLACE FUNCTION public.make_document_sale(p_id uuid, p_seen timestamptz, p_location uuid, p_lines jsonb, p_give boolean, p_method text, p_reference text, p_due date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  i public.invoices;
  o public.orders;
  l record;
  v_offer boolean;
  v_rate numeric;
  v_tax bigint;
  v_paid bigint;
  v_rest bigint;
  v_invoice uuid;
  v_product uuid;
  v_have integer;
  v_give integer;
  v_left integer := 0;
BEGIN
  -- A day closing of this branch waits for the sale, or the sale for the closing.
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('pos-day:' || p_location::text, 0));
  i := public.document_for_change(p_id);
  IF i.id IS NULL THEN RAISE EXCEPTION 'This document no longer exists'; END IF;
  v_offer := i.document_type IN ('quote', 'proforma');
  -- The answer to the first try got lost: the sale is made already.
  IF i.order_id IS NOT NULL THEN
    RETURN (SELECT jsonb_build_object('order_id', d.id, 'order_number', d.order_number,
        'invoice_id', (SELECT v.id FROM public.invoices v WHERE v.order_id = d.id AND v.document_type = 'invoice' ORDER BY v.created_at LIMIT 1),
        'to_give', (SELECT COALESCE(sum(x.to_give), 0) FROM public.order_items x WHERE x.order_id = d.id)) FROM public.orders d WHERE d.id = i.order_id);
  END IF;
  IF i.document_type = 'receipt' OR i.status IN ('cancelled', 'declined') THEN RAISE EXCEPTION '% cannot become a sale', i.document_number; END IF;
  IF i.updated_at IS DISTINCT FROM p_seen THEN RAISE EXCEPTION 'Somebody else changed this document. Please open it again.'; END IF;
  IF p_location IS NULL OR NOT public.can_access_location(p_location) OR NOT EXISTS (SELECT 1 FROM public.stock_locations WHERE id = p_location AND is_active) THEN
    RAISE EXCEPTION 'Choose the branch that sells' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE(sum(amount), 0) INTO v_paid FROM public.invoice_payments WHERE invoice_id = i.id AND removed_at IS NULL;
  v_rest := i.total - v_paid;
  -- That money is in the till of the branch that received it.
  IF EXISTS (SELECT 1 FROM public.invoice_payments WHERE invoice_id = i.id AND removed_at IS NULL AND location_id IS NOT NULL AND location_id <> p_location) THEN
    RAISE EXCEPTION 'The payment on % was received at another branch, so that branch has to sell. Move the stock there first if needed.', i.document_number;
  END IF;
  IF v_rest > 0 AND p_method IS NOT NULL AND p_method NOT IN ('cash', 'mtn_momo', 'airtel_money', 'card', 'bank_transfer') THEN RAISE EXCEPTION 'Choose how the customer paid'; END IF;
  IF v_rest > 0 AND p_method IS NULL THEN
    PERFORM public.check_credit_due(p_due);
    IF i.customer_id IS NULL AND (NULLIF(btrim(i.client_name), '') IS NULL OR NULLIF(btrim(i.client_phone), '') IS NULL) THEN
      RAISE EXCEPTION 'Write the name and phone number of the customer on the document first, so you know who has to pay';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.invoice_items WHERE invoice_id = i.id) THEN RAISE EXCEPTION 'There are no products on %', i.document_number; END IF;
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR (SELECT count(*) <> count(DISTINCT item_id) FROM jsonb_to_recordset(p_lines) x(item_id uuid))
    OR EXISTS (SELECT 1 FROM public.invoice_items t
      FULL JOIN (SELECT * FROM jsonb_to_recordset(p_lines) x(item_id uuid)) x ON x.item_id = t.id
      WHERE COALESCE(t.invoice_id, i.id) = i.id AND (t.id IS NULL OR x.item_id IS NULL)) THEN
    RAISE EXCEPTION 'The products on this document changed. Please open it again.';
  END IF;

  -- Prices with VAT in them, or without VAT: the total stays and the VAT in it is shown.
  v_rate := CASE WHEN i.vat_mode = 'none' THEN COALESCE((SELECT vat_percentage FROM public.business_settings LIMIT 1), 0) ELSE i.tax_rate END;
  v_tax := CASE WHEN i.vat_mode = 'none' THEN public.document_vat(i.total, 'included', v_rate) ELSE i.tax_amount END;
  INSERT INTO public.orders (customer_id, guest_name, guest_phone, guest_email, shipping_address, channel, delivery_method, status, payment_status, payment_method,
      subtotal, discount_amount, delivery_fee, tax_amount, total, notes, location_id, served_by, credit_due)
    VALUES (i.customer_id, i.client_name, i.client_phone, i.client_email, i.client_address, 'in_store', CASE WHEN i.delivery_fee > 0 THEN 'ship' ELSE 'pickup' END::public.delivery_method,
      CASE WHEN i.total = 0 OR (v_paid = 0 AND p_method IS NOT NULL) THEN 'delivered' ELSE 'pending' END::public.order_status,
      CASE WHEN i.total = 0 OR (v_paid = 0 AND p_method IS NOT NULL) THEN 'paid' ELSE 'unpaid' END::public.payment_status,
      COALESCE(CASE WHEN v_rest > 0 THEN p_method END, (SELECT payment_method FROM public.invoice_payments WHERE invoice_id = i.id AND removed_at IS NULL ORDER BY amount DESC LIMIT 1))::public.payment_method,
      i.subtotal, i.discount, i.delivery_fee, v_tax, i.total, 'From ' || i.document_number, p_location, auth.uid(), CASE WHEN v_rest > 0 AND p_method IS NULL THEN p_due END)
    RETURNING * INTO o;

  -- In the same order as other sales take them, so two sales never wait for each other.
  FOR l IN SELECT t.*, x.product_id AS chosen, x.variant_id AS chosen_variant, x.cost, x.in_shop
      FROM public.invoice_items t JOIN jsonb_to_recordset(p_lines) x(item_id uuid, product_id uuid, variant_id uuid, cost bigint, in_shop integer) ON x.item_id = t.id
     WHERE t.invoice_id = i.id ORDER BY x.product_id, x.variant_id, t.created_at, t.id LOOP
    v_product := l.chosen;
    IF v_product IS NULL THEN
      IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'stock_manager')) THEN
        RAISE EXCEPTION '"%" is not in the products yet. Choose the product it is, or ask an admin to make this sale.', l.description USING ERRCODE = '42501';
      END IF;
      IF COALESCE(l.cost, 0) < 0 OR COALESCE(l.in_shop, 0) < 0 THEN RAISE EXCEPTION 'The cost and the quantity cannot be below 0'; END IF;
      -- Each name is added once.
      PERFORM pg_advisory_xact_lock(hashtextextended('new-product:' || lower(btrim(l.description)), 0));
      SELECT p.id INTO v_product FROM public.products p WHERE lower(btrim(p.name)) = lower(btrim(left(l.description, 200)))
        AND NOT EXISTS (SELECT 1 FROM public.product_variants a WHERE a.product_id = p.id AND a.is_active) ORDER BY p.is_active DESC, p.created_at LIMIT 1;
      IF v_product IS NULL THEN
        v_product := gen_random_uuid();
        INSERT INTO public.products (id, name, slug, price, cost_price, is_active, is_online)
          VALUES (v_product, btrim(left(l.description, 200)),
            left(COALESCE(NULLIF(btrim(regexp_replace(lower(l.description), '[^a-z0-9]+', '-', 'g'), '-'), ''), 'product'), 60) || '-' || left(v_product::text, 8), l.unit_price, COALESCE(l.cost, 0), true, false);
      END IF;
      IF COALESCE(l.in_shop, 0) > 0 THEN PERFORM public.change_stock(v_product, p_location, 'delivery', NULL, l.in_shop, NULL, 'Added with ' || i.document_number); END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM public.products WHERE id = v_product) THEN
      RAISE EXCEPTION '"%" is no longer in the products. Please open the document again.', l.description;
    ELSIF l.chosen_variant IS NULL AND EXISTS (SELECT 1 FROM public.product_variants WHERE product_id = v_product AND is_active) THEN
      RAISE EXCEPTION 'Choose the size or colour of "%"', l.description;
    ELSIF l.chosen_variant IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.product_variants WHERE id = l.chosen_variant AND product_id = v_product) THEN
      RAISE EXCEPTION 'The size or colour of "%" no longer exists', l.description;
    END IF;

    -- What is here goes with the customer. What is missing is handed over later and never stops the sale.
    v_give := 0;
    IF p_give THEN
      IF l.chosen_variant IS NOT NULL THEN SELECT quantity INTO v_have FROM public.variant_stock WHERE variant_id = l.chosen_variant AND location_id = p_location FOR UPDATE;
      ELSE SELECT quantity INTO v_have FROM public.product_stock WHERE product_id = v_product AND location_id = p_location FOR UPDATE; END IF;
      v_give := LEAST(l.quantity, GREATEST(0, COALESCE(v_have, 0)));
    END IF;
    v_left := v_left + l.quantity - v_give;
    INSERT INTO public.order_items (order_id, product_id, variant_id, quantity, to_give, unit_price, total, created_at)
      VALUES (o.id, v_product, l.chosen_variant, l.quantity, l.quantity - v_give, l.unit_price, l.total, l.created_at);
    UPDATE public.invoice_items SET product_id = v_product, variant_id = l.chosen_variant WHERE id = l.id;
  END LOOP;

  -- Money received before the sale moves to it with its own day, so no day counts it twice.
  IF v_paid = 0 AND v_rest > 0 AND p_method IS NOT NULL THEN
    INSERT INTO public.pos_sale_payments (order_id, location_id, payment_method, amount, reference, received_by)
      VALUES (o.id, p_location, p_method::public.payment_method, v_rest, NULLIF(btrim(p_reference), ''), auth.uid());
  ELSIF v_paid > 0 THEN
    INSERT INTO public.credit_payments (order_id, amount, payment_method, reference, note, received_by, batch_id, created_at)
      SELECT o.id, amount, payment_method::public.payment_method, reference, 'Received on ' || i.document_number, received_by, gen_random_uuid(), created_at
        FROM public.invoice_payments WHERE invoice_id = i.id AND removed_at IS NULL ORDER BY created_at;
    UPDATE public.invoice_payments SET removed_at = now(), removed_by = auth.uid(), remove_reason = 'Moved to sale #' || o.order_number WHERE invoice_id = i.id AND removed_at IS NULL;
    IF v_rest > 0 AND p_method IS NOT NULL THEN
      INSERT INTO public.credit_payments (order_id, amount, payment_method, reference, received_by, batch_id, created_at)
        VALUES (o.id, v_rest, p_method::public.payment_method, NULLIF(btrim(p_reference), ''), auth.uid(), gen_random_uuid(), clock_timestamp());
    END IF;
  END IF;
  SELECT * INTO o FROM public.orders WHERE id = o.id;

  -- The invoice says what the customer accepted, word for word.
  IF v_offer THEN
    UPDATE public.invoices SET order_id = o.id, status = 'accepted', paid_at = NULL WHERE id = i.id;
    INSERT INTO public.invoices (document_number, document_type, customer_id, subtotal, discount, delivery_fee, total, client_name, client_phone, client_email, client_address, client_tin, notes, private_note, created_by)
      VALUES ('AUTO', 'invoice', i.customer_id, i.subtotal, i.discount, i.delivery_fee, i.total, i.client_name, i.client_phone, i.client_email, i.client_address, i.client_tin, i.notes, i.private_note, auth.uid())
      RETURNING id INTO v_invoice;
    INSERT INTO public.invoice_items (invoice_id, description, quantity, unit_price, total, product_id, variant_id, created_at)
      SELECT v_invoice, description, quantity, unit_price, total, product_id, variant_id, created_at FROM public.invoice_items WHERE invoice_id = i.id;
  ELSE
    v_invoice := i.id;
  END IF;
  UPDATE public.invoices SET order_id = o.id, location_id = p_location, tax_rate = v_rate, tax_amount = v_tax, deposit = 0,
    vat_mode = CASE WHEN i.vat_mode = 'added' THEN 'added' WHEN v_tax > 0 THEN 'included' ELSE 'none' END,
    due_date = CASE WHEN o.payment_status <> 'paid' THEN p_due END,
    status = CASE WHEN o.payment_status = 'paid' THEN 'paid' ELSE 'sent' END::public.document_status,
    paid_at = CASE WHEN o.payment_status = 'paid' THEN COALESCE(i.paid_at, now()) END
   WHERE id = v_invoice;
  UPDATE public.contacts SET tin = i.client_tin WHERE phone = i.client_phone AND NULLIF(btrim(i.client_tin), '') IS NOT NULL;
  PERFORM public.notify_staff('order', 'New sale #' || o.order_number || ' from ' || i.document_number,
    to_char(o.total, 'FM999,999,999,999') || ' RWF' || COALESCE(', ' || i.client_name, '') || CASE WHEN v_left > 0 THEN '. ' || v_left || ' to hand over later' ELSE '' END,
    '/admin/orders', jsonb_build_object('order_id', o.id, 'order_number', o.order_number));
  RETURN jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'invoice_id', v_invoice, 'to_give', v_left);
END $$;

-- p_lines: {item_id, quantity, was}. `was` is what the person saw as still to hand over, so a second press takes nothing twice.
-- p_arrived: the pieces that are not in the stock came in just now.
CREATE OR REPLACE FUNCTION public.hand_over_goods(p_order uuid, p_lines jsonb, p_arrived boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  o public.orders;
  l record;
  v_loc uuid;
  v_have integer;
  v_names text := '';
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN RAISE EXCEPTION 'You cannot hand goods over' USING ERRCODE = '42501'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR NOT public.can_access_location(o.location_id) THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF o.status = 'cancelled' OR o.payment_status = 'refunded' THEN RAISE EXCEPTION 'Order #% was cancelled or returned', o.order_number; END IF;
  IF p_arrived AND NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'stock_manager')) THEN RAISE EXCEPTION 'Only an admin or stock manager can add new stock' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) = 0 THEN RAISE EXCEPTION 'Choose what you hand over'; END IF;
  IF (SELECT count(*) <> count(DISTINCT x.item_id) OR count(*) <> count(t.id) OR bool_or(x.was IS DISTINCT FROM t.to_give)
      FROM jsonb_to_recordset(p_lines) x(item_id uuid, was integer) LEFT JOIN public.order_items t ON t.id = x.item_id AND t.order_id = o.id) THEN
    RAISE EXCEPTION 'Order #% changed just now. Please open it again.', o.order_number;
  END IF;
  v_loc := COALESCE(o.location_id, public.default_location_id());
  FOR l IN SELECT t.*, x.quantity AS now_given, COALESCE(p.name, 'Deleted product') || COALESCE(', ' || v.variant_name, '') AS name, p.id AS known
      FROM jsonb_to_recordset(p_lines) x(item_id uuid, quantity integer) JOIN public.order_items t ON t.id = x.item_id
      LEFT JOIN public.products p ON p.id = t.product_id LEFT JOIN public.product_variants v ON v.id = t.variant_id ORDER BY t.product_id, t.variant_id, t.id LOOP
    IF l.now_given IS NULL OR l.now_given <= 0 OR l.now_given > l.to_give THEN RAISE EXCEPTION 'Only % of % still to hand over', l.to_give, l.name; END IF;
    IF l.known IS NOT NULL THEN
      IF l.variant_id IS NOT NULL THEN SELECT quantity INTO v_have FROM public.variant_stock WHERE variant_id = l.variant_id AND location_id = v_loc FOR UPDATE;
      ELSE SELECT quantity INTO v_have FROM public.product_stock WHERE product_id = l.product_id AND location_id = v_loc FOR UPDATE; END IF;
      v_have := COALESCE(v_have, 0);
      IF v_have < l.now_given THEN
        IF NOT p_arrived THEN RAISE EXCEPTION 'Only % of % in stock here', v_have, l.name; END IF;
        v_have := public.change_stock(l.product_id, v_loc, 'delivery', l.variant_id, l.now_given - v_have, NULL, 'Came in for sale #' || o.order_number);
      END IF;
      IF l.variant_id IS NOT NULL THEN UPDATE public.variant_stock SET quantity = v_have - l.now_given WHERE variant_id = l.variant_id AND location_id = v_loc;
      ELSE UPDATE public.product_stock SET quantity = v_have - l.now_given WHERE product_id = l.product_id AND location_id = v_loc; END IF;
      INSERT INTO public.stock_movements (product_id, variant_id, location_id, movement_type, quantity, previous_stock, new_stock, reason)
        VALUES (l.product_id, l.variant_id, v_loc, 'sale', l.now_given, v_have, v_have - l.now_given, 'Sale, order #' || o.order_number);
    END IF;
    UPDATE public.order_items SET to_give = to_give - l.now_given WHERE id = l.id;
    v_names := v_names || CASE WHEN v_names = '' THEN '' ELSE ', ' END || l.now_given || ' × ' || l.name;
  END LOOP;
  INSERT INTO public.order_events (order_id, kind, note) VALUES (o.id, 'handed_over', v_names);
  RETURN (SELECT COALESCE(sum(to_give), 0) FROM public.order_items WHERE order_id = o.id);
END $$;

REVOKE ALL ON FUNCTION public.make_document_sale(uuid, timestamptz, uuid, jsonb, boolean, text, text, date), public.hand_over_goods(uuid, jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.make_document_sale(uuid, timestamptz, uuid, jsonb, boolean, text, text, date), public.hand_over_goods(uuid, jsonb, boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'order_items' AND column_name = 'to_give')
  AND to_regprocedure('public.make_document_sale(uuid,timestamptz,uuid,jsonb,boolean,text,text,date)') IS NOT NULL
  AND pg_get_functiondef('public.restore_order_stock(uuid,text)'::regprocedure) LIKE '%to_give%' AS ready;
