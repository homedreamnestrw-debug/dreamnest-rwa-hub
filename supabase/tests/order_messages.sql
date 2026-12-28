-- Tests for messages about orders. Makes its own rows and rolls everything back.
BEGIN;
DO $t$
DECLARE
  l uuid; s uuid := gen_random_uuid(); c uuid := gen_random_uuid(); o uuid;
BEGIN
  INSERT INTO auth.users(id, email) VALUES (s, 'msg-s@test.rw'), (c, 'msg-c@test.rw');
  DELETE FROM public.user_roles WHERE user_id IN (s, c);
  INSERT INTO public.user_roles(user_id, role) VALUES (s, 'staff'), (c, 'customer');
  SELECT id INTO l FROM public.stock_locations WHERE is_active ORDER BY created_at LIMIT 1;
  INSERT INTO public.orders(channel, status, payment_status, payment_method, payment_approved, subtotal, total, customer_id, location_id)
    VALUES ('online', 'processing', 'paid', 'mtn_momo', true, 100, 100, c, l) RETURNING id INTO o;

  PERFORM set_config('request.jwt.claim.sub', s::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  UPDATE public.orders SET status = 'shipped', delivery_by = 'Moto driver', delivery_expected = 'Today' WHERE id = o;
  PERFORM public.log_order_message(o, 'whatsapp', 'On its way');
  BEGIN PERFORM public.log_order_message(o, 'delivered', NULL); ASSERT false, 'made up a step'; EXCEPTION WHEN raise_exception THEN NULL; END;
  RESET ROLE;
  ASSERT (SELECT count(*) FROM public.order_events WHERE order_id = o AND kind = 'whatsapp' AND created_by = s AND note = 'On its way') = 1, 'message kept';

  PERFORM set_config('request.jwt.claim.sub', c::text, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  ASSERT (SELECT delivery_by = 'Moto driver' AND delivery_expected = 'Today' FROM public.orders WHERE id = o), 'the customer reads who brings it';
  ASSERT (SELECT count(*) FROM public.order_events) = 0, 'customers see no events';
  BEGIN PERFORM public.log_order_message(o, 'email', NULL); ASSERT false, 'customer wrote a message'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
END $t$;
ROLLBACK;
SELECT 'order_messages ok';
