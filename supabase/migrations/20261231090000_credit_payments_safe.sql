-- Credit payments: one payment over several sales, bank transfers, safe corrections.
-- Payments can no longer be changed or deleted directly, and the sale always follows its payments.
-- Needs 20261227080000_pos_payments_held_sales_day_close.sql. Safe to run more than once.
BEGIN;

ALTER TYPE public.payment_method ADD VALUE IF NOT EXISTS 'bank_transfer';

ALTER TABLE public.credit_payments
  ADD COLUMN IF NOT EXISTS reference text CHECK (char_length(reference) <= 100),
  ADD COLUMN IF NOT EXISTS batch_id uuid;
COMMENT ON COLUMN public.credit_payments.batch_id IS 'Lines that came in as one payment and were spread over several sales.';
CREATE INDEX IF NOT EXISTS idx_credit_payments_batch ON public.credit_payments(batch_id) WHERE batch_id IS NOT NULL;

-- Payments taken back because they were a mistake, with the reason.
CREATE TABLE IF NOT EXISTS public.credit_payments_removed (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  batch_id uuid,
  amount bigint NOT NULL,
  payment_method text NOT NULL,
  reference text,
  note text,
  received_by uuid,
  received_at timestamptz NOT NULL,
  reason text NOT NULL,
  removed_by uuid,
  removed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_credit_payments_removed_order ON public.credit_payments_removed(order_id);
ALTER TABLE public.credit_payments_removed ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.credit_payments_removed FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.credit_payments_removed TO authenticated;
GRANT ALL ON public.credit_payments_removed TO service_role;
DROP POLICY IF EXISTS "Admins read removed credit payments" ON public.credit_payments_removed;
CREATE POLICY "Admins read removed credit payments" ON public.credit_payments_removed FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Staff see and add payments for sales of their own branch, in their own name. Nobody changes or deletes a payment
-- directly: remove_credit_payment does that and keeps the reason. The POS adds the first payment of a sale itself.
DROP POLICY IF EXISTS "Admin/staff can manage credit payments" ON public.credit_payments;
DROP POLICY IF EXISTS "Team reads credit payments of its branch" ON public.credit_payments;
CREATE POLICY "Team reads credit payments of its branch" ON public.credit_payments FOR SELECT TO authenticated
  USING ((public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'staff'))
    AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND public.can_access_location(o.location_id)));
DROP POLICY IF EXISTS "Team adds credit payments for its branch" ON public.credit_payments;
CREATE POLICY "Team adds credit payments for its branch" ON public.credit_payments FOR INSERT TO authenticated
  WITH CHECK ((public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'staff'))
    AND received_by = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND public.can_access_location(o.location_id)));

-- However a payment is added, it must fit what is still open on the sale.
CREATE OR REPLACE FUNCTION public.tg_check_credit_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders;
  v_paid bigint;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = NEW.order_id FOR UPDATE;
  IF NEW.amount IS NULL OR NEW.amount <= 0 THEN RAISE EXCEPTION 'Enter an amount above 0'; END IF;
  IF o.status = 'cancelled' OR o.payment_status = 'refunded' THEN
    RAISE EXCEPTION 'Sale #% was cancelled or refunded', o.order_number;
  END IF;
  SELECT COALESCE((SELECT sum(amount) FROM public.credit_payments WHERE order_id = o.id), 0)
       + COALESCE((SELECT sum(amount) FROM public.pos_sale_payments WHERE order_id = o.id), 0) INTO v_paid;
  IF v_paid + NEW.amount > o.total THEN
    RAISE EXCEPTION 'This is more than what is still open on sale #%', o.order_number;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_check_credit_payment ON public.credit_payments;
CREATE TRIGGER trg_check_credit_payment BEFORE INSERT ON public.credit_payments
  FOR EACH ROW EXECUTE FUNCTION public.tg_check_credit_payment();

