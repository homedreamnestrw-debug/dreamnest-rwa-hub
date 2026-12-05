-- Run with a migration-capable connection. Every test sale is rolled back.
DO $tests$
DECLARE
  admin_id uuid;
  v_product_id uuid;
  v_location_id uuid;
  original_stock integer;
  order_count bigint;
  invoice_count bigint;
  notification_count bigint;
  sale record;
  payload jsonb;
  items jsonb;
BEGIN
  SELECT ur.user_id INTO admin_id FROM public.user_roles ur WHERE role = 'admin' LIMIT 1;
  SELECT p.id, ps.location_id, ps.quantity INTO v_product_id, v_location_id, original_stock
    FROM public.products p JOIN public.product_stock ps ON ps.product_id = p.id
    JOIN public.stock_locations loc ON loc.id = ps.location_id AND loc.is_active
    WHERE p.is_active AND ps.quantity > 1
      AND NOT EXISTS (SELECT 1 FROM public.product_variants pv WHERE pv.product_id = p.id AND pv.is_active)
    ORDER BY ps.quantity DESC LIMIT 1;
  IF admin_id IS NULL OR v_product_id IS NULL THEN RAISE EXCEPTION 'POS tests require an admin and a stocked active product'; END IF;
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  SET LOCAL ROLE authenticated;
  payload := jsonb_build_object('location_id', v_location_id, 'subtotal', 1000, 'total', 1000,
    'discount_amount', 0, 'tax_amount', 153, 'payment_status', 'paid', 'payment_method', 'cash');
  items := jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1,
    'unit_price', 1000, 'description', 'POS transaction regression test'));
  SELECT count(*) INTO order_count FROM public.orders;
  SELECT count(*) INTO invoice_count FROM public.invoices;
  SELECT count(*) INTO notification_count FROM public.notifications;

  BEGIN
    SELECT * INTO sale FROM public.complete_pos_sale(payload, items, 18);
    IF NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = sale.id AND o.location_id = v_location_id AND o.total = 1000)
      OR NOT EXISTS (SELECT 1 FROM public.order_items oi WHERE oi.order_id = sale.id AND oi.quantity = 1)
      OR NOT EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = sale.receipt_id AND i.order_id = sale.id AND i.status = 'paid')
      OR NOT EXISTS (SELECT 1 FROM public.invoice_items ii WHERE ii.invoice_id = sale.receipt_id AND ii.total = 1000)
      OR (SELECT ps.quantity FROM public.product_stock ps WHERE ps.product_id = v_product_id AND ps.location_id = v_location_id) <> original_stock - 1 THEN
      RAISE EXCEPTION 'Completed POS sale did not create receipt and deduct exactly one item';
    END IF;
    IF EXISTS (SELECT 1 FROM public.notifications n WHERE n.metadata->>'order_id' = sale.id::text) THEN
      RAISE EXCEPTION 'POS notification was sent before transaction completion';
    END IF;
    SET CONSTRAINTS notify_completed_pos_sale IMMEDIATE;
    IF (SELECT count(*) FROM public.notifications n WHERE n.metadata->>'order_id' = sale.id::text) <> 1 THEN
      RAISE EXCEPTION 'Completed POS sale must send exactly one notification';
    END IF;
    RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'Rollback successful test sale';
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
  END;

  -- Two individually valid lines exceed stock together: the first deduction must roll back.
  BEGIN
    PERFORM public.complete_pos_sale(
      payload || jsonb_build_object('subtotal', (original_stock + 1) * 1000, 'total', (original_stock + 1) * 1000),
      jsonb_build_array(
        jsonb_build_object('product_id', v_product_id, 'quantity', 1, 'unit_price', 1000),
        jsonb_build_object('product_id', v_product_id, 'quantity', original_stock, 'unit_price', 1000)), 18);
    RAISE EXCEPTION USING ERRCODE = 'PZ002', MESSAGE = 'Overselling unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Insufficient stock%' THEN RAISE; END IF;
  END;

  -- A voucher failure after stock deduction must also undo the order and stock.
  BEGIN
    PERFORM public.complete_pos_sale(payload || jsonb_build_object('discount_amount', 100, 'total', 900),
      items, 18, 0, 'INVALID-POS-REGRESSION-VOUCHER', 100);
    RAISE EXCEPTION USING ERRCODE = 'PZ003', MESSAGE = 'Invalid voucher unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Voucher not found%' THEN RAISE; END IF;
  END;

  IF (SELECT ps.quantity FROM public.product_stock ps WHERE ps.product_id = v_product_id AND ps.location_id = v_location_id) <> original_stock
    OR (SELECT count(*) FROM public.orders) <> order_count
    OR (SELECT count(*) FROM public.invoices) <> invoice_count
    OR (SELECT count(*) FROM public.notifications) <> notification_count THEN
    RAISE EXCEPTION 'A rolled-back POS sale left records, notifications or stock changes';
  END IF;

  -- A signed-in identity without staff/admin roles cannot invoke POS completion.
  PERFORM set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  BEGIN
    PERFORM public.complete_pos_sale(payload, items, 18);
    RAISE EXCEPTION USING ERRCODE = 'PZ004', MESSAGE = 'Unauthorized POS checkout succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  RAISE NOTICE 'POS regression tests passed: complete sale, deferred notification, stock rollback, voucher rollback, role access';
END;
$tests$;