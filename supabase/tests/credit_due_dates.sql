-- Run with a migration-capable connection. Everything is rolled back.
BEGIN;
DO $tests$
DECLARE
  admin_id uuid; staff_id uuid; v_product uuid; v_location uuid; a record; b record; base jsonb; items jsonb; n integer;
  today date := (now() AT TIME ZONE 'Africa/Kigali')::date; e public.calendar_events;
BEGIN
  SELECT user_id INTO admin_id FROM public.user_roles WHERE role = 'admin' LIMIT 1;
  SELECT user_id INTO staff_id FROM public.user_roles WHERE role = 'staff'
    AND user_id NOT IN (SELECT user_id FROM public.user_roles WHERE role = 'admin') LIMIT 1;
  SELECT p.id, ps.location_id INTO v_product, v_location
    FROM public.products p JOIN public.product_stock ps ON ps.product_id = p.id
    JOIN public.stock_locations l ON l.id = ps.location_id AND l.is_active
    WHERE p.is_active AND ps.quantity > 10
      AND NOT EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = p.id AND v.is_active) LIMIT 1;
  IF admin_id IS NULL OR staff_id IS NULL OR v_product IS NULL THEN RAISE EXCEPTION 'Needs an admin, a staff member and a product with more than 10 in stock'; END IF;
  UPDATE public.products SET price = 1000 WHERE id = v_product;
  base := jsonb_build_object('location_id', v_location, 'subtotal', 1000, 'total', 1000, 'discount_amount', 0, 'tax_amount', 153,
    'payment_method', 'cash', 'guest_name', 'Credit test', 'guest_phone', '0780000099', 'payment_status', 'unpaid');
  items := jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1, 'unit_price', 1000, 'description', 'Test'));

  PERFORM set_config('request.jwt.claim.sub', staff_id::text, true);
  SET LOCAL ROLE authenticated;
  SELECT * INTO a FROM public.complete_pos_sale(base, items, 18);
  RESET ROLE;
  SELECT * INTO e FROM public.calendar_events WHERE linked_entity_type = 'credit_sale' AND linked_entity_id = a.id;
  ASSERT e.start_date = today + 30 AND e.title LIKE 'Credit due: Credit test, sale #%', 'without a day it is 30 days';
  SET LOCAL ROLE authenticated;
  ASSERT NOT EXISTS (SELECT 1 FROM public.calendar_events WHERE id = e.id), 'staff do not see it on the calendar';

  -- The seller sets the day once and cannot move it later.
  PERFORM public.set_first_credit_due(a.id, today + 14);
  BEGIN PERFORM public.set_first_credit_due(a.id, today + 60); RAISE EXCEPTION 'moved';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'The pay-by date%', SQLERRM; END;
  BEGIN UPDATE public.orders SET credit_due = today + 60 WHERE id = a.id; RAISE EXCEPTION 'moved directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.follow_up_credit(ARRAY[a.id], 'date', today + 60); RAISE EXCEPTION 'staff moved it';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- An admin can, also for several sales at once.
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  SELECT * INTO b FROM public.complete_pos_sale(base, items, 18);
  ASSERT public.follow_up_credit(ARRAY[a.id, b.id], 'reminder') = 2 AND public.follow_up_credit(ARRAY[a.id, b.id], 'date', today) = 2, 'both sales';
  ASSERT (SELECT count(DISTINCT batch_id) FROM public.credit_followups WHERE order_id IN (a.id, b.id)) = 2, 'two actions';
  ASSERT (SELECT count(*) FROM public.calendar_events WHERE linked_entity_type = 'credit_sale' AND linked_entity_id IN (a.id, b.id) AND start_date = today) = 2, 'moved on the calendar';
  BEGIN PERFORM public.follow_up_credit(ARRAY[a.id], 'date', today - 1); RAISE EXCEPTION 'past day';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'Choose a day%', SQLERRM; END;

  -- The reminder goes to admins and opens the Credit page.
  RESET ROLE;
  INSERT INTO public.notifications (audience, type, title, body, link, metadata)
    VALUES ('staff', 'calendar', 'Reminder', 'x', '/admin/calendar', jsonb_build_object('event_id', e.id)) RETURNING (audience = 'admin' AND link = '/admin/credit')::int INTO n;
  ASSERT n = 1, 'admins only';
  SET LOCAL ROLE authenticated;

  -- Paid: gone from the calendar. Payment taken back: there again.
  PERFORM public.take_credit_payment(ARRAY[a.id], 1000, 'cash', gen_random_uuid());
  ASSERT NOT EXISTS (SELECT 1 FROM public.calendar_events WHERE linked_entity_id = a.id AND linked_entity_type = 'credit_sale'), 'paid';
  PERFORM public.remove_credit_payment((SELECT id FROM public.credit_payments WHERE order_id = a.id), 'Mistake');
  ASSERT EXISTS (SELECT 1 FROM public.calendar_events WHERE linked_entity_id = a.id AND linked_entity_type = 'credit_sale'), 'open again';
  PERFORM public.cancel_order(b.id, 'Test over', true);
  ASSERT NOT EXISTS (SELECT 1 FROM public.calendar_events WHERE linked_entity_id = b.id AND linked_entity_type = 'credit_sale'), 'cancelled';
  RESET ROLE;
  RAISE NOTICE 'credit due dates: all checks passed';
END;
$tests$;
ROLLBACK;
