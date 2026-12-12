-- Email campaigns, business contacts and personal catalogue links.
-- Safe to re-run.
--
-- business_contacts      hotels, apartments, offices... collected from public sources
-- campaigns              one promotion email (subject, message, catalogue settings)
-- campaign_recipients    one row per person a campaign goes to; its token is the
--                        personal catalogue link (/c/<token>) and unsubscribe link
--
-- Public (no login) functions, used by the catalogue and unsubscribe pages:
--   get_campaign_catalogue(token)        shows the catalogue and records the visit
--   request_campaign_quote(token, ...)   saves a quote in Invoices and notifies staff
--   unsubscribe_campaign_recipient(token)

-- 1. Business contacts ------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.business_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL,
  contact_name text,
  email text NOT NULL,
  phone text,
  business_type text NOT NULL DEFAULT 'other',
  source text,
  collected_on date DEFAULT current_date,
  notes text,
  unsubscribed_at timestamptz,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS business_contacts_email_key ON public.business_contacts (lower(email));

DROP TRIGGER IF EXISTS trg_business_contacts_updated ON public.business_contacts;
CREATE TRIGGER trg_business_contacts_updated BEFORE UPDATE ON public.business_contacts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2. Campaigns --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  subject text NOT NULL,
  message text NOT NULL DEFAULT '',
  audience text NOT NULL DEFAULT 'business' CHECK (audience IN ('business', 'newsletter')),
  include_catalogue boolean NOT NULL DEFAULT true,
  catalogue_title text,
  product_ids uuid[] NOT NULL DEFAULT '{}',
  price_mode text NOT NULL DEFAULT 'normal' CHECK (price_mode IN ('normal', 'discount', 'hidden')),
  discount_percent numeric NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent < 100),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sending', 'sent')),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

DROP TRIGGER IF EXISTS trg_campaigns_updated ON public.campaigns;
CREATE TRIGGER trg_campaigns_updated BEFORE UPDATE ON public.campaigns
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 3. Recipients -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.campaign_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  business_contact_id uuid REFERENCES public.business_contacts(id) ON DELETE SET NULL,
  email text NOT NULL,
  greeting_name text,
  company_name text,
  token text NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', ''),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'skipped')),
  claimed_at timestamptz,
  error text,
  sent_at timestamptz,
  first_opened_at timestamptz,
  last_opened_at timestamptz,
  open_count integer NOT NULL DEFAULT 0,
  quote_invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL,
  quote_requested_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.campaign_recipients ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
ALTER TABLE public.campaign_recipients DROP CONSTRAINT IF EXISTS campaign_recipients_status_check;
ALTER TABLE public.campaign_recipients ADD CONSTRAINT campaign_recipients_status_check
  CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'skipped'));
CREATE UNIQUE INDEX IF NOT EXISTS campaign_recipients_campaign_email_key
  ON public.campaign_recipients (campaign_id, lower(email));
CREATE INDEX IF NOT EXISTS campaign_recipients_status_idx ON public.campaign_recipients (campaign_id, status);
CREATE INDEX IF NOT EXISTS campaign_recipients_sent_at_idx ON public.campaign_recipients (sent_at);

-- 4. Access: admins only. The public pages go through the functions below.
ALTER TABLE public.business_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_recipients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage business contacts" ON public.business_contacts;
CREATE POLICY "Admins manage business contacts" ON public.business_contacts
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins manage campaigns" ON public.campaigns;
CREATE POLICY "Admins manage campaigns" ON public.campaigns
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins manage campaign recipients" ON public.campaign_recipients;
CREATE POLICY "Admins manage campaign recipients" ON public.campaign_recipients
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

REVOKE ALL ON public.business_contacts, public.campaigns, public.campaign_recipients FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_contacts, public.campaigns, public.campaign_recipients
  TO authenticated, service_role;

-- 4b. The send function claims a batch atomically, so two open admin pages
--     can never email the same person twice. Rows stuck in 'sending' for
--     10 minutes (function crashed) are picked up again.
CREATE OR REPLACE FUNCTION public.claim_campaign_recipients(p_campaign_id uuid, p_limit integer)
RETURNS SETOF public.campaign_recipients
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.campaign_recipients cr
     SET status = 'sending', claimed_at = now()
   WHERE cr.id IN (
     SELECT id FROM public.campaign_recipients
      WHERE campaign_id = p_campaign_id
        AND (status = 'queued' OR (status = 'sending' AND claimed_at < now() - interval '10 minutes'))
      ORDER BY created_at
      LIMIT greatest(p_limit, 0)
      FOR UPDATE SKIP LOCKED
   )
  RETURNING cr.*;
$$;

