ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS cancellation_reason text,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid,
  ADD COLUMN IF NOT EXISTS stock_reverted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cancellation_email_sent_at timestamptz;

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS cancellation_reason text,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid,
  ADD COLUMN IF NOT EXISTS cancellation_email_sent_at timestamptz;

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
  IF o.id IS NULL THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF o.stock_reverted THEN
    RETURN 0;
  END IF;

  -- Unapproved online orders never deducted stock. Mark their stock handling complete.
  IF NOT (o.channel = 'in_store' OR o.payment_approved) THEN
    UPDATE public.orders SET stock_reverted = true WHERE id = p_order_id;
    RETURN 0;
  END IF;

  target_loc := COALESCE(o.location_id, public.default_location_id());

  FOR item IN
    SELECT product_id, variant_id, quantity
    FROM public.order_items
    WHERE order_id = p_order_id
  LOOP
    IF item.product_id IS NULL THEN
      CONTINUE;
    END IF;

    IF target_loc IS NOT NULL AND item.variant_id IS NOT NULL THEN
      SELECT quantity INTO prev_stock
      FROM public.variant_stock
      WHERE variant_id = item.variant_id AND location_id = target_loc
      FOR UPDATE;

      IF prev_stock IS NULL THEN
        INSERT INTO public.variant_stock (variant_id, location_id, quantity)
        VALUES (item.variant_id, target_loc, 0)
        ON CONFLICT (variant_id, location_id) DO NOTHING;
        SELECT quantity INTO prev_stock
        FROM public.variant_stock
        WHERE variant_id = item.variant_id AND location_id = target_loc
        FOR UPDATE;
      END IF;

      UPDATE public.variant_stock
      SET quantity = quantity + item.quantity
      WHERE variant_id = item.variant_id AND location_id = target_loc;

      INSERT INTO public.stock_movements (
        product_id, variant_id, location_id, movement_type, quantity,
        previous_stock, new_stock, reason, performed_by
      ) VALUES (
        item.product_id, item.variant_id, target_loc, 'return', item.quantity,
        prev_stock, prev_stock + item.quantity,
        'Order #' || o.order_number || ' cancelled - stock restored: ' || p_reason,
        auth.uid()
      );
    ELSIF target_loc IS NOT NULL THEN
      SELECT quantity INTO prev_stock
      FROM public.product_stock
      WHERE product_id = item.product_id AND location_id = target_loc
      FOR UPDATE;

      IF prev_stock IS NULL THEN
        INSERT INTO public.product_stock (product_id, location_id, quantity)
        VALUES (item.product_id, target_loc, 0)
        ON CONFLICT (product_id, location_id) DO NOTHING;
        SELECT quantity INTO prev_stock
        FROM public.product_stock
        WHERE product_id = item.product_id AND location_id = target_loc
        FOR UPDATE;
      END IF;

      UPDATE public.product_stock
      SET quantity = quantity + item.quantity
      WHERE product_id = item.product_id AND location_id = target_loc;

      INSERT INTO public.stock_movements (
        product_id, variant_id, location_id, movement_type, quantity,
        previous_stock, new_stock, reason, performed_by
      ) VALUES (
        item.product_id, item.variant_id, target_loc, 'return', item.quantity,
        prev_stock, prev_stock + item.quantity,
        'Order #' || o.order_number || ' cancelled - stock restored: ' || p_reason,
        auth.uid()
      );
    ELSIF item.variant_id IS NOT NULL THEN
      SELECT stock_quantity INTO prev_stock
      FROM public.product_variants
      WHERE id = item.variant_id
      FOR UPDATE;
      IF prev_stock IS NULL THEN
        RAISE EXCEPTION 'Variant not found for order %', p_order_id;
      END IF;
      UPDATE public.product_variants
      SET stock_quantity = stock_quantity + item.quantity
      WHERE id = item.variant_id;
      INSERT INTO public.stock_movements (
        product_id, variant_id, movement_type, quantity,
        previous_stock, new_stock, reason, performed_by
      ) VALUES (
        item.product_id, item.variant_id, 'return', item.quantity,
        prev_stock, prev_stock + item.quantity,
        'Order #' || o.order_number || ' cancelled - stock restored: ' || p_reason,
        auth.uid()
      );
    ELSE
      SELECT stock_quantity INTO prev_stock
      FROM public.products
      WHERE id = item.product_id
      FOR UPDATE;
      IF prev_stock IS NULL THEN
        RAISE EXCEPTION 'Product not found for order %', p_order_id;
      END IF;
      UPDATE public.products
      SET stock_quantity = stock_quantity + item.quantity
      WHERE id = item.product_id;
      INSERT INTO public.stock_movements (
        product_id, variant_id, movement_type, quantity,
        previous_stock, new_stock, reason, performed_by
      ) VALUES (
        item.product_id, item.variant_id, 'return', item.quantity,
        prev_stock, prev_stock + item.quantity,
        'Order #' || o.order_number || ' cancelled - stock restored: ' || p_reason,
        auth.uid()
      );
    END IF;

    restored_items := restored_items + 1;
  END LOOP;

  UPDATE public.orders SET stock_reverted = true WHERE id = p_order_id;
  RETURN restored_items;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_order(
  p_order_id uuid,
  p_reason text,
  p_restore_stock boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o record;
  v_reason text := btrim(COALESCE(p_reason, ''));
  v_stock_deducted boolean;
  v_stock_reverted boolean;
  v_restored_items integer := 0;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF char_length(v_reason) < 3 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Cancellation reason must be between 3 and 500 characters';
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF o.id IS NULL OR NOT public.can_access_location(o.location_id) THEN
    RAISE EXCEPTION 'Order not found';
  END IF;
  IF o.status = 'cancelled' THEN
    RAISE EXCEPTION 'Order is already cancelled';
  END IF;

  v_stock_deducted := o.channel = 'in_store' OR o.payment_approved;

  IF NOT v_stock_deducted THEN
    UPDATE public.orders SET stock_reverted = true WHERE id = p_order_id;
  ELSIF p_restore_stock AND NOT o.stock_reverted THEN
    v_restored_items := public.restore_order_stock(p_order_id, v_reason);
  END IF;

  UPDATE public.orders
  SET status = 'cancelled',
      cancellation_reason = v_reason,
      cancelled_at = now(),
      cancelled_by = auth.uid(),
      notes = COALESCE(notes || E'\n\n', '') || 'Cancellation reason: ' || v_reason
  WHERE id = p_order_id
  RETURNING stock_reverted INTO v_stock_reverted;

  RETURN jsonb_build_object(
    'orderId', p_order_id,
    'orderNumber', o.order_number,
    'stockDeducted', v_stock_deducted,
    'stockRestored', v_stock_deducted AND p_restore_stock AND v_stock_reverted,
    'restoredItems', v_restored_items
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_invoice(
  p_invoice_id uuid,
  p_reason text,
  p_restore_stock boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  i record;
  v_reason text := btrim(COALESCE(p_reason, ''));
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF char_length(v_reason) < 3 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Cancellation reason must be between 3 and 500 characters';
  END IF;

  SELECT * INTO i FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF i.id IS NULL OR NOT public.can_access_location(i.location_id) THEN
    RAISE EXCEPTION 'Document not found';
  END IF;
  IF i.status = 'cancelled' THEN
    RAISE EXCEPTION 'Document is already cancelled';
  END IF;

  IF i.order_id IS NOT NULL THEN
    RETURN public.cancel_order(i.order_id, v_reason, p_restore_stock);
  END IF;

  UPDATE public.invoices
  SET status = 'cancelled',
      cancellation_reason = v_reason,
      cancelled_at = now(),
      cancelled_by = auth.uid(),
      notes = COALESCE(notes || E'\n\n', '') || 'Cancellation reason: ' || v_reason
  WHERE id = p_invoice_id;

  RETURN jsonb_build_object(
    'invoiceId', p_invoice_id,
    'documentNumber', i.document_number,
    'stockDeducted', false,
    'stockRestored', false,
    'restoredItems', 0
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.tg_sync_order_cancellation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reason text;
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM NEW.status THEN
    v_reason := COALESCE(NULLIF(btrim(NEW.cancellation_reason), ''), 'Order status changed to cancelled');

    UPDATE public.orders
    SET cancellation_reason = COALESCE(NULLIF(btrim(cancellation_reason), ''), v_reason),
        cancelled_at = COALESCE(cancelled_at, now()),
        cancelled_by = COALESCE(cancelled_by, auth.uid())
    WHERE id = NEW.id
      AND (cancelled_at IS NULL OR cancellation_reason IS NULL);

    -- Covers direct status updates as well as the cancellation dialog.
    IF NOT NEW.stock_reverted THEN
      PERFORM public.restore_order_stock(NEW.id, v_reason);
    END IF;

    UPDATE public.invoices
    SET status = 'cancelled',
        cancellation_reason = v_reason,
        cancelled_at = COALESCE(NEW.cancelled_at, now()),
        cancelled_by = COALESCE(NEW.cancelled_by, auth.uid())
    WHERE order_id = NEW.id
      AND status IS DISTINCT FROM 'cancelled';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.tg_sync_invoice_cancellation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order_status public.order_status;
  v_reason text;
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM NEW.status THEN
    v_reason := COALESCE(NULLIF(btrim(NEW.cancellation_reason), ''), 'Document status changed to cancelled');

    IF NEW.order_id IS NOT NULL THEN
      SELECT status INTO v_order_status FROM public.orders WHERE id = NEW.order_id;
      IF v_order_status IS DISTINCT FROM 'cancelled' THEN
        PERFORM public.cancel_order(NEW.order_id, v_reason, true);
      END IF;
    END IF;

    UPDATE public.invoices
    SET cancellation_reason = COALESCE(NULLIF(btrim(cancellation_reason), ''), v_reason),
        cancelled_at = COALESCE(cancelled_at, now()),
        cancelled_by = COALESCE(cancelled_by, auth.uid())
    WHERE id = NEW.id
      AND (cancelled_at IS NULL OR cancellation_reason IS NULL);

    INSERT INTO public.invoice_audit_log (invoice_id, field_name, old_value, new_value, changed_by)
    VALUES (NEW.id, 'status', OLD.status::text, NEW.status::text, COALESCE(NEW.cancelled_by, auth.uid()));

    INSERT INTO public.invoice_audit_log (invoice_id, field_name, old_value, new_value, changed_by)
    VALUES (NEW.id, 'cancellation_reason', NULL, v_reason, COALESCE(NEW.cancelled_by, auth.uid()));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_order_cancellation ON public.orders;
CREATE TRIGGER trg_sync_order_cancellation
AFTER UPDATE OF status ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.tg_sync_order_cancellation();

DROP TRIGGER IF EXISTS trg_sync_invoice_cancellation ON public.invoices;
CREATE TRIGGER trg_sync_invoice_cancellation
AFTER UPDATE OF status ON public.invoices
FOR EACH ROW EXECUTE FUNCTION public.tg_sync_invoice_cancellation();

CREATE OR REPLACE FUNCTION public.reject_order_payment(order_id uuid, rejection_note text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only admins can reject payments';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.orders
    WHERE id = reject_order_payment.order_id AND payment_approved = false
  ) THEN
    PERFORM public.cancel_order(
      reject_order_payment.order_id,
      'Payment rejected: ' || COALESCE(NULLIF(btrim(rejection_note), ''), 'No reason provided'),
      false
    );
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.restore_order_stock(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.tg_sync_order_cancellation() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.tg_sync_invoice_cancellation() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cancel_order(uuid, text, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.cancel_invoice(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_order(uuid, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_invoice(uuid, text, boolean) TO authenticated;

-- Correct existing cancelled orders' documents without changing historical stock.
UPDATE public.invoices AS i
SET status = 'cancelled',
    cancellation_reason = COALESCE(i.cancellation_reason, 'Synchronized with cancelled order #' || o.order_number),
    cancelled_at = COALESCE(i.cancelled_at, o.cancelled_at, now()),
    cancelled_by = COALESCE(i.cancelled_by, o.cancelled_by)
FROM public.orders AS o
WHERE i.order_id = o.id
  AND o.status = 'cancelled'
  AND i.status IS DISTINCT FROM 'cancelled';