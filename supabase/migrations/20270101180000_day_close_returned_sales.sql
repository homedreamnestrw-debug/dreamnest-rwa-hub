-- Close the day: a sale that came back completely is no longer counted as a sale. The cash was already right.
BEGIN;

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
   WHERE o.location_id = p_location AND o.channel = 'in_store' AND o.status <> 'cancelled' AND o.payment_status IS DISTINCT FROM 'refunded'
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

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Shows true when everything is in place.
SELECT pg_get_functiondef('public.pos_day_summary(uuid)'::regprocedure) LIKE '%o.payment_status IS DISTINCT FROM ''refunded''%' AS ready;