-- The sale, its receipt and its invoice follow the payments. A sale at the counter is handed over at once, so it is done when paid.
CREATE OR REPLACE FUNCTION public.tg_credit_sale_follows_payments() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders;
  v_paid bigint;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = COALESCE(NEW.order_id, OLD.order_id) FOR UPDATE;
  IF NOT FOUND OR o.status = 'cancelled' OR o.payment_status = 'refunded' THEN RETURN NULL; END IF;
  SELECT COALESCE(sum(amount), 0) INTO v_paid FROM public.credit_payments WHERE order_id = o.id;
  IF v_paid >= o.total THEN
    IF o.payment_status <> 'paid' THEN
      UPDATE public.orders SET payment_status = 'paid',
        status = CASE WHEN channel = 'in_store' AND status = 'pending' THEN 'delivered'::public.order_status ELSE status END
        WHERE id = o.id;
    END IF;
    UPDATE public.invoices SET status = 'paid', paid_at = now()
      WHERE order_id = o.id AND document_type IN ('receipt', 'invoice') AND status NOT IN ('paid', 'cancelled');
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.orders SET payment_status = CASE WHEN v_paid > 0 THEN 'partial' ELSE 'unpaid' END::public.payment_status WHERE id = o.id;
    UPDATE public.invoices SET status = 'sent', paid_at = NULL
      WHERE order_id = o.id AND document_type IN ('receipt', 'invoice') AND status = 'paid';
  ELSIF o.payment_status = 'unpaid' THEN
    UPDATE public.orders SET payment_status = 'partial' WHERE id = o.id;
  END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_credit_sale_follows_payments ON public.credit_payments;
CREATE TRIGGER trg_credit_sale_follows_payments AFTER INSERT OR DELETE ON public.credit_payments
  FOR EACH ROW EXECUTE FUNCTION public.tg_credit_sale_follows_payments();

-- One message for one payment, also when it is spread over several sales.
CREATE OR REPLACE FUNCTION public.tg_notify_credit_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order_number integer;
BEGIN
  IF NEW.batch_id IS NOT NULL THEN RETURN NEW; END IF;
  SELECT order_number INTO v_order_number FROM public.orders WHERE id = NEW.order_id;
  PERFORM public.notify_staff('payment', 'Credit payment received',
    to_char(NEW.amount, 'FM999,999,999,999') || ' RWF on order #' || COALESCE(v_order_number::text, '-'),
    '/admin/credit', jsonb_build_object('order_id', NEW.order_id, 'amount', NEW.amount));
  RETURN NEW;
END;
$$;

