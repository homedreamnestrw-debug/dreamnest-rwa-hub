-- Correct documents: quotes, proformas, invoices and receipts are saved by the database, which works out VAT and totals itself.
-- A document of an order always follows the order. Money on an invoice is a real payment that counts in the till.
-- Needs 20270101180000_day_close_returned_sales.sql. Safe to run more than once.
BEGIN;

ALTER TABLE public.business_settings ADD COLUMN IF NOT EXISTS tin text CHECK (char_length(tin) <= 30);

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS vat_mode text CHECK (vat_mode IN ('added', 'included', 'none')),
  ADD COLUMN IF NOT EXISTS delivery_fee bigint NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  ADD COLUMN IF NOT EXISTS document_date date,
  ADD COLUMN IF NOT EXISTS client_tin text,
  ADD COLUMN IF NOT EXISTS ebm_number text,
  ADD COLUMN IF NOT EXISTS private_note text;
COMMENT ON COLUMN public.invoices.vat_mode IS 'added: VAT comes on top of the subtotal. included: the prices already hold it. none: no VAT.';
COMMENT ON COLUMN public.invoices.private_note IS 'For the team only, never printed or sent.';
ALTER TABLE public.invoice_items
  ADD COLUMN IF NOT EXISTS product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL;

-- Money received on documents that have no order. A payment taken back by mistake stays here with its reason.
CREATE TABLE IF NOT EXISTS public.invoice_payments (
  id uuid PRIMARY KEY,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  location_id uuid REFERENCES public.stock_locations(id) ON DELETE SET NULL,
  amount bigint NOT NULL CHECK (amount > 0),
  payment_method text NOT NULL CHECK (payment_method IN ('cash', 'mtn_momo', 'airtel_money', 'card', 'bank_transfer')),
  reference text CHECK (char_length(reference) <= 100),
  received_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  removed_by uuid,
  remove_reason text
);
CREATE INDEX IF NOT EXISTS idx_invoice_payments_invoice ON public.invoice_payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoice_payments_day ON public.invoice_payments(location_id, created_at);
ALTER TABLE public.invoice_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.invoice_payments TO authenticated;
GRANT ALL ON public.invoice_payments TO service_role;
DROP POLICY IF EXISTS "Team reads invoice payments of its branch" ON public.invoice_payments;
CREATE POLICY "Team reads invoice payments of its branch" ON public.invoice_payments FOR SELECT TO authenticated
  USING ((public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'staff')) AND public.can_access_location(location_id));

-- ---------- Documents that exist already (only the first time) ----------
DROP TRIGGER IF EXISTS trg_log_document_change ON public.invoices;

UPDATE public.invoices i SET document_date = (COALESCE((SELECT o.created_at FROM public.orders o WHERE o.id = i.order_id), i.created_at) AT TIME ZONE 'Africa/Kigali')::date
 WHERE i.document_date IS NULL;
ALTER TABLE public.invoices ALTER COLUMN document_date SET DEFAULT ((now() AT TIME ZONE 'Africa/Kigali')::date);
ALTER TABLE public.invoices ALTER COLUMN document_date SET NOT NULL;

-- What the catalogue wrote for the team was printed on the quote.
UPDATE public.invoices SET private_note = notes, notes = NULL
 WHERE order_id IS NULL AND private_note IS NULL AND notes LIKE '%[catalogue %]%';

-- "Edit" and "Mark Paid" changed the paper of a sale but not the sale. The sale is right.
-- A receipt with a return on it stays as it was given.
CREATE TEMP TABLE wrong_papers ON COMMIT DROP AS
  SELECT i.id, o.id AS order_id, o.subtotal, o.discount_amount, o.tax_amount, o.total
    FROM public.invoices i JOIN public.orders o ON o.id = i.order_id
   WHERE i.vat_mode IS NULL AND i.status <> 'cancelled' AND o.status <> 'cancelled' AND i.total <> o.total
     AND NOT EXISTS (SELECT 1 FROM public.order_returns r WHERE r.order_id = o.id);
UPDATE public.invoices i SET subtotal = w.subtotal, discount = w.discount_amount, tax_amount = w.tax_amount, total = w.total
  FROM wrong_papers w WHERE w.id = i.id;
