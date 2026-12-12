-- Tests for business contacts, campaigns, the catalogue link, quote requests
-- and unsubscribe. Creates its own fixtures and rolls everything back.
DO $tests$
DECLARE
  v_admin uuid;
  v_staff uuid;
  v_p1 uuid;
  v_p2 uuid;
  v_hidden uuid;
  v_contact uuid;
  v_campaign uuid;
  v_token text;
  v_cat jsonb;
  v_number text;
  v_inv record;
  v_n int;
  v_sfx text := substr(md5(random()::text), 1, 8);
BEGIN
  BEGIN
    INSERT INTO auth.users(email) VALUES ('admin-' || v_sfx || '@example.com') RETURNING id INTO v_admin;
    INSERT INTO auth.users(email) VALUES ('staff-' || v_sfx || '@example.com') RETURNING id INTO v_staff;
    INSERT INTO public.user_roles(user_id, role) VALUES (v_admin, 'admin'), (v_staff, 'staff');

    INSERT INTO public.products(name, slug, price, stock_quantity, is_active, is_online)
      VALUES ('Hotel sheet set', 'camp-a-' || v_sfx, 50000, 5, true, true) RETURNING id INTO v_p1;
    INSERT INTO public.products(name, slug, price, stock_quantity, is_active, is_online)
      VALUES ('Duvet', 'camp-b-' || v_sfx, 80000, 5, true, true) RETURNING id INTO v_p2;
    INSERT INTO public.products(name, slug, price, stock_quantity, is_active, is_online)
      VALUES ('Not in campaign', 'camp-c-' || v_sfx, 1000, 5, true, true) RETURNING id INTO v_hidden;

    -- 1. Staff (non-admin) cannot see business contacts; admin can add them.
    PERFORM set_config('request.jwt.claim.sub', v_staff::text, true);
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO v_n FROM public.business_contacts;
    BEGIN
      INSERT INTO public.business_contacts(company_name, email) VALUES ('Sneaky', 'x-' || v_sfx || '@example.com');
      RAISE EXCEPTION 'staff insert should fail';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RESET ROLE;

    PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
    SET LOCAL ROLE authenticated;
    INSERT INTO public.business_contacts(company_name, contact_name, email, business_type, source)
      VALUES ('Kigali Heights Apartments', 'Jean', 'Hotel-' || v_sfx || '@Example.com', 'apartment', 'Website')
      RETURNING id INTO v_contact;
    INSERT INTO public.campaigns(name, subject, message, product_ids, price_mode, discount_percent)
      VALUES ('Test', 'Offer for {company}', 'Hello', ARRAY[v_p1, v_p2], 'discount', 10)
      RETURNING id INTO v_campaign;
    INSERT INTO public.campaign_recipients(campaign_id, business_contact_id, email, greeting_name, company_name)
      VALUES (v_campaign, v_contact, 'hotel-' || v_sfx || '@example.com', 'Jean', 'Kigali Heights Apartments')
      RETURNING token INTO v_token;
    RESET ROLE;

    -- Duplicate email in the contact list is refused (case-insensitive).
    BEGIN
      INSERT INTO public.business_contacts(company_name, email) VALUES ('Dup', 'HOTEL-' || v_sfx || '@example.com');
      RAISE EXCEPTION 'duplicate contact should fail';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    -- 2. Anonymous visitor opens the catalogue: only campaign products, discounted.
    PERFORM set_config('request.jwt.claim.sub', '', true);
    SET LOCAL ROLE anon;
    v_cat := public.get_campaign_catalogue(v_token);
    RESET ROLE;
    IF v_cat IS NULL THEN RAISE EXCEPTION 'catalogue missing'; END IF;
    IF jsonb_array_length(v_cat->'products') <> 2 THEN RAISE EXCEPTION 'expected 2 products, got %', v_cat->'products'; END IF;
    IF (SELECT (p->>'business_price')::numeric FROM jsonb_array_elements(v_cat->'products') p WHERE p->>'id' = v_p1::text) <> 45000 THEN
      RAISE EXCEPTION 'discount not applied';
    END IF;
    IF v_cat->>'greeting_name' <> 'Jean' THEN RAISE EXCEPTION 'greeting wrong'; END IF;
    SELECT open_count INTO v_n FROM public.campaign_recipients WHERE token = v_token;
    IF v_n <> 1 THEN RAISE EXCEPTION 'open not recorded'; END IF;

    -- Anonymous cannot read the tables directly.
    SET LOCAL ROLE anon;
    BEGIN
      PERFORM 1 FROM public.campaign_recipients;
      RAISE EXCEPTION 'anon should not read recipients';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RESET ROLE;

    IF public.get_campaign_catalogue('nope') IS NOT NULL THEN RAISE EXCEPTION 'bad token should return null'; END IF;

    -- 3. Quote request: server prices, products outside the campaign ignored.
    SET LOCAL ROLE anon;
    v_number := public.request_campaign_quote(
      v_token,
      jsonb_build_array(
        jsonb_build_object('product_id', v_p1, 'quantity', 4, 'unit_price', 1),
        jsonb_build_object('product_id', v_hidden, 'quantity', 100)
      ),
      'Jean Bosco', '+250 788 000 000', 'Need delivery in January'
    );
    RESET ROLE;
    SELECT * INTO v_inv FROM public.invoices WHERE document_number = v_number;
    IF v_inv.document_type <> 'quote' OR v_inv.status <> 'draft' THEN RAISE EXCEPTION 'wrong document type/status'; END IF;
    IF v_inv.total <> 180000 THEN RAISE EXCEPTION 'expected total 180000, got %', v_inv.total; END IF;
    IF v_inv.client_name <> 'Kigali Heights Apartments' THEN RAISE EXCEPTION 'client name wrong'; END IF;
    SELECT count(*) INTO v_n FROM public.invoice_items WHERE invoice_id = v_inv.id;
    IF v_n <> 1 THEN RAISE EXCEPTION 'expected 1 line, got %', v_n; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.campaign_recipients WHERE token = v_token AND quote_invoice_id = v_inv.id) THEN
      RAISE EXCEPTION 'recipient not linked to quote';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE type = 'quote' AND metadata->>'invoice_id' = v_inv.id::text) THEN
      RAISE EXCEPTION 'staff not notified';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.business_contacts WHERE id = v_contact AND phone = '+250 788 000 000') THEN
      RAISE EXCEPTION 'phone not saved on contact';
    END IF;

    -- A second request (any link) gets its own quote number.
    SET LOCAL ROLE anon;
    IF public.request_campaign_quote(v_token, jsonb_build_array(jsonb_build_object('product_id', v_p2, 'quantity', 1))) = v_number THEN
      RAISE EXCEPTION 'quote numbers must differ';
    END IF;
    RESET ROLE;

    -- Empty request is refused.
    BEGIN
      PERFORM public.request_campaign_quote(v_token, '[]'::jsonb);
      RAISE EXCEPTION 'empty quote should fail';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE 'Please choose%' THEN RAISE; END IF;
    END;

    -- 4. Claiming a batch: rows move to 'sending' once; a second claim gets nothing.
    INSERT INTO public.campaign_recipients(campaign_id, email) VALUES (v_campaign, 'second-' || v_sfx || '@example.com');
    SELECT count(*) INTO v_n FROM public.claim_campaign_recipients(v_campaign, 10);
    IF v_n <> 2 THEN RAISE EXCEPTION 'expected 2 claimed, got %', v_n; END IF;
    SELECT count(*) INTO v_n FROM public.claim_campaign_recipients(v_campaign, 10);
    IF v_n <> 0 THEN RAISE EXCEPTION 'rows claimed twice'; END IF;
    UPDATE public.campaign_recipients SET claimed_at = now() - interval '11 minutes' WHERE campaign_id = v_campaign;
    SELECT count(*) INTO v_n FROM public.claim_campaign_recipients(v_campaign, 10);
    IF v_n <> 2 THEN RAISE EXCEPTION 'stale claims should be picked up again'; END IF;
    SET LOCAL ROLE authenticated;
    BEGIN
      PERFORM public.claim_campaign_recipients(v_campaign, 10);
      RAISE EXCEPTION 'authenticated must not call claim';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RESET ROLE;

    -- 5. Unsubscribe by token marks the contact and clears the newsletter.
    INSERT INTO public.newsletter_subscribers(email) VALUES ('hotel-' || v_sfx || '@example.com');
    SET LOCAL ROLE anon;
    PERFORM public.unsubscribe_campaign_recipient(v_token);
    RESET ROLE;
    IF NOT EXISTS (SELECT 1 FROM public.business_contacts WHERE id = v_contact AND unsubscribed_at IS NOT NULL) THEN
      RAISE EXCEPTION 'contact not unsubscribed';
    END IF;
    IF EXISTS (SELECT 1 FROM public.newsletter_subscribers WHERE lower(email) = 'hotel-' || v_sfx || '@example.com') THEN
      RAISE EXCEPTION 'newsletter row not removed';
    END IF;

    RAISE NOTICE 'campaigns tests passed';
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0001', HINT = 'ok';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'rollback' THEN RAISE; END IF;
  END;
END
$tests$;