-- Records one payment of a customer and spreads it over the given sales, oldest first, all of it or nothing.
-- p_batch is made by the page, so pressing Save twice records the payment once.
CREATE OR REPLACE FUNCTION public.take_credit_payment(
  p_orders uuid[], p_amount bigint, p_method text, p_batch uuid, p_reference text DEFAULT NULL, p_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o record;
  v_left bigint := p_amount;
  v_open bigint;
  v_part bigint;
  v_lines jsonb := '[]';
  v_customer text;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN
    RAISE EXCEPTION 'You cannot record payments' USING ERRCODE = '42501';
  END IF;
  IF p_batch IS NULL OR COALESCE(cardinality(p_orders), 0) = 0 THEN RAISE EXCEPTION 'Choose the sales that are paid'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Enter an amount above 0'; END IF;
  IF p_method IS NULL OR p_method NOT IN ('cash', 'mtn_momo', 'airtel_money', 'card', 'bank_transfer') THEN
    RAISE EXCEPTION 'Choose how the customer paid';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('credit-batch:' || p_batch::text, 0));
  IF EXISTS (SELECT 1 FROM public.credit_payments WHERE batch_id = p_batch) THEN
    RETURN jsonb_build_object('repeated', true, 'lines', (SELECT jsonb_agg(jsonb_build_object('order_id', order_id, 'amount', amount))
      FROM public.credit_payments WHERE batch_id = p_batch));
  END IF;
  -- A day closing of these branches waits for the payment, or the payment for the closing.
  FOR o IN SELECT DISTINCT location_id FROM public.orders WHERE id = ANY (p_orders) AND location_id IS NOT NULL ORDER BY 1 LOOP
    PERFORM pg_advisory_xact_lock_shared(hashtextextended('pos-day:' || o.location_id::text, 0));
  END LOOP;
  FOR o IN SELECT * FROM public.orders WHERE id = ANY (p_orders) ORDER BY created_at, id FOR UPDATE LOOP
    IF NOT public.can_access_location(o.location_id) THEN
      RAISE EXCEPTION 'Sale #% belongs to another branch', o.order_number USING ERRCODE = '42501';
    END IF;
    IF v_left = 0 OR o.payment_status NOT IN ('unpaid', 'partial') OR o.status = 'cancelled' THEN CONTINUE; END IF;
    IF o.channel = 'online' AND NOT o.payment_approved AND o.payment_status = 'unpaid' AND o.status NOT IN ('shipped', 'delivered') THEN
      RAISE EXCEPTION 'Approve online order #% on Payment Approvals', o.order_number;
    END IF;
    v_open := o.total - COALESCE((SELECT sum(amount) FROM public.credit_payments WHERE order_id = o.id), 0);
    IF v_open <= 0 THEN CONTINUE; END IF;
    v_part := LEAST(v_left, v_open);
    INSERT INTO public.credit_payments (order_id, amount, payment_method, reference, note, received_by, batch_id, created_at)
      VALUES (o.id, v_part, p_method::public.payment_method, NULLIF(btrim(p_reference), ''), NULLIF(btrim(p_note), ''),
        auth.uid(), p_batch, clock_timestamp());
    v_left := v_left - v_part;
    v_lines := v_lines || jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'amount', v_part, 'left', v_open - v_part);
    v_customer := COALESCE(v_customer, o.guest_name, (SELECT full_name FROM public.profiles WHERE user_id = o.customer_id LIMIT 1));
  END LOOP;
  IF v_left > 0 THEN
    RAISE EXCEPTION 'This is % RWF more than the customer still owes', to_char(v_left, 'FM999,999,999,999');
  END IF;
  PERFORM public.notify_staff('payment', 'Credit payment received',
    to_char(p_amount, 'FM999,999,999,999') || ' RWF' || COALESCE(' from ' || v_customer, ''),
    '/admin/credit', jsonb_build_object('batch_id', p_batch, 'amount', p_amount));
  RETURN jsonb_build_object('repeated', false, 'lines', v_lines);
END;
$$;

-- Takes back a payment that was a mistake, with all its lines. The sales are open again.
CREATE OR REPLACE FUNCTION public.remove_credit_payment(p_payment uuid, p_reason text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
  WITH gone AS (DELETE FROM public.credit_payments WHERE id = p.id OR batch_id = p.batch_id RETURNING *),
  kept AS (
    INSERT INTO public.credit_payments_removed (id, order_id, batch_id, amount, payment_method, reference, note, received_by, received_at, reason, removed_by)
      SELECT id, order_id, batch_id, amount, payment_method::text, reference, note, received_by, created_at, btrim(p_reason), auth.uid() FROM gone
      RETURNING amount)
  SELECT sum(amount) INTO v_total FROM kept;
  IF v_total IS NULL THEN RAISE EXCEPTION 'This payment is already gone'; END IF;
  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_check_credit_payment(), public.tg_credit_sale_follows_payments(), public.tg_notify_credit_payment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.take_credit_payment(uuid[], bigint, text, uuid, text, text), public.remove_credit_payment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.take_credit_payment(uuid[], bigint, text, uuid, text, text), public.remove_credit_payment(uuid, text) TO authenticated;

-- Sales whose payments were saved while the sale itself was not updated.
WITH paid AS (SELECT order_id, sum(amount) AS amount FROM public.credit_payments GROUP BY order_id)
UPDATE public.orders o SET
    payment_status = CASE WHEN paid.amount >= o.total THEN 'paid' ELSE 'partial' END::public.payment_status,
    status = CASE WHEN paid.amount >= o.total AND o.channel = 'in_store' AND o.status = 'pending' THEN 'delivered'::public.order_status ELSE o.status END
  FROM paid WHERE paid.order_id = o.id AND paid.amount > 0 AND o.status <> 'cancelled'
    AND (o.payment_status = 'unpaid' OR (o.payment_status = 'partial' AND paid.amount >= o.total));

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Shows true when everything is in place.
SELECT to_regprocedure('public.take_credit_payment(uuid[],bigint,text,uuid,text,text)') IS NOT NULL
   AND EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'bank_transfer' AND enumtypid = 'public.payment_method'::regtype) AS ready;
