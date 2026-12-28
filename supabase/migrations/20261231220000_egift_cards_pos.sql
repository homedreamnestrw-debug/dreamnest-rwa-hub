-- eGift Cards, step 3: sell a card at the POS, with the money counted in that branch's till, and cancel one sold by mistake.
-- Run after 20261231210000_egift_cards_sending.sql. Safe to run more than once.
BEGIN;

ALTER TABLE public.gift_vouchers ADD COLUMN IF NOT EXISTS sold_location_id uuid REFERENCES public.stock_locations(id) ON DELETE SET NULL;
COMMENT ON COLUMN public.gift_vouchers.sold_location_id IS 'The branch that sold the card at the POS. Empty for a card bought online.';
CREATE INDEX IF NOT EXISTS idx_gift_vouchers_sold_location ON public.gift_vouchers (sold_location_id, payment_approved_at) WHERE sold_location_id IS NOT NULL;

-- The seller has the money, so the card works at once. The page makes the id: a second try never makes a second card.
CREATE OR REPLACE FUNCTION public.sell_egift_card(p_id uuid, p_location uuid, p_card jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  g public.gift_vouchers%ROWTYPE;
  v_amount bigint;
  v_buyer text := NULLIF(btrim(p_card->>'buyer_name'), '');
  v_phone text := NULLIF(btrim(p_card->>'buyer_phone'), '');
  v_for text := NULLIF(btrim(p_card->>'recipient_name'), '');
  v_method text := COALESCE(p_card->>'payment_method', '');
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
    OR p_location IS NULL OR NOT public.can_access_location(p_location) THEN
    RAISE EXCEPTION 'You cannot sell eGift Cards at this branch' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL OR jsonb_typeof(p_card) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid eGift Card'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('egift-sale:' || p_id::text, 0));
  SELECT * INTO g FROM public.gift_vouchers WHERE id = p_id;
  IF FOUND THEN
    IF g.sold_location_id IS DISTINCT FROM p_location THEN RAISE EXCEPTION 'Invalid eGift Card'; END IF;
    RETURN to_jsonb(g);
  END IF;
  IF EXISTS (SELECT 1 FROM public.business_settings WHERE vouchers_enabled = false) THEN
    RAISE EXCEPTION 'eGift Cards are not for sale right now';
  END IF;
  IF COALESCE(p_card->>'amount', '') !~ '^[0-9]{1,9}$' THEN RAISE EXCEPTION 'Please check the amount'; END IF;
  v_amount := (p_card->>'amount')::bigint;
  IF v_amount < 1000 OR v_amount > 10000000 THEN RAISE EXCEPTION 'The amount must be between 1,000 and 10,000,000 RWF'; END IF;
  IF v_buyer IS NULL OR v_phone IS NULL OR v_for IS NULL THEN RAISE EXCEPTION 'Please add both names and the phone number of the buyer'; END IF;
  IF v_method NOT IN ('cash', 'mtn_momo', 'airtel_money', 'card') THEN RAISE EXCEPTION 'Choose how the customer paid'; END IF;

  -- A day closing of this branch waits for the card, or the card for the closing.
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('pos-day:' || p_location::text, 0));
  INSERT INTO public.gift_vouchers (id, code, amount, balance, buyer_name, buyer_phone, recipient_name, recipient_phone, personal_message,
    payment_method, payment_reference, payment_status, status, payment_approved, payment_approved_at, payment_approved_by, expires_at, sold_location_id)
  VALUES (p_id, '', v_amount, v_amount, left(v_buyer, 100), left(v_phone, 40), left(v_for, 100),
    left(NULLIF(btrim(p_card->>'recipient_phone'), ''), 40), left(NULLIF(btrim(p_card->>'personal_message'), ''), 200),
    v_method, left(NULLIF(btrim(p_card->>'payment_reference'), ''), 100), 'paid', 'active', true, clock_timestamp(), auth.uid(), now() + interval '1 year', p_location)
  RETURNING * INTO g;
  PERFORM public.notify_staff('payment', 'eGift Card sold at the counter',
    to_char(v_amount, 'FM999,999,999') || ' RWF from ' || g.buyer_name || COALESCE(', ' || (SELECT name FROM public.stock_locations WHERE id = p_location), ''),
    '/admin/gift-vouchers', jsonb_build_object('voucher_id', p_id));
  RETURN to_jsonb(g);
END $$;
REVOKE ALL ON FUNCTION public.sell_egift_card(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sell_egift_card(uuid, uuid, jsonb) TO authenticated;

-- A card sold by mistake: only an admin, only while nothing was spent. The money goes back to the customer.
CREATE OR REPLACE FUNCTION public.cancel_sold_egift_card(p_id uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  g public.gift_vouchers%ROWTYPE;
  v_reason text := NULLIF(btrim(p_reason), '');
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only an admin can cancel eGift Cards' USING ERRCODE = '42501'; END IF;
  IF v_reason IS NULL OR char_length(v_reason) < 3 THEN RAISE EXCEPTION 'Please say why'; END IF;
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('pos-day:' || sold_location_id::text, 0))
    FROM public.gift_vouchers WHERE id = p_id AND sold_location_id IS NOT NULL;
  SELECT * INTO g FROM public.gift_vouchers WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR g.sold_location_id IS NULL THEN RAISE EXCEPTION 'Only a card sold at the counter can be cancelled here'; END IF;
  IF g.status = 'cancelled' THEN RAISE EXCEPTION 'This card was already cancelled'; END IF;
  IF g.status <> 'active' OR g.balance <> g.amount THEN RAISE EXCEPTION 'Money of this card was already spent'; END IF;
  UPDATE public.gift_vouchers SET status = 'cancelled', payment_status = 'refunded', balance = 0,
    refused_reason = left(v_reason, 300), refused_at = clock_timestamp(), refused_by = auth.uid() WHERE id = p_id;
END $$;
REVOKE ALL ON FUNCTION public.cancel_sold_egift_card(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_sold_egift_card(uuid, text) TO authenticated;

-- Closing the day also counts the eGift Cards sold at the counter. The rest is as before.
CREATE OR REPLACE FUNCTION public.pos_day_summary(p_location uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_from timestamptz;
  v_to timestamptz := clock_timestamp();
  v_opening bigint;
  v_sales jsonb;
  v_credit jsonb;
  v_refunds jsonb;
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
    ) x JOIN public.orders o ON o.id = x.order_id
     WHERE o.location_id = p_location AND o.status = 'cancelled'
       AND o.cancelled_at > v_from AND o.cancelled_at <= v_to AND x.created_at <= v_from
    UNION ALL
    SELECT g.payment_method, g.amount FROM public.gift_vouchers g
     WHERE g.sold_location_id = p_location AND g.status = 'cancelled'
       AND g.refused_at > v_from AND g.refused_at <= v_to AND g.payment_approved_at <= v_from
    ) y GROUP BY y.m) s;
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
    'sales', v_sales, 'credit_payments', v_credit, 'refunds', v_refunds, 'egift', v_egift, 'egift_count', v_egift_count,
    'cash_in', COALESCE((v_sales->>'cash')::bigint, 0) + COALESCE((v_credit->>'cash')::bigint, 0)
      + COALESCE((v_egift->>'cash')::bigint, 0)
      - COALESCE((v_refunds->>'cash')::bigint, 0));
END;
$$;

COMMIT;

NOTIFY pgrst, 'reload schema';
SELECT to_regprocedure('public.sell_egift_card(uuid,uuid,jsonb)') IS NOT NULL AS ready;
