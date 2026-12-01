ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS stock_restored_at timestamptz;

CREATE OR REPLACE FUNCTION public.restore_order_stock(p_order_id uuid, p_reason text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o record;
  item record;
  target_loc uuid;
  prev_stock integer;
  restored_items integer := 0;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF o.stock_reverted THEN RETURN 0; END IF;

  IF NOT (o.channel = 'in_store' OR o.payment_approved) THEN
    UPDATE public.orders SET stock_reverted = true, stock_restored_at = NULL WHERE id = p_order_id;
    RETURN 0;
  END IF;

  target_loc := COALESCE(o.location_id, public.default_location_id());
  FOR item IN SELECT product_id, variant_id, quantity FROM public.order_items WHERE order_id = p_order_id LOOP
    IF item.product_id IS NULL THEN CONTINUE; END IF;

    IF target_loc IS NOT NULL AND item.variant_id IS NOT NULL THEN
      SELECT quantity INTO prev_stock FROM public.variant_stock
        WHERE variant_id = item.variant_id AND location_id = target_loc FOR UPDATE;
      IF prev_stock IS NULL THEN
        INSERT INTO public.variant_stock (variant_id, location_id, quantity) VALUES (item.variant_id, target_loc, 0)
        ON CONFLICT (variant_id, location_id) DO NOTHING;
        SELECT quantity INTO prev_stock FROM public.variant_stock
          WHERE variant_id = item.variant_id AND location_id = target_loc FOR UPDATE;
      END IF;
      UPDATE public.variant_stock SET quantity = quantity + item.quantity
        WHERE variant_id = item.variant_id AND location_id = target_loc;
      INSERT INTO public.stock_movements (product_id, variant_id, location_id, movement_type, quantity, previous_stock, new_stock, reason, performed_by)
      VALUES (item.product_id, item.variant_id, target_loc, 'return', item.quantity, prev_stock, prev_stock + item.quantity,
        'Order #' || o.order_number || ' cancelled - stock restored: ' || p_reason, auth.uid());
    ELSIF target_loc IS NOT NULL THEN
      SELECT quantity INTO prev_stock FROM public.product_stock
        WHERE product_id = item.product_id AND location_id = target_loc FOR UPDATE;
      IF prev_stock IS NULL THEN
        INSERT INTO public.product_stock (product_id, location_id, quantity) VALUES (item.product_id, target_loc, 0)
        ON CONFLICT (product_id, location_id) DO NOTHING;
        SELECT quantity INTO prev_stock FROM public.product_stock
          WHERE product_id = item.product_id AND location_id = target_loc FOR UPDATE;
      END IF;
      UPDATE public.product_stock SET quantity = quantity + item.quantity
        WHERE product_id = item.product_id AND location_id = target_loc;
      INSERT INTO public.stock_movements (product_id, variant_id, location_id, movement_type, quantity, previous_stock, new_stock, reason, performed_by)
      VALUES (item.product_id, item.variant_id, target_loc, 'return', item.quantity, prev_stock, prev_stock + item.quantity,
        'Order #' || o.order_number || ' cancelled - stock restored: ' || p_reason, auth.uid());
    ELSIF item.variant_id IS NOT NULL THEN
      SELECT stock_quantity INTO prev_stock FROM public.product_variants WHERE id = item.variant_id FOR UPDATE;
      IF prev_stock IS NULL THEN RAISE EXCEPTION 'Variant not found for order %', p_order_id; END IF;
      UPDATE public.product_variants SET stock_quantity = stock_quantity + item.quantity WHERE id = item.variant_id;
      INSERT INTO public.stock_movements (product_id, variant_id, movement_type, quantity, previous_stock, new_stock, reason, performed_by)
      VALUES (item.product_id, item.variant_id, 'return', item.quantity, prev_stock, prev_stock + item.quantity,
        'Order #' || o.order_number || ' cancelled - stock restored: ' || p_reason, auth.uid());
    ELSE
      SELECT stock_quantity INTO prev_stock FROM public.products WHERE id = item.product_id FOR UPDATE;
      IF prev_stock IS NULL THEN RAISE EXCEPTION 'Product not found for order %', p_order_id; END IF;
      UPDATE public.products SET stock_quantity = stock_quantity + item.quantity WHERE id = item.product_id;
      INSERT INTO public.stock_movements (product_id, variant_id, movement_type, quantity, previous_stock, new_stock, reason, performed_by)
      VALUES (item.product_id, item.variant_id, 'return', item.quantity, prev_stock, prev_stock + item.quantity,
        'Order #' || o.order_number || ' cancelled - stock restored: ' || p_reason, auth.uid());
    END IF;
    restored_items := restored_items + 1;
  END LOOP;

  UPDATE public.orders SET stock_reverted = true, stock_restored_at = now() WHERE id = p_order_id;
  RETURN restored_items;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_order(p_order_id uuid, p_reason text, p_restore_stock boolean DEFAULT true)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  o record;
  v_reason text := btrim(COALESCE(p_reason, ''));
  v_stock_deducted boolean;
  v_stock_reverted boolean;
  v_stock_restored_at timestamptz;
  v_restored_items integer := 0;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF char_length(v_reason) < 3 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Cancellation reason must be between 3 and 500 characters';
  END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF o.id IS NULL OR NOT public.can_access_location(o.location_id) THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF o.status = 'cancelled' THEN RAISE EXCEPTION 'Order is already cancelled'; END IF;

  v_stock_deducted := o.channel = 'in_store' OR o.payment_approved;
  IF NOT v_stock_deducted THEN
    UPDATE public.orders SET stock_reverted = true, stock_restored_at = NULL WHERE id = p_order_id;
  ELSIF p_restore_stock AND NOT o.stock_reverted THEN
    v_restored_items := public.restore_order_stock(p_order_id, v_reason);
  ELSIF NOT p_restore_stock THEN
    -- Reconciliation is complete, but no return was requested. Prevent the trigger overriding this choice.
    UPDATE public.orders SET stock_reverted = true, stock_restored_at = NULL WHERE id = p_order_id;
  END IF;

  UPDATE public.orders
  SET status = 'cancelled', cancellation_reason = v_reason, cancelled_at = now(), cancelled_by = auth.uid(),
      notes = COALESCE(notes || E'\n\n', '') || 'Cancellation reason: ' || v_reason
  WHERE id = p_order_id
  RETURNING stock_reverted, stock_restored_at INTO v_stock_reverted, v_stock_restored_at;

  RETURN jsonb_build_object(
    'orderId', p_order_id, 'orderNumber', o.order_number,
    'stockDeducted', v_stock_deducted,
    'stockRestored', v_stock_restored_at IS NOT NULL,
    'restoredItems', v_restored_items
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.restore_order_stock(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cancel_order(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_order(uuid, text, boolean) TO authenticated;