REVOKE ALL ON FUNCTION public.claim_campaign_recipients(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_campaign_recipients(uuid, integer) TO service_role;

-- 5. Price shown to a campaign recipient
CREATE OR REPLACE FUNCTION public.campaign_price(p_price numeric, p_mode text, p_discount numeric)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE WHEN p_mode = 'discount'
              THEN round(p_price * (1 - coalesce(p_discount, 0) / 100))
              ELSE p_price END;
$$;

-- 6. Catalogue page: products for this link, and record the visit.
CREATE OR REPLACE FUNCTION public.get_campaign_catalogue(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.campaign_recipients%ROWTYPE;
  c public.campaigns%ROWTYPE;
  v_products jsonb;
BEGIN
  SELECT * INTO r FROM public.campaign_recipients WHERE token = p_token;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT * INTO c FROM public.campaigns WHERE id = r.campaign_id;
  IF NOT FOUND OR NOT c.include_catalogue THEN
    RETURN NULL;
  END IF;

  UPDATE public.campaign_recipients
     SET open_count = open_count + 1,
         first_opened_at = coalesce(first_opened_at, now()),
         last_opened_at = now()
   WHERE id = r.id;

  SELECT coalesce(jsonb_agg(p ORDER BY p->>'category', p->>'name'), '[]'::jsonb) INTO v_products
  FROM (
    SELECT jsonb_build_object(
      'id', pr.id,
      'name', pr.name,
      'slug', pr.slug,
      'description', left(coalesce(pr.description, ''), 240),
      'image', (
        SELECT img FROM unnest(coalesce(pr.images, '{}')) AS img
        WHERE NOT (img = ANY (coalesce(pr.hidden_images, '{}')))
        LIMIT 1
      ),
      'category', coalesce(cat.name, ''),
      'price', CASE WHEN c.price_mode = 'hidden' THEN NULL ELSE pr.price END,
      'business_price', CASE WHEN c.price_mode = 'hidden' THEN NULL
                             ELSE public.campaign_price(pr.price, c.price_mode, c.discount_percent) END
    ) AS p
    FROM public.products pr
    LEFT JOIN public.categories cat ON cat.id = pr.category_id
    WHERE pr.is_active
      AND (
        (cardinality(c.product_ids) > 0 AND pr.id = ANY (c.product_ids))
        OR (cardinality(c.product_ids) = 0 AND pr.is_online)
      )
  ) s;

  RETURN jsonb_build_object(
    'greeting_name', coalesce(nullif(r.greeting_name, ''), r.company_name),
    'company_name', r.company_name,
    'email', r.email,
    'title', coalesce(nullif(c.catalogue_title, ''), c.subject),
    'price_mode', c.price_mode,
    'discount_percent', c.discount_percent,
    'quote_requested_at', r.quote_requested_at,
    'products', v_products
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_campaign_catalogue(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_campaign_catalogue(text) TO anon, authenticated, service_role;

-- 7. Quote request from the catalogue page.
--    p_items: [{"product_id": "...", "quantity": 4}, ...]
--    Prices come from the database, never from the browser.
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

  CREATE TEMP TABLE IF NOT EXISTS _quote_lines (description text, quantity int, unit_price numeric) ON COMMIT DROP;
  DELETE FROM _quote_lines;

  INSERT INTO _quote_lines (description, quantity, unit_price)
  SELECT pr.name,
         least(greatest(sum((it->>'quantity')::int), 1), 10000),
         public.campaign_price(pr.price, c.price_mode, c.discount_percent)
  FROM jsonb_array_elements(p_items) it
  JOIN public.products pr ON pr.id = (it->>'product_id')::uuid
  WHERE pr.is_active
    AND coalesce((it->>'quantity')::int, 0) > 0
    AND (
      (cardinality(c.product_ids) > 0 AND pr.id = ANY (c.product_ids))
      OR (cardinality(c.product_ids) = 0 AND pr.is_online)
    )
  GROUP BY pr.id, pr.name, pr.price;

  SELECT count(*), coalesce(sum(quantity * unit_price), 0) INTO v_count, v_subtotal FROM _quote_lines;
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
  SELECT v_invoice_id, description, quantity, unit_price, 0, quantity * unit_price FROM _quote_lines;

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

-- 8. Unsubscribe from a personal link: stops business emails and removes the
--    address from the newsletter list.
CREATE OR REPLACE FUNCTION public.unsubscribe_campaign_recipient(p_token text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.campaign_recipients%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.campaign_recipients WHERE token = p_token;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  UPDATE public.business_contacts SET unsubscribed_at = coalesce(unsubscribed_at, now())
   WHERE id = r.business_contact_id OR lower(email) = lower(r.email);
  DELETE FROM public.newsletter_subscribers WHERE lower(email) = lower(r.email);
  RETURN r.email;
END;
$$;

REVOKE ALL ON FUNCTION public.unsubscribe_campaign_recipient(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unsubscribe_campaign_recipient(text) TO anon, authenticated, service_role;

-- The existing email-based unsubscribe also stops business emails.
CREATE OR REPLACE FUNCTION public.unsubscribe_newsletter(p_email text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.newsletter_subscribers WHERE lower(email) = lower(trim(p_email));
  UPDATE public.business_contacts SET unsubscribed_at = coalesce(unsubscribed_at, now())
   WHERE lower(email) = lower(trim(p_email));
$$;

REVOKE ALL ON FUNCTION public.unsubscribe_newsletter(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unsubscribe_newsletter(text) TO anon, authenticated, service_role;