DELETE FROM public.invoice_items t USING wrong_papers w
 WHERE t.invoice_id = w.id AND EXISTS (SELECT 1 FROM public.order_items x WHERE x.order_id = w.order_id);
INSERT INTO public.invoice_items (invoice_id, description, quantity, unit_price, total)
  SELECT w.id, COALESCE(p.name, 'Product') || COALESCE(', ' || v.variant_name, ''), x.quantity, x.unit_price, x.total
    FROM wrong_papers w JOIN public.order_items x ON x.order_id = w.order_id
    LEFT JOIN public.products p ON p.id = x.product_id LEFT JOIN public.product_variants v ON v.id = x.variant_id;
UPDATE public.invoices i SET
    status = CASE WHEN o.payment_status IN ('paid', 'refunded') THEN 'paid' ELSE 'sent' END::public.document_status,
    paid_at = CASE WHEN o.payment_status IN ('paid', 'refunded') THEN COALESCE(i.paid_at, o.payment_approved_at, o.created_at) END
  FROM public.orders o
 WHERE o.id = i.order_id AND i.vat_mode IS NULL AND i.document_type IN ('receipt', 'invoice') AND i.status <> 'cancelled' AND o.status <> 'cancelled'
   AND (i.status = 'paid') IS DISTINCT FROM (o.payment_status IN ('paid', 'refunded'));

-- Delivery and VAT of online orders were missing on their papers.
UPDATE public.invoices i SET delivery_fee = o.delivery_fee
  FROM public.orders o WHERE o.id = i.order_id AND i.vat_mode IS NULL AND o.delivery_fee > 0
   AND i.total = i.subtotal + o.delivery_fee - i.discount;
UPDATE public.invoices i SET tax_rate = s.vat_percentage,
    tax_amount = round((i.subtotal + i.delivery_fee) * s.vat_percentage / (100 + s.vat_percentage))
  FROM public.orders o, (SELECT vat_percentage FROM public.business_settings LIMIT 1) s
 WHERE o.id = i.order_id AND i.vat_mode IS NULL AND o.channel = 'online' AND i.tax_amount = 0;
UPDATE public.invoices SET vat_mode = CASE
    WHEN tax_amount = 0 THEN 'none'
    WHEN order_id IS NULL AND total = subtotal + tax_amount - discount THEN 'added'
    ELSE 'included' END
 WHERE vat_mode IS NULL;
-- What the POS and the catalogue save has VAT in its prices.
ALTER TABLE public.invoices ALTER COLUMN vat_mode SET DEFAULT 'included';
ALTER TABLE public.invoices ALTER COLUMN vat_mode SET NOT NULL;

-- ---------- Saving ----------

-- src/lib/documents.ts works it out the same way for the preview.
CREATE OR REPLACE FUNCTION public.document_vat(p_base bigint, p_mode text, p_rate numeric) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE p_mode WHEN 'added' THEN round(p_base * p_rate / 100) WHEN 'included' THEN round(p_base * p_rate / (100 + p_rate)) ELSE 0 END::bigint;
$$;

CREATE OR REPLACE FUNCTION public.document_for_change(p_id uuid) RETURNS public.invoices
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i public.invoices;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN
    RAISE EXCEPTION 'You cannot change documents' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO i FROM public.invoices WHERE id = p_id FOR UPDATE;
  IF FOUND AND NOT public.can_access_location(i.location_id) THEN
    RAISE EXCEPTION 'This document belongs to another branch' USING ERRCODE = '42501';
  END IF;
  RETURN i;
END;
$$;

