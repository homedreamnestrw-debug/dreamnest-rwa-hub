-- Fix: quote requests failed with "DELETE requires a WHERE clause" because
-- Supabase's safeupdate rule blocks the temp-table cleanup. The quote lines
-- are now built in one query instead. Safe to re-run.

CREATE OR REPLACE FUNCTION public.request_campaign_quote(
  p_token text,
  p_items jsonb,
  p_contact_name text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_message text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.campaign_recipients%ROWTYPE;
  c public.campaigns%ROWTYPE;
  v_invoice_id uuid;
  v_number text;
  v_subtotal numeric := 0;
  v_count int;
  v_recent int;
  v_client text;
  v_notes text;
  v_lines jsonb;
BEGIN
  SELECT * INTO r FROM public.campaign_recipients WHERE token = p_token;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This link is not valid.';
  END IF;
  SELECT * INTO c FROM public.campaigns WHERE id = r.campaign_id;
  IF NOT c.include_catalogue THEN
    RAISE EXCEPTION 'This link is not valid.';
  END IF;

  -- Simple flood guard: at most 5 requests per link per day.
  SELECT count(*) INTO v_recent
  FROM public.invoices i
  WHERE i.document_type = 'quote'
    AND i.created_at > now() - interval '1 day'
    AND i.notes LIKE '%[catalogue ' || r.token || ']%';
  IF v_recent >= 5 THEN
    RAISE EXCEPTION 'You have already sent several requests today. We will contact you soon.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Please choose at least one product.';
  END IF;

  -- Quote lines with database prices (no temp table: Supabase blocks DELETE without WHERE).
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'description', l.description, 'quantity', l.quantity, 'unit_price', l.unit_price)), '[]'::jsonb),
         count(*),
         coalesce(sum(l.quantity * l.unit_price), 0)
    INTO v_lines, v_count, v_subtotal
  FROM (
    SELECT pr.name AS description,
           least(greatest(sum((it->>'quantity')::int), 1), 10000) AS quantity,
           public.campaign_price(pr.price, c.price_mode, c.discount_percent) AS unit_price
    FROM jsonb_array_elements(p_items) it
    JOIN public.products pr ON pr.id = (it->>'product_id')::uuid
    WHERE pr.is_active
      AND coalesce((it->>'quantity')::int, 0) > 0
      AND (
        (cardinality(c.product_ids) > 0 AND pr.id = ANY (c.product_ids))
        OR (cardinality(c.product_ids) = 0 AND pr.is_online)
      )
    GROUP BY pr.id, pr.name, pr.price
  ) l;

  IF v_count = 0 THEN
    RAISE EXCEPTION 'Please choose at least one product.';
  END IF;

  v_client := coalesce(nullif(r.company_name, ''), nullif(trim(p_contact_name), ''), r.email);
  v_notes := concat_ws(E'\n\n',
    'Quote requested online from campaign "' || c.name || '".',
    CASE WHEN nullif(trim(p_contact_name), '') IS NOT NULL THEN 'Contact person: ' || left(trim(p_contact_name), 120) END,
    CASE WHEN nullif(trim(p_message), '') IS NOT NULL THEN 'Message: ' || left(trim(p_message), 2000) END,
    CASE WHEN c.price_mode = 'hidden' THEN 'Prices were hidden on the catalogue: check prices before sending this quote.' END,
    '[catalogue ' || r.token || ']'
  );

  INSERT INTO public.invoices (
    document_number, document_type, status, subtotal, tax_rate, tax_amount, discount, total,
    client_name, client_email, client_phone, notes
  ) VALUES (
    -- document_number NULL: the invoices trigger assigns the next quote number
    NULL, 'quote', 'draft', v_subtotal, 0, 0, 0, v_subtotal,
    v_client, r.email, nullif(left(trim(coalesce(p_phone, '')), 40), ''), v_notes
  )
  RETURNING id, document_number INTO v_invoice_id, v_number;

  INSERT INTO public.invoice_items (invoice_id, description, quantity, unit_price, tax, total)
  SELECT v_invoice_id, x.description, x.quantity, x.unit_price, 0, x.quantity * x.unit_price
  FROM jsonb_to_recordset(v_lines) AS x(description text, quantity int, unit_price numeric);

  UPDATE public.campaign_recipients
     SET quote_invoice_id = v_invoice_id, quote_requested_at = now()
   WHERE id = r.id;

  IF r.business_contact_id IS NOT NULL AND nullif(trim(coalesce(p_phone, '')), '') IS NOT NULL THEN
    UPDATE public.business_contacts SET phone = left(trim(p_phone), 40)
     WHERE id = r.business_contact_id AND (phone IS NULL OR phone = '');
  END IF;

  PERFORM public.notify_staff(
    'quote',
    'New quote request from ' || v_client,
    v_count || ' product(s) via catalogue link · ' || v_number,
    '/admin/invoices',
    jsonb_build_object('invoice_id', v_invoice_id, 'campaign_id', c.id)
  );

  RETURN v_number;
END;
$$;

REVOKE ALL ON FUNCTION public.request_campaign_quote(text, jsonb, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_campaign_quote(text, jsonb, text, text, text) TO anon, authenticated, service_role;
