-- Orders, step 3: goods that come back, and the money given back for them.
-- Needs 20270101120000_order_messages.sql. Safe to run more than once.
BEGIN;

-- One row for each time goods of an order came back. `amount` is what the customer got for them: `debt` was taken
-- off what they still owed, `money` was given back, and `card` went back on their eGift Card.
CREATE TABLE IF NOT EXISTS public.order_returns (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  location_id uuid REFERENCES public.stock_locations(id),
  amount bigint NOT NULL CHECK (amount >= 0),
  debt bigint NOT NULL CHECK (debt >= 0),
  money bigint NOT NULL CHECK (money >= 0),
  card bigint NOT NULL CHECK (card >= 0),
  method text,
  reference text CHECK (char_length(reference) <= 100),
  reason text NOT NULL CHECK (char_length(reason) <= 300),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (amount = debt + money + card),
  CHECK (money = 0 OR method IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_order_returns_order ON public.order_returns(order_id);
CREATE INDEX IF NOT EXISTS idx_order_returns_day ON public.order_returns(location_id, created_at);
CREATE TABLE IF NOT EXISTS public.order_return_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id uuid NOT NULL REFERENCES public.order_returns(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  name text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  damaged boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS idx_order_return_items_return ON public.order_return_items(return_id);

-- Written by return_order_items only.
ALTER TABLE public.order_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_return_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_returns, public.order_return_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_returns, public.order_return_items TO authenticated;
GRANT ALL ON public.order_returns, public.order_return_items TO service_role;
DROP POLICY IF EXISTS "Team reads returns of its branch" ON public.order_returns;
CREATE POLICY "Team reads returns of its branch" ON public.order_returns FOR SELECT TO authenticated
  USING ((public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'staff'))
    AND public.can_access_location(location_id));
DROP POLICY IF EXISTS "Team reads returned items of its branch" ON public.order_return_items;
CREATE POLICY "Team reads returned items of its branch" ON public.order_return_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.order_returns r WHERE r.id = return_id));