-- Saves a new document, or changes one. p_id is made by the page, so pressing Save twice makes one document.
-- p_seen is the updated_at the page knew, so nobody overwrites the change of a colleague.
-- On a paid document, or one that belongs to an order, only the customer's details, the EBM number and the private note change.
CREATE OR REPLACE FUNCTION public.save_document(p_id uuid, p_doc jsonb, p_items jsonb, p_seen timestamptz DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  i public.invoices;
  v_new boolean;
  v_type text := p_doc->>'document_type';
  v_mode text := p_doc->>'vat_mode';
  v_rate numeric := COALESCE((p_doc->>'tax_rate')::numeric, 0);
  v_discount bigint := COALESCE((p_doc->>'discount')::bigint, 0);
  v_delivery bigint := COALESCE((p_doc->>'delivery_fee')::bigint, 0);
  v_goods bigint;
  v_tax bigint;
  v_total bigint;
  v_paid bigint;
  v_before text;
  v_after text;
BEGIN
  IF p_id IS NULL THEN RAISE EXCEPTION 'Please reload the page'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('document:' || p_id::text, 0));
  i := public.document_for_change(p_id);
  v_new := i.id IS NULL;
  IF v_new AND p_seen IS NOT NULL THEN RAISE EXCEPTION 'This document no longer exists'; END IF;
  -- The answer to the first try got lost: it is saved already.
  IF NOT v_new AND p_seen IS NULL THEN RETURN p_id; END IF;
  IF NOT v_new AND i.updated_at IS DISTINCT FROM p_seen THEN RAISE EXCEPTION 'Somebody else changed this document. Please open it again.'; END IF;
  IF i.status = 'cancelled' THEN RAISE EXCEPTION 'A cancelled document does not change any more'; END IF;

  IF v_new THEN
    IF v_type IS NULL OR v_type NOT IN ('quote', 'proforma', 'invoice') THEN RAISE EXCEPTION 'Choose a quote, a proforma or an invoice'; END IF;
    INSERT INTO public.invoices (id, document_number, document_type, status, created_by) VALUES (p_id, 'AUTO', v_type::public.document_type, 'draft', auth.uid());
  END IF;
  UPDATE public.invoices SET
    client_name = NULLIF(btrim(left(p_doc->>'client_name', 200)), ''), client_phone = NULLIF(btrim(left(p_doc->>'client_phone', 40)), ''),
    client_email = NULLIF(btrim(left(p_doc->>'client_email', 200)), ''), client_address = NULLIF(btrim(left(p_doc->>'client_address', 500)), ''),
    client_tin = NULLIF(btrim(left(p_doc->>'client_tin', 30)), ''), ebm_number = NULLIF(btrim(left(p_doc->>'ebm_number', 60)), ''),
    private_note = NULLIF(btrim(left(p_doc->>'private_note', 4000)), '')
   WHERE id = p_id;
  IF i.order_id IS NOT NULL OR i.status = 'paid' THEN RETURN p_id; END IF;

  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0 THEN RAISE EXCEPTION 'Add at least one product'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_to_recordset(p_items) x(description text, quantity integer, unit_price bigint)
      WHERE NULLIF(btrim(x.description), '') IS NULL OR COALESCE(x.quantity, 0) <= 0 OR COALESCE(x.unit_price, -1) < 0) THEN
    RAISE EXCEPTION 'Every product needs a name, a quantity and a price';
  END IF;
  IF v_mode IS NULL OR v_mode NOT IN ('added', 'included', 'none') OR v_rate < 0 OR v_rate > 100 THEN RAISE EXCEPTION 'Choose what to do with VAT'; END IF;
  SELECT sum(x.quantity::bigint * x.unit_price) INTO v_goods FROM jsonb_to_recordset(p_items) x(quantity integer, unit_price bigint);
  IF v_discount < 0 OR v_discount > v_goods THEN RAISE EXCEPTION 'The discount is more than the products cost'; END IF;
  IF v_delivery < 0 THEN RAISE EXCEPTION 'Delivery cannot be below 0'; END IF;
  v_tax := public.document_vat(v_goods - v_discount + v_delivery, v_mode, v_rate);
  v_total := v_goods - v_discount + v_delivery + CASE WHEN v_mode = 'added' THEN v_tax ELSE 0 END;
  SELECT COALESCE(sum(amount), 0) INTO v_paid FROM public.invoice_payments WHERE invoice_id = p_id AND removed_at IS NULL;
  IF v_total < v_paid THEN RAISE EXCEPTION 'The customer already paid %, more than this total', to_char(v_paid, 'FM999,999,999,999'); END IF;

  SELECT string_agg(quantity || ' × ' || description || ' at ' || unit_price, ', ' ORDER BY created_at, id) INTO v_before FROM public.invoice_items WHERE invoice_id = p_id;
  DELETE FROM public.invoice_items WHERE invoice_id = p_id;
  -- One moment later for each line, so they keep their order.
  INSERT INTO public.invoice_items (invoice_id, description, quantity, unit_price, total, product_id, variant_id, created_at)
    SELECT p_id, btrim(left(x.item->>'description', 500)), (x.item->>'quantity')::integer, (x.item->>'unit_price')::bigint,
        (x.item->>'quantity')::bigint * (x.item->>'unit_price')::bigint, pr.id, va.id, now() + x.n * interval '1 millisecond'
      FROM jsonb_array_elements(p_items) WITH ORDINALITY x(item, n)
      LEFT JOIN public.products pr ON pr.id = NULLIF(x.item->>'product_id', '')::uuid
      LEFT JOIN public.product_variants va ON va.id = NULLIF(x.item->>'variant_id', '')::uuid AND va.product_id = pr.id;
  SELECT string_agg(quantity || ' × ' || description || ' at ' || unit_price, ', ' ORDER BY created_at, id) INTO v_after FROM public.invoice_items WHERE invoice_id = p_id;
  IF NOT v_new AND v_before IS DISTINCT FROM v_after THEN
    INSERT INTO public.invoice_audit_log (invoice_id, field_name, old_value, new_value, changed_by) VALUES (p_id, 'products', v_before, v_after, auth.uid());
  END IF;
  UPDATE public.invoices SET
    subtotal = v_goods, discount = v_discount, delivery_fee = v_delivery, vat_mode = v_mode, tax_rate = CASE WHEN v_mode = 'none' THEN 0 ELSE v_rate END,
    tax_amount = v_tax, total = v_total, due_date = NULLIF(p_doc->>'due_date', '')::date, notes = NULLIF(btrim(left(p_doc->>'notes', 4000)), ''),
    -- An answer was given to the earlier version, so the new one has to be sent again. A payment that covers the new total closes it.
    status = CASE WHEN v_paid > 0 AND v_paid = v_total THEN 'paid' WHEN status IN ('accepted', 'declined', 'expired') THEN 'draft' ELSE status::text END::public.document_status,
    paid_at = CASE WHEN v_paid > 0 AND v_paid = v_total THEN now() END
   WHERE id = p_id;
  RETURN p_id;
