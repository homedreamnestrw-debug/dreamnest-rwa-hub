-- Send documents: a private link for the customer, a deposit, and a history of messages and reminders.
-- Needs 20270101200000_correct_documents.sql. Safe to run more than once.
BEGIN;

ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS deposit bigint NOT NULL DEFAULT 0 CHECK (deposit >= 0);
COMMENT ON COLUMN public.invoices.deposit IS 'What the customer is asked to pay first, on a proforma or an invoice. 0: nothing.';

-- Apart from the document, so opening the link never counts as a change of the document.
CREATE TABLE IF NOT EXISTS public.document_links (
  invoice_id uuid PRIMARY KEY REFERENCES public.invoices(id) ON DELETE CASCADE,
  token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  first_opened_at timestamptz,
  last_opened_at timestamptz,
  reminded_at timestamptz
);
ALTER TABLE public.document_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.document_links FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.document_links TO authenticated;
GRANT ALL ON public.document_links TO service_role;
DROP POLICY IF EXISTS "Team reads links of its documents" ON public.document_links;
CREATE POLICY "Team reads links of its documents" ON public.document_links FOR SELECT TO authenticated
  USING ((public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'staff'))
    AND EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = invoice_id AND public.can_access_location(i.location_id)));

CREATE OR REPLACE FUNCTION public.tg_document_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.document_links (invoice_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_document_link ON public.invoices;
CREATE TRIGGER trg_document_link AFTER INSERT ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.tg_document_link();
INSERT INTO public.document_links (invoice_id) SELECT id FROM public.invoices ON CONFLICT DO NOTHING;

-- What the customer sees on the private link: only what is printed, never the notes of the team.
CREATE OR REPLACE FUNCTION public.get_shared_document(p_token uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  i public.invoices;
  o public.orders;
BEGIN
  SELECT d.* INTO i FROM public.invoices d JOIN public.document_links l ON l.invoice_id = d.id WHERE l.token = p_token;
  IF NOT FOUND THEN RETURN NULL; END IF;
  -- Still being written, or changed after it was sent.
  IF i.status = 'draft' THEN RETURN jsonb_build_object('status', 'draft'); END IF;
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN
    UPDATE public.document_links SET first_opened_at = COALESCE(first_opened_at, now()), last_opened_at = now()
     WHERE token = p_token AND (last_opened_at IS NULL OR last_opened_at < now() - interval '1 minute');
  END IF;
  IF i.order_id IS NOT NULL THEN SELECT * INTO o FROM public.orders WHERE id = i.order_id; END IF;
  RETURN (SELECT jsonb_object_agg(f.key, f.value) FROM jsonb_each(to_jsonb(i)) f
      WHERE f.key IN ('document_number', 'document_type', 'status', 'subtotal', 'discount', 'delivery_fee', 'vat_mode', 'tax_rate', 'tax_amount', 'total', 'deposit', 'due_date',
        'document_date', 'created_at', 'updated_at', 'paid_at', 'cancelled_at', 'notes', 'client_name', 'client_phone', 'client_email', 'client_address', 'client_tin', 'ebm_number'))
    || jsonb_build_object(
      'prepared_by', (SELECT full_name FROM public.profiles WHERE user_id = i.created_by AND (public.has_role(i.created_by, 'admin') OR public.has_role(i.created_by, 'staff')) LIMIT 1),
      'account', (SELECT jsonb_build_object('full_name', full_name, 'phone', phone) FROM public.profiles WHERE user_id = COALESCE(o.customer_id, i.customer_id) LIMIT 1),
      'invoice_items', COALESCE((SELECT jsonb_agg(jsonb_build_object('description', t.description, 'quantity', t.quantity, 'unit_price', t.unit_price, 'total', t.total) ORDER BY t.created_at, t.id)
        FROM public.invoice_items t WHERE t.invoice_id = i.id), '[]'),
      'invoice_payments', COALESCE((SELECT jsonb_agg(jsonb_build_object('amount', p.amount, 'payment_method', p.payment_method, 'created_at', p.created_at))
        FROM public.invoice_payments p WHERE p.invoice_id = i.id AND p.removed_at IS NULL), '[]'),
      'orders', CASE WHEN o.id IS NOT NULL THEN jsonb_build_object('order_number', o.order_number, 'channel', o.channel, 'status', o.status, 'payment_status', o.payment_status,
        'payment_method', o.payment_method, 'payment_approved_at', o.payment_approved_at, 'created_at', o.created_at, 'total', o.total, 'guest_name', o.guest_name, 'guest_phone', o.guest_phone,
        'credit_payments', COALESCE((SELECT jsonb_agg(jsonb_build_object('amount', c.amount, 'payment_method', c.payment_method, 'created_at', c.created_at)) FROM public.credit_payments c WHERE c.order_id = o.id), '[]'),
        'pos_sale_payments', COALESCE((SELECT jsonb_agg(jsonb_build_object('amount', s.amount, 'payment_method', s.payment_method, 'created_at', s.created_at)) FROM public.pos_sale_payments s WHERE s.order_id = o.id), '[]')) END);
END;
$$;

-- The customer says yes on the private link. p_seen is the version they were looking at.
CREATE OR REPLACE FUNCTION public.accept_shared_document(p_token uuid, p_seen timestamptz) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i public.invoices;
BEGIN
  SELECT d.* INTO i FROM public.invoices d JOIN public.document_links l ON l.invoice_id = d.id WHERE l.token = p_token FOR UPDATE OF d;
  IF NOT FOUND THEN RAISE EXCEPTION 'This document no longer exists'; END IF;
  IF i.status = 'accepted' THEN RETURN; END IF;
  IF i.document_type NOT IN ('quote', 'proforma') OR i.status <> 'sent' THEN RAISE EXCEPTION 'This document cannot be accepted any more. Please ask us on WhatsApp.'; END IF;
  IF i.updated_at IS DISTINCT FROM p_seen THEN RAISE EXCEPTION 'We changed this document in the meantime. Please open the link again.'; END IF;
  IF i.due_date < (now() AT TIME ZONE 'Africa/Kigali')::date THEN RAISE EXCEPTION 'This offer has ended. Please ask us for a new one.'; END IF;
  UPDATE public.invoices SET status = 'accepted' WHERE id = i.id;
  -- Nobody of the team did it, also when the customer is signed in.
  UPDATE public.invoice_audit_log SET changed_by = NULL WHERE invoice_id = i.id AND field_name = 'status' AND new_value = 'accepted' AND created_at = now();
  PERFORM public.notify_staff('order', i.document_number || ' was accepted',
    COALESCE(i.client_name || ' accepted ', 'The customer accepted ') || to_char(i.total, 'FM999,999,999,999') || ' RWF',
    '/admin/invoices?open=' || i.id, jsonb_build_object('invoice_id', i.id));
END;
$$;

-- Keeps that a document or a reminder went out. Sending a new document also marks it as sent.
CREATE OR REPLACE FUNCTION public.log_document_message(p_id uuid, p_kind text, p_reminder boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i public.invoices := public.document_for_change(p_id);
BEGIN
  IF i.id IS NULL THEN RAISE EXCEPTION 'This document no longer exists'; END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('whatsapp', 'email') THEN RAISE EXCEPTION 'Choose WhatsApp or email'; END IF;
  INSERT INTO public.invoice_audit_log (invoice_id, field_name, old_value, new_value, changed_by) VALUES (i.id, 'message', CASE WHEN p_reminder THEN 'reminder' END, p_kind, auth.uid());
  IF p_reminder THEN UPDATE public.document_links SET reminded_at = now() WHERE invoice_id = i.id; END IF;
  IF i.status = 'draft' AND i.order_id IS NULL THEN UPDATE public.invoices SET status = 'sent' WHERE id = i.id; END IF;
END;
$$;

-- The deposit is saved and written in the history with the rest of the document.
DO $$
DECLARE
  v_code text := pg_get_functiondef('public.save_document(uuid,jsonb,jsonb,timestamptz)'::regprocedure);
  v_check text := 'SELECT COALESCE(sum(amount), 0) INTO v_paid FROM public.invoice_payments WHERE invoice_id = p_id AND removed_at IS NULL;';
  v_set text := 'tax_amount = v_tax, total = v_total,';
  v_log text := pg_get_functiondef('public.tg_log_document_change()'::regprocedure);
  v_first text := '(''due_date'', OLD.due_date::text, NEW.due_date::text),';
BEGIN
  IF position('deposit' IN v_code) = 0 THEN
    IF position(v_check IN v_code) = 0 OR position(v_set IN v_code) = 0 THEN RAISE EXCEPTION 'save_document is not the expected version, nothing was changed'; END IF;
    v_code := replace(v_code, v_check, 'IF COALESCE((p_doc->>''deposit'')::bigint, 0) < 0 OR COALESCE((p_doc->>''deposit'')::bigint, 0) > v_total THEN RAISE EXCEPTION ''The deposit is more than the total''; END IF;
  ' || v_check);
    EXECUTE replace(v_code, v_set, v_set || ' deposit = CASE WHEN document_type IN (''proforma'', ''invoice'') THEN COALESCE((p_doc->>''deposit'')::bigint, 0) ELSE 0 END,');
  END IF;
  IF position('deposit' IN v_log) = 0 THEN
    IF position(v_first IN v_log) = 0 THEN RAISE EXCEPTION 'tg_log_document_change is not the expected version, nothing was changed'; END IF;
    EXECUTE replace(v_log, v_first, '(''deposit'', OLD.deposit::text, NEW.deposit::text), ' || v_first);
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.tg_document_link(), public.get_shared_document(uuid), public.accept_shared_document(uuid, timestamptz), public.log_document_message(uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_shared_document(uuid), public.accept_shared_document(uuid, timestamptz) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_document_message(uuid, text, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Shows true when everything is in place.
SELECT to_regprocedure('public.get_shared_document(uuid)') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.invoices i LEFT JOIN public.document_links l ON l.invoice_id = i.id WHERE l.token IS NULL)
   AND pg_get_functiondef('public.save_document(uuid,jsonb,jsonb,timestamptz)'::regprocedure) LIKE '%deposit%' AS ready;