-- Takes goods back. The order keeps what the customer kept, so sales, profit, credit and the till all follow it.
-- When everything comes back and is paid back, the order stays as it was and is marked refunded.
-- p_lines: [{item_id, quantity, damaged}]. p_amount: what the customer gets for them, at most what they paid for them.
-- p_money: the part the page says is given back in money, so nobody hands over an amount that changed meanwhile.
-- p_id is made by the page, so pressing Save twice takes the goods back once.
CREATE OR REPLACE FUNCTION public.return_order_items(p_id uuid, p_order uuid, p_lines jsonb, p_amount bigint, p_money bigint,
  p_method text, p_reason text, p_reference text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders%ROWTYPE;
  l record;
  r record;
  v_reason text := btrim(COALESCE(p_reason, ''));
  v_location uuid;
  v_card bigint;       -- paid with an eGift Card
  v_owed bigint := 0;
  v_worth bigint;      -- what the customer pays for the goods, without delivery
  v_list numeric;      -- the same goods at the prices on the lines
  v_part numeric := 0;
  v_value bigint;
  v_all boolean;
  v_goods bigint;
  v_fee bigint;
  v_debt bigint;
  v_money bigint;
  v_to_card bigint;
  v_left bigint;
  v_cut bigint;
  v_gone bigint := 0;
  v_names text := '';
  v_not_in_stock integer := 0;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an admin can take goods back' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL THEN RAISE EXCEPTION 'Please reload the page'; END IF;
  IF char_length(v_reason) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'Write why the goods come back'; END IF;
  SELECT location_id INTO v_location FROM public.orders WHERE id = p_order;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  -- A day closing of this branch waits for the return, or the return for the closing.
  IF v_location IS NOT NULL THEN PERFORM pg_advisory_xact_lock_shared(hashtextextended('pos-day:' || v_location::text, 0)); END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  SELECT * INTO r FROM public.order_returns WHERE id = p_id;
  IF FOUND THEN
    IF r.order_id <> p_order THEN RAISE EXCEPTION 'Please reload the page'; END IF;
    RETURN jsonb_build_object('repeated', true, 'money', r.money, 'card', r.card, 'debt', r.debt, 'not_in_stock', 0);
  END IF;
  IF o.location_id IS DISTINCT FROM v_location THEN RAISE EXCEPTION 'Order #% changed just now. Please try again.', o.order_number; END IF;
  v_location := COALESCE(v_location, public.default_location_id());
  IF o.status = 'cancelled' OR o.payment_status = 'refunded' THEN RAISE EXCEPTION 'Order #% was already cancelled or returned', o.order_number; END IF;
  IF o.channel = 'online' AND NOT (o.payment_approved AND o.status IN ('shipped', 'delivered')) THEN
    RAISE EXCEPTION 'Order #% has not left the shop yet. Cancel it instead.', o.order_number;
  END IF;

  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) = 0 THEN RAISE EXCEPTION 'Choose what comes back'; END IF;
  PERFORM 1 FROM public.order_items WHERE order_id = o.id ORDER BY id FOR UPDATE;
  IF (SELECT count(*) <> count(DISTINCT x.item_id) OR count(*) <> count(i.id) OR bool_or(x.quantity IS NULL OR x.quantity <= 0 OR x.quantity > i.quantity)
      FROM jsonb_to_recordset(p_lines) x(item_id uuid, quantity integer, damaged boolean)
      LEFT JOIN public.order_items i ON i.id = x.item_id AND i.order_id = o.id) THEN
    RAISE EXCEPTION 'More comes back than is on order #%. Please open it again.', o.order_number;
  END IF;

  -- What these goods were worth to the customer. A discount on the whole sale is shared over its goods.
  SELECT COALESCE(sum(amount_used), 0) INTO v_card FROM public.voucher_redemptions WHERE order_id = o.id AND returned_at IS NULL;
  v_worth := o.total + v_card - o.delivery_fee;
  SELECT COALESCE(sum(i.total), 0), COALESCE(sum(i.total::numeric * x.quantity / NULLIF(i.quantity, 0)), 0),
         bool_and(i.quantity = COALESCE(x.quantity, 0))
    INTO v_list, v_part, v_all
    FROM public.order_items i LEFT JOIN jsonb_to_recordset(p_lines) x(item_id uuid, quantity integer) ON x.item_id = i.id
   WHERE i.order_id = o.id;
  v_value := CASE WHEN v_all THEN v_worth WHEN v_list > 0 THEN round(v_worth * v_part / v_list) ELSE 0 END;
  IF p_amount IS NULL OR p_amount < 0 OR p_amount > v_value + (CASE WHEN v_all THEN o.delivery_fee ELSE 0 END) THEN
    RAISE EXCEPTION 'The customer can get at most % RWF for this', to_char(v_value + CASE WHEN v_all THEN o.delivery_fee ELSE 0 END, 'FM999,999,999,990');
  END IF;

  -- First off what they still owe, then money they paid, then their eGift Card.
  IF o.payment_status IN ('unpaid', 'partial') THEN
    v_owed := GREATEST(0, o.total - COALESCE((SELECT sum(amount) FROM public.credit_payments WHERE order_id = o.id), 0));
  END IF;
  v_debt := LEAST(p_amount, v_owed);
  v_money := LEAST(p_amount - v_debt, o.total - v_owed);
  v_to_card := p_amount - v_debt - v_money;
  IF v_money IS DISTINCT FROM p_money THEN RAISE EXCEPTION 'Order #% changed just now. Please open it again.', o.order_number; END IF;
  IF v_money > 0 AND (p_method IS NULL OR p_method NOT IN ('cash', 'mtn_momo', 'airtel_money', 'card', 'bank_transfer')) THEN
    RAISE EXCEPTION 'Choose how the money is given back';
  END IF;

  INSERT INTO public.order_returns (id, order_id, location_id, amount, debt, money, card, method, reference, reason)
    VALUES (p_id, o.id, v_location, p_amount, v_debt, v_money, v_to_card, CASE WHEN v_money > 0 THEN p_method END,
      CASE WHEN v_money > 0 THEN NULLIF(btrim(p_reference), '') END, v_reason);

  v_goods := LEAST(p_amount, v_value);
  v_fee := p_amount - v_goods;
  FOR l IN SELECT i.*, x.quantity AS back, COALESCE(x.damaged, false) AS damaged,
      COALESCE(p.name, 'Deleted product') || COALESCE(', ' || v.variant_name, '') AS name,
      p.id IS NOT NULL AND (i.variant_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM public.product_variants a WHERE a.product_id = p.id AND a.is_active)) AS counted
    FROM jsonb_to_recordset(p_lines) x(item_id uuid, quantity integer, damaged boolean)
    JOIN public.order_items i ON i.id = x.item_id
    LEFT JOIN public.products p ON p.id = i.product_id LEFT JOIN public.product_variants v ON v.id = i.variant_id
    ORDER BY i.product_id, i.variant_id, i.id
  LOOP
    INSERT INTO public.order_return_items (return_id, product_id, variant_id, name, quantity, damaged)
      VALUES (p_id, l.product_id, l.variant_id, l.name, l.back, l.damaged);
    v_names := v_names || CASE WHEN v_names = '' THEN '' ELSE ', ' END || l.back || ' × ' || l.name || CASE WHEN l.damaged THEN ' (damaged)' ELSE '' END;
    -- Damaged goods are written off at once, so both the return and the damage are in the stock history.
    IF NOT l.counted THEN
      v_not_in_stock := v_not_in_stock + l.back;
    ELSE
      PERFORM public.change_stock(l.product_id, v_location, 'customer_return', l.variant_id, l.back, NULL, 'Order #' || o.order_number || ': ' || v_reason);
      IF l.damaged THEN
        PERFORM public.change_stock(l.product_id, v_location, 'damaged', l.variant_id, -l.back, NULL, 'Came back damaged, order #' || o.order_number);
      END IF;
    END IF;
    IF NOT (v_all AND p_amount = o.total + v_card) THEN
      -- What the shop keeps of the price stays on the line.
      v_cut := CASE WHEN v_value > 0 THEN round(l.total::numeric * l.back / l.quantity * v_goods / v_value) ELSE 0 END;
      v_gone := v_gone + v_cut;
      IF l.back = l.quantity AND v_cut >= l.total THEN
        DELETE FROM public.order_items WHERE id = l.id;
      ELSE
        UPDATE public.order_items SET quantity = quantity - l.back, total = total - v_cut,
          discount = discount - round(discount::numeric * l.back / l.quantity) WHERE id = l.id;
      END IF;
    END IF;
  END LOOP;

  IF v_all AND p_amount = o.total + v_card THEN
    -- The trigger on orders gives the eGift Card its money back.
    UPDATE public.orders SET payment_status = 'refunded', stock_reverted = true, stock_restored_at = now() WHERE id = o.id;
  ELSE
    v_left := v_to_card;
    FOR r IN SELECT id, voucher_id, amount_used FROM public.voucher_redemptions WHERE order_id = o.id AND returned_at IS NULL ORDER BY voucher_id FOR UPDATE LOOP
      EXIT WHEN v_left = 0;
      v_cut := LEAST(v_left, r.amount_used);
      UPDATE public.voucher_redemptions SET amount_used = amount_used - v_cut WHERE id = r.id;
      UPDATE public.gift_vouchers SET balance = LEAST(amount, balance + v_cut),
        status = CASE WHEN status = 'redeemed' THEN 'active' ELSE status END WHERE id = r.voucher_id;
      v_left := v_left - v_cut;
    END LOOP;
    UPDATE public.orders SET
      total = o.total - v_debt - v_money,
      subtotal = GREATEST(0, o.subtotal - v_gone),
      delivery_fee = o.delivery_fee - v_fee,
      discount_amount = GREATEST(0, GREATEST(0, o.subtotal - v_gone) + o.delivery_fee - v_fee - (o.total - v_debt - v_money)),
      tax_amount = CASE WHEN o.total + v_card > 0 THEN round(o.tax_amount::numeric * (o.total + v_card - p_amount) / (o.total + v_card)) ELSE 0 END,
      payment_status = CASE WHEN o.payment_status IN ('unpaid', 'partial') AND v_debt = v_owed THEN 'paid' ELSE o.payment_status END,
      status = CASE WHEN o.channel = 'in_store' AND o.status = 'pending' AND v_debt = v_owed THEN 'delivered' ELSE o.status END
    WHERE id = o.id;
  END IF;

  -- The receipt stays as it was given, with the return written on it.
  UPDATE public.invoices SET
    notes = COALESCE(notes || E'\n\n', '') || 'Returned ' || to_char(now() AT TIME ZONE 'Africa/Kigali', 'DD Mon YYYY') || ': ' || v_names
      || CASE WHEN p_amount > 0 THEN '. Value ' || to_char(p_amount, 'FM999,999,999,990') || ' RWF' ELSE '' END,
    status = CASE WHEN status = 'sent' AND v_debt = v_owed THEN 'paid' ELSE status END,
    paid_at = CASE WHEN status = 'sent' AND v_debt = v_owed THEN now() ELSE paid_at END
   WHERE order_id = o.id AND document_type IN ('receipt', 'invoice') AND status <> 'cancelled';

  INSERT INTO public.order_events (order_id, kind, note) VALUES (o.id, 'returned', v_names || '. ' || v_reason || '. '
    || CASE WHEN p_amount = 0 THEN 'No money given back' ELSE concat_ws(', ',
      CASE WHEN v_money > 0 THEN to_char(v_money, 'FM999,999,999,990') || ' RWF given back' END,
      CASE WHEN v_debt > 0 THEN to_char(v_debt, 'FM999,999,999,990') || ' RWF less to pay' END,
      CASE WHEN v_to_card > 0 THEN to_char(v_to_card, 'FM999,999,999,990') || ' RWF back on the eGift Card' END) END);
  RETURN jsonb_build_object('repeated', false, 'money', v_money, 'card', v_to_card, 'debt', v_debt, 'not_in_stock', v_not_in_stock);