END;
$$;

-- The invoice or receipt of an order, made once. Everything on it comes from the order.
CREATE OR REPLACE FUNCTION public.make_order_document(p_order uuid, p_type text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders;
  v_id uuid;
  v_rate numeric;
  v_tax bigint;
  v_card bigint;
  v_paid boolean;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN
    RAISE EXCEPTION 'You cannot make documents' USING ERRCODE = '42501';
  END IF;
  IF p_type IS NULL OR p_type NOT IN ('invoice', 'receipt') THEN RAISE EXCEPTION 'Choose an invoice or a receipt'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR NOT public.can_access_location(o.location_id) THEN RAISE EXCEPTION 'Order not found'; END IF;
  SELECT id INTO v_id FROM public.invoices WHERE order_id = o.id AND document_type = p_type::public.document_type ORDER BY created_at LIMIT 1;
  IF FOUND THEN RETURN v_id; END IF;
  IF o.status = 'cancelled' OR o.payment_status = 'refunded' THEN RAISE EXCEPTION 'Order #% was cancelled or returned', o.order_number; END IF;
  v_paid := o.payment_status = 'paid';
  SELECT COALESCE((SELECT vat_percentage FROM public.business_settings LIMIT 1), 0) INTO v_rate;
  IF o.channel = 'online' THEN
    -- An eGift Card is a way to pay, so the VAT is on the goods and the delivery.
    SELECT COALESCE(sum(amount_used), 0) INTO v_card FROM public.voucher_redemptions WHERE order_id = o.id AND returned_at IS NULL;
    v_tax := public.document_vat(o.total + v_card, 'included', v_rate);
  ELSE
    v_tax := COALESCE(NULLIF(o.tax_amount, 0), public.document_vat(o.total, 'included', v_rate));
  END IF;
  INSERT INTO public.invoices (document_number, document_type, order_id, customer_id, subtotal, discount, delivery_fee, vat_mode, tax_rate, tax_amount, total,
      status, paid_at, document_date, location_id, client_name, client_phone, client_email, client_address, client_tin, notes, created_by)
    SELECT 'AUTO', p_type::public.document_type, o.id, o.customer_id, o.subtotal, o.discount_amount, o.delivery_fee,
      CASE WHEN v_tax > 0 THEN 'included' ELSE 'none' END, CASE WHEN v_tax > 0 THEN v_rate ELSE 0 END, v_tax, o.total,
      CASE WHEN v_paid THEN 'paid' ELSE 'sent' END::public.document_status, CASE WHEN v_paid THEN COALESCE(o.payment_approved_at, now()) END,
      (o.created_at AT TIME ZONE 'Africa/Kigali')::date, o.location_id,
      COALESCE(NULLIF(btrim(o.guest_name), ''), a.full_name), COALESCE(NULLIF(btrim(o.guest_phone), ''), a.phone), o.guest_email,
      CASE WHEN o.delivery_method IS DISTINCT FROM 'pickup' THEN NULLIF(concat_ws(', ', NULLIF(o.shipping_address, ''), NULLIF(o.shipping_city, '')), '') END,
      (SELECT NULLIF(btrim(left(c.tin, 30)), '') FROM public.contacts c WHERE c.phone = o.guest_phone AND NULLIF(btrim(c.tin), '') IS NOT NULL LIMIT 1),
      CASE WHEN o.channel = 'in_store' THEN o.notes END, auth.uid()
    FROM (SELECT 1) one LEFT JOIN LATERAL (SELECT full_name, phone FROM public.profiles WHERE user_id = o.customer_id LIMIT 1) a ON true
    RETURNING id INTO v_id;
  -- A line without pieces is the part of the price that the shop kept after a return.
  INSERT INTO public.invoice_items (invoice_id, description, quantity, unit_price, total, product_id, variant_id, created_at)
    SELECT v_id, COALESCE(p.name, 'Product') || COALESCE(', ' || v.variant_name, '') || CASE WHEN x.quantity = 0 THEN ' (returned, part of the price kept)' ELSE '' END,
      GREATEST(x.quantity, 1), CASE WHEN x.quantity = 0 THEN x.total ELSE x.unit_price END, x.total, p.id, v.id,
      now() + row_number() OVER (ORDER BY x.created_at, x.id) * interval '1 millisecond'
      FROM public.order_items x LEFT JOIN public.products p ON p.id = x.product_id LEFT JOIN public.product_variants v ON v.id = x.variant_id
     WHERE x.order_id = o.id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_document_status(p_id uuid, p_status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i public.invoices := public.document_for_change(p_id);
BEGIN
  IF i.id IS NULL THEN RAISE EXCEPTION 'This document no longer exists'; END IF;
  IF i.status::text = p_status THEN RETURN; END IF;
  IF i.order_id IS NOT NULL OR i.status IN ('paid', 'cancelled') THEN RAISE EXCEPTION '% is already closed', i.document_number; END IF;
  IF p_status = 'sent' OR (p_status IN ('accepted', 'declined') AND i.document_type IN ('quote', 'proforma')) THEN
    UPDATE public.invoices SET status = p_status::public.document_status WHERE id = p_id;
  ELSE
    RAISE EXCEPTION 'This is not possible for %', i.document_number;
  END IF;
END;
$$;

-- p_id is made by the page, so pressing Save twice records the money once.
CREATE OR REPLACE FUNCTION public.take_invoice_payment(p_id uuid, p_invoice uuid, p_amount bigint, p_method text, p_reference text DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  i public.invoices;
  v_paid bigint;
BEGIN
  IF p_id IS NULL THEN RAISE EXCEPTION 'Please reload the page'; END IF;
  -- A day closing of this branch waits for the payment, or the payment for the closing.
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('pos-day:' || location_id::text, 0)) FROM public.invoices WHERE id = p_invoice AND location_id IS NOT NULL;
  i := public.document_for_change(p_invoice);
  IF i.id IS NULL THEN RAISE EXCEPTION 'This document no longer exists'; END IF;
  SELECT COALESCE(sum(amount), 0) INTO v_paid FROM public.invoice_payments WHERE invoice_id = i.id AND removed_at IS NULL;
  IF EXISTS (SELECT 1 FROM public.invoice_payments WHERE id = p_id) THEN RETURN i.total - v_paid; END IF;
  IF i.order_id IS NOT NULL THEN RAISE EXCEPTION 'This document belongs to an order. Take the payment on the order.'; END IF;
  IF i.document_type = 'quote' THEN RAISE EXCEPTION 'A quote cannot be paid. Make an invoice or a proforma first.'; END IF;
  IF i.status IN ('paid', 'cancelled') THEN RAISE EXCEPTION '% is already closed', i.document_number; END IF;
  IF p_method IS NULL OR p_method NOT IN ('cash', 'mtn_momo', 'airtel_money', 'card', 'bank_transfer') THEN RAISE EXCEPTION 'Choose how the customer paid'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Enter an amount above 0'; END IF;
  IF p_amount > i.total - v_paid THEN RAISE EXCEPTION 'This is more than what is still open on %', i.document_number; END IF;
  INSERT INTO public.invoice_payments (id, invoice_id, location_id, amount, payment_method, reference, received_by, created_at)
    VALUES (p_id, i.id, i.location_id, p_amount, p_method, NULLIF(btrim(p_reference), ''), auth.uid(), clock_timestamp());
  UPDATE public.invoices SET
    status = CASE WHEN v_paid + p_amount = i.total THEN 'paid' WHEN i.status = 'draft' THEN 'sent' ELSE i.status::text END::public.document_status,
    paid_at = CASE WHEN v_paid + p_amount = i.total THEN now() END
   WHERE id = i.id;
  PERFORM public.notify_staff('payment', 'Invoice payment received',
    to_char(p_amount, 'FM999,999,999,999') || ' RWF on ' || i.document_number || COALESCE(' from ' || i.client_name, ''),
    '/admin/invoices', jsonb_build_object('invoice_id', i.id, 'amount', p_amount));
  RETURN i.total - v_paid - p_amount;
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_invoice_payment(p_payment uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p public.invoice_payments;
  i public.invoices;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only an admin can remove a payment' USING ERRCODE = '42501'; END IF;
  IF char_length(btrim(COALESCE(p_reason, ''))) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'Write why the payment is removed'; END IF;
  SELECT * INTO p FROM public.invoice_payments WHERE id = p_payment;
  i := public.document_for_change(p.invoice_id);
  UPDATE public.invoice_payments SET removed_at = now(), removed_by = auth.uid(), remove_reason = btrim(p_reason) WHERE id = p_payment AND removed_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'This payment is already gone'; END IF;
  UPDATE public.invoices SET status = 'sent', paid_at = NULL WHERE id = i.id AND status = 'paid';
END;
$$;

-- The reason is for the shop, so it no longer goes into the notes that are printed.
CREATE OR REPLACE FUNCTION public.cancel_invoice(p_invoice_id uuid, p_reason text, p_restore_stock boolean DEFAULT true) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  i public.invoices := public.document_for_change(p_invoice_id);
  v_reason text := btrim(COALESCE(p_reason, ''));
BEGIN
  IF char_length(v_reason) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Cancellation reason must be between 3 and 500 characters'; END IF;
  IF i.id IS NULL THEN RAISE EXCEPTION 'Document not found'; END IF;
  IF i.status = 'cancelled' THEN RAISE EXCEPTION 'Document is already cancelled'; END IF;
  IF i.order_id IS NOT NULL THEN RETURN public.cancel_order(i.order_id, v_reason, p_restore_stock); END IF;
  IF EXISTS (SELECT 1 FROM public.invoice_payments WHERE invoice_id = i.id AND removed_at IS NULL) THEN
    RAISE EXCEPTION 'Money was received on %. An admin has to remove the payment first.', i.document_number;
  END IF;
  UPDATE public.invoices SET status = 'cancelled', cancellation_reason = v_reason, cancelled_at = now(), cancelled_by = auth.uid() WHERE id = i.id;
  RETURN jsonb_build_object('invoiceId', i.id, 'documentNumber', i.document_number, 'stockDeducted', false, 'stockRestored', false, 'restoredItems', 0);
END;
$$;

-- What changed on a document, written by the database. A cancellation is written by tg_sync_invoice_cancellation.
CREATE OR REPLACE FUNCTION public.tg_log_document_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.invoice_audit_log (invoice_id, field_name, old_value, new_value, changed_by)
    SELECT NEW.id, f.name, f.was, f.is_now, auth.uid() FROM (VALUES
      ('status', OLD.status::text, NEW.status::text), ('total', OLD.total::text, NEW.total::text), ('discount', OLD.discount::text, NEW.discount::text),
      ('delivery_fee', OLD.delivery_fee::text, NEW.delivery_fee::text), ('vat_mode', OLD.vat_mode, NEW.vat_mode), ('tax_rate', OLD.tax_rate::text, NEW.tax_rate::text),
      ('due_date', OLD.due_date::text, NEW.due_date::text), ('notes', OLD.notes, NEW.notes), ('private_note', OLD.private_note, NEW.private_note),
      ('client_name', OLD.client_name, NEW.client_name), ('client_phone', OLD.client_phone, NEW.client_phone), ('client_email', OLD.client_email, NEW.client_email),
      ('client_address', OLD.client_address, NEW.client_address), ('client_tin', OLD.client_tin, NEW.client_tin), ('ebm_number', OLD.ebm_number, NEW.ebm_number)
    ) f(name, was, is_now)
    WHERE f.was IS DISTINCT FROM f.is_now AND NOT (f.name = 'status' AND f.is_now = 'cancelled')
      -- The first save of a new document is not a change.
      AND OLD.created_at IS DISTINCT FROM now();
  RETURN NULL;
END;
$$;
CREATE TRIGGER trg_log_document_change AFTER UPDATE ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.tg_log_document_change();

-- The calendar called the last day of a quote "Invoice due".
CREATE OR REPLACE FUNCTION public.tg_calendar_invoice_due() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM public.calendar_events WHERE is_system AND linked_entity_type = 'invoice' AND linked_entity_id = NEW.id;
  IF NEW.due_date IS NOT NULL AND NEW.status NOT IN ('paid', 'cancelled', 'accepted', 'declined') THEN
    INSERT INTO public.calendar_events (title, event_type, start_date, all_day, color, priority, status, is_system, linked_entity_type, linked_entity_id, is_recurring, recurrence_interval, recurrence_days_of_week, attachments)
    VALUES (CASE NEW.document_type WHEN 'quote' THEN 'Quote ends: ' WHEN 'proforma' THEN 'Proforma ends: ' ELSE 'Invoice due: ' END || NEW.document_number || COALESCE(' – ' || NEW.client_name, ''),
      'invoice', NEW.due_date, true, '#B45309', 'high', 'pending', true, 'invoice', NEW.id, false, 1, '{}', '{}');
  END IF;
  RETURN NEW;
END;
$$;

-- A sale at the POS makes its receipt the same way as everywhere else, because nobody writes in the documents directly any more.
DO $$
DECLARE
  v_code text := pg_get_functiondef((SELECT oid FROM pg_proc WHERE proname = 'complete_pos_sale' AND pronamespace = 'public'::regnamespace));
  v_from integer := position('INSERT INTO public.invoices(' IN v_code);
  v_to integer := position('IF p_initial_payment > 0 THEN' IN v_code);
  v_end text := 'RETURN QUERY SELECT v_order.id';
BEGIN
  IF position('make_order_document' IN v_code) > 0 THEN RETURN; END IF;
  IF v_from = 0 OR v_to < v_from OR position(v_end IN v_code) = 0 THEN RAISE EXCEPTION 'complete_pos_sale is not the expected version, nothing was changed'; END IF;
  v_code := left(v_code, v_from - 1) || substr(v_code, v_to);
  EXECUTE replace(v_code, v_end, 'v_receipt := public.make_order_document(v_order.id, ''receipt'');
  ' || v_end);
END $$;

-- Quotes asked for on a catalogue: the notes for the team stay private, and the VAT in the prices is worked out.
DO $$
DECLARE
  v_code text := pg_get_functiondef((SELECT oid FROM pg_proc WHERE proname = 'request_campaign_quote' AND pronamespace = 'public'::regnamespace));
  v_pair text[];
BEGIN
  IF position('private_note' IN v_code) > 0 THEN RETURN; END IF;
  FOREACH v_pair SLICE 1 IN ARRAY ARRAY[
    ['AND i.notes LIKE', 'AND i.private_note LIKE'],
    ['client_name, client_email, client_phone, notes', 'client_name, client_email, client_phone, private_note'],
    ['v_subtotal, 0, 0, 0, v_subtotal,', 'v_subtotal, COALESCE((SELECT vat_percentage FROM public.business_settings LIMIT 1), 0),
    public.document_vat(v_subtotal::bigint, ''included'', COALESCE((SELECT vat_percentage FROM public.business_settings LIMIT 1), 0)), 0, v_subtotal,']
  ] LOOP
    IF position(v_pair[1] IN v_code) = 0 THEN RAISE EXCEPTION 'request_campaign_quote is not the expected version, nothing was changed'; END IF;
    v_code := replace(v_code, v_pair[1], v_pair[2]);
  END LOOP;
  EXECUTE v_code;
END $$;

-- The day at the till, now with the money received on invoices.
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
  -- Paid later: credit sales, and invoices written by hand.
  SELECT COALESCE(jsonb_object_agg(m, a), '{}') INTO v_credit FROM (
    SELECT x.m, sum(x.a) AS a FROM (
      SELECT c.payment_method::text AS m, c.amount AS a
        FROM public.credit_payments c JOIN public.orders o ON o.id = c.order_id
       WHERE o.location_id = p_location AND c.created_at > v_from AND c.created_at <= v_to AND o.status <> 'cancelled'
      UNION ALL
      SELECT p.payment_method, p.amount FROM public.invoice_payments p
       WHERE p.location_id = p_location AND p.removed_at IS NULL AND p.created_at > v_from AND p.created_at <= v_to
    ) x GROUP BY x.m) s;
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

-- ---------- Rights ----------
-- Everything above is the only way to change a document. Customers never read these tables: they hold notes for the team.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.invoices, public.invoice_items, public.invoice_audit_log FROM anon, authenticated;
DROP POLICY IF EXISTS "Customers can view own invoices" ON public.invoices;
DROP POLICY IF EXISTS "Customers can view own invoice items" ON public.invoice_items;
REVOKE ALL ON FUNCTION public.document_vat(bigint, text, numeric), public.document_for_change(uuid), public.tg_log_document_change(), public.tg_calendar_invoice_due() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_document(uuid, jsonb, jsonb, timestamptz), public.make_order_document(uuid, text), public.set_document_status(uuid, text),
  public.take_invoice_payment(uuid, uuid, bigint, text, text), public.remove_invoice_payment(uuid, text), public.cancel_invoice(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_document(uuid, jsonb, jsonb, timestamptz), public.make_order_document(uuid, text), public.set_document_status(uuid, text),
  public.take_invoice_payment(uuid, uuid, bigint, text, text), public.remove_invoice_payment(uuid, text), public.cancel_invoice(uuid, text, boolean) TO authenticated;

-- The TIN is printed on every document.
DROP FUNCTION IF EXISTS public.get_public_business_settings();
CREATE FUNCTION public.get_public_business_settings()
RETURNS TABLE(
  address text, business_name text, city text, country text, created_at timestamptz, currency text, email text, id uuid,
  logo_url text, loyalty_points_rate numeric, loyalty_redemption_rate numeric, loyalty_tiers jsonb, phone text, tagline text,
  updated_at timestamptz, vat_percentage numeric, whatsapp_number text, receipt_header text, receipt_footer text,
  receipt_logo_url text, shop_enabled boolean, vouchers_enabled boolean, delivery_fee bigint,
  free_delivery_from bigint, pay_code text, pay_code_name text, opening_hours jsonb, tin text
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT address, business_name, city, country, created_at, currency, email, id,
    logo_url, loyalty_points_rate, loyalty_redemption_rate, loyalty_tiers, phone, tagline,
    updated_at, vat_percentage, whatsapp_number, receipt_header, receipt_footer,
    receipt_logo_url, shop_enabled, vouchers_enabled, delivery_fee,
    free_delivery_from, pay_code, pay_code_name, opening_hours, tin
  FROM public.business_settings LIMIT 1;
$$;
GRANT EXECUTE ON FUNCTION public.get_public_business_settings() TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Shows true when everything is in place.
SELECT to_regclass('public.invoice_payments') IS NOT NULL
   AND to_regprocedure('public.save_document(uuid,jsonb,jsonb,timestamptz)') IS NOT NULL
   AND NOT has_table_privilege('authenticated', 'public.invoices', 'UPDATE')
   AND pg_get_functiondef('public.pos_day_summary(uuid)'::regprocedure) LIKE '%invoice_payments%' AS ready;