END $$;
REVOKE ALL ON FUNCTION public.return_order_items(uuid, uuid, jsonb, bigint, bigint, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.return_order_items(uuid, uuid, jsonb, bigint, bigint, text, text, text) TO authenticated;

-- The day at the till, now with the money given back for returned goods.
CREATE OR REPLACE FUNCTION public.pos_day_summary(p_location uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_from timestamptz;
  v_to timestamptz := clock_timestamp();
  v_opening bigint;
  v_sales jsonb;
  v_credit jsonb;
  v_refunds jsonb;
  v_returns jsonb;
  v_egift jsonb;
  v_egift_count integer;
  v_count integer;
  v_total bigint;
  v_owed bigint;
  v_spent bigint;
  v_spent_count integer;
  v_lines jsonb;
  v_admin boolean := public.has_role(auth.uid(), 'admin');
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
    SELECT y.m, sum(y.a) AS a FROM (
    SELECT x.m, x.a FROM (
      SELECT p.order_id, p.payment_method::text AS m, p.amount AS a, p.created_at FROM public.pos_sale_payments p
      UNION ALL
      SELECT c.order_id, c.payment_method::text, c.amount, c.created_at FROM public.credit_payments c
      UNION ALL
      -- What was already given back for returned goods left the drawer then.
      SELECT b.order_id, b.method, -b.money, b.created_at FROM public.order_returns b WHERE b.money > 0
    ) x JOIN public.orders o ON o.id = x.order_id
     WHERE o.location_id = p_location AND o.status = 'cancelled'
       AND o.cancelled_at > v_from AND o.cancelled_at <= v_to AND x.created_at <= v_from
    UNION ALL
    SELECT g.payment_method, g.amount FROM public.gift_vouchers g
     WHERE g.sold_location_id = p_location AND g.status = 'cancelled'
       AND g.refused_at > v_from AND g.refused_at <= v_to AND g.payment_approved_at <= v_from
    ) y GROUP BY y.m) s;
  -- Money given back for goods that came back.
  SELECT COALESCE(jsonb_object_agg(m, a), '{}') INTO v_returns FROM (
    SELECT b.method AS m, sum(b.money) AS a FROM public.order_returns b JOIN public.orders o ON o.id = b.order_id
     WHERE b.location_id = p_location AND b.money > 0 AND b.created_at > v_from AND b.created_at <= v_to AND o.status <> 'cancelled'
     GROUP BY 1) s;
  -- eGift Cards sold at this counter. A card that was cancelled again before the closing leaves nothing in the drawer.
  SELECT COALESCE(jsonb_object_agg(m, a), '{}'), COALESCE(sum(n), 0) INTO v_egift, v_egift_count FROM (
    SELECT g.payment_method AS m, sum(g.amount) AS a, count(*) AS n FROM public.gift_vouchers g
     WHERE g.sold_location_id = p_location AND g.status <> 'cancelled'
       AND g.payment_approved_at > v_from AND g.payment_approved_at <= v_to
     GROUP BY 1) s;
  SELECT count(*), COALESCE(sum(o.total), 0),
         COALESCE(sum(CASE WHEN o.payment_status IN ('unpaid', 'partial') THEN o.total
           - COALESCE((SELECT sum(c.amount) FROM public.credit_payments c WHERE c.order_id = o.id), 0) ELSE 0 END), 0)
    INTO v_count, v_total, v_owed
    FROM public.orders o
   WHERE o.location_id = p_location AND o.channel = 'in_store' AND o.status <> 'cancelled'
     AND o.created_at > v_from AND o.created_at <= v_to;

  -- The closing needs the total. Only an admin gets the expenses that others added.
  SELECT count(*), COALESCE(sum(e.amount), 0),
         COALESCE(jsonb_agg(jsonb_build_object('id', e.id, 'amount', e.amount, 'what', COALESCE(e.description, e.category), 'at', e.created_at,
           'by', CASE WHEN e.created_by IS DISTINCT FROM auth.uid() THEN (SELECT full_name FROM public.profiles WHERE user_id = e.created_by LIMIT 1) END)
           ORDER BY e.created_at, e.id) FILTER (WHERE v_admin OR e.created_by = auth.uid()), '[]')
    INTO v_spent_count, v_spent, v_lines
    FROM public.expenses e WHERE e.location_id = p_location AND e.from_drawer AND e.closing_id IS NULL;

  RETURN jsonb_build_object('expenses', v_lines, 'expenses_total', v_spent, 'expenses_count', v_spent_count,
    'period_start', v_from, 'period_end', v_to, 'opening_cash', COALESCE(v_opening, 0),
    'sales_count', v_count, 'sales_total', v_total, 'still_owed', v_owed,
    'sales', v_sales, 'credit_payments', v_credit, 'refunds', v_refunds, 'returns', v_returns, 'egift', v_egift, 'egift_count', v_egift_count,
    'cash_in', COALESCE((v_sales->>'cash')::bigint, 0) + COALESCE((v_credit->>'cash')::bigint, 0)
      + COALESCE((v_egift->>'cash')::bigint, 0)
      - COALESCE((v_refunds->>'cash')::bigint, 0) - COALESCE((v_returns->>'cash')::bigint, 0));
END;
$function$;

-- A payment stays when a part of it was already given back.
CREATE OR REPLACE FUNCTION public.remove_credit_payment(p_payment uuid, p_reason text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  p public.credit_payments;
  v_total bigint;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an admin can remove a payment' USING ERRCODE = '42501';
  END IF;
  IF char_length(btrim(COALESCE(p_reason, ''))) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'Write why the payment is removed'; END IF;
  SELECT * INTO p FROM public.credit_payments WHERE id = p_payment;
  IF NOT FOUND THEN RAISE EXCEPTION 'This payment is already gone'; END IF;
  PERFORM 1 FROM public.orders WHERE id IN (SELECT order_id FROM public.credit_payments WHERE id = p.id OR batch_id = p.batch_id)
    ORDER BY created_at, id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.orders o JOIN public.credit_payments c ON c.order_id = o.id
      WHERE (c.id = p.id OR c.batch_id = p.batch_id) AND (o.status = 'cancelled' OR o.payment_status = 'refunded')) THEN
    RAISE EXCEPTION 'A sale of this payment was cancelled or refunded, so the payment stays in the books';
  END IF;
  IF EXISTS (SELECT 1 FROM public.order_returns b JOIN public.credit_payments c ON c.order_id = b.order_id
      WHERE (c.id = p.id OR c.batch_id = p.batch_id) AND b.money > 0) THEN
    RAISE EXCEPTION 'Money was already given back on a sale of this payment, so the payment stays in the books';
  END IF;
  WITH gone AS (DELETE FROM public.credit_payments WHERE id = p.id OR batch_id = p.batch_id RETURNING *),
  kept AS (
    INSERT INTO public.credit_payments_removed (id, order_id, batch_id, amount, payment_method, reference, note, received_by, received_at, reason, removed_by)
      SELECT id, order_id, batch_id, amount, payment_method::text, reference, note, received_by, created_at, btrim(p_reason), auth.uid() FROM gone
      RETURNING amount)
  SELECT sum(amount) INTO v_total FROM kept;
  IF v_total IS NULL THEN RAISE EXCEPTION 'This payment is already gone'; END IF;
  RETURN v_total;
END;
$function$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Shows true when everything is in place.
SELECT to_regclass('public.order_return_items') IS NOT NULL
   AND to_regprocedure('public.return_order_items(uuid,uuid,jsonb,bigint,bigint,text,text,text)') IS NOT NULL
   AND pg_get_functiondef('public.pos_day_summary(uuid)'::regprocedure) LIKE '%v_returns%' AS ready;
