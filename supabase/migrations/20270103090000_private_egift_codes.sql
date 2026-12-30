-- eGift Cards: only admins and the customer see the code. The sales team still sells and checks cards, without seeing it.
-- Run after 20261231220000_egift_cards_pos.sql. Safe to run more than once.
BEGIN;

-- The customer's private page opens with view_key. The id is known to the team, so it no longer opens the code.
ALTER TABLE public.gift_vouchers ADD COLUMN IF NOT EXISTS view_key uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS gift_vouchers_view_key ON public.gift_vouchers (view_key);
ALTER TABLE public.gift_vouchers ADD COLUMN IF NOT EXISTS to_send boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.gift_vouchers.to_send IS 'Sold by the sales team, and an admin has not sent the code to the customer yet.';

-- ---------- Who reads the cards ----------
DO $$
DECLARE v_name text;
BEGIN
  FOR v_name IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'gift_vouchers'
    AND permissive = 'PERMISSIVE' AND cmd IN ('SELECT', 'ALL') AND qual LIKE '%staff%' LOOP
    EXECUTE format('DROP POLICY %I ON public.gift_vouchers', v_name);
  END LOOP;
END $$;
DROP POLICY IF EXISTS "Only admins read all eGift Cards" ON public.gift_vouchers;
CREATE POLICY "Only admins read all eGift Cards" ON public.gift_vouchers FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));

-- Sales on hold are shared by the branch: they no longer keep a customer's code.
UPDATE public.pos_held_sales SET draft = jsonb_set(draft, '{voucherCode}', '""') WHERE COALESCE(draft->>'voucherCode', '') <> '';

-- The list for the team. The code and the private page are empty for everyone who is not an admin.
CREATE OR REPLACE FUNCTION public.team_egift_cards() RETURNS SETOF public.gift_vouchers
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.has_role(auth.uid(), 'admin') THEN
    RETURN QUERY SELECT * FROM public.gift_vouchers;
  ELSIF public.has_role(auth.uid(), 'staff') THEN
    RETURN QUERY SELECT (jsonb_populate_record(g, '{"code": null, "view_key": null}')).* FROM public.gift_vouchers g;
  ELSE
    RAISE EXCEPTION 'You cannot see eGift Cards' USING ERRCODE = '42501';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.team_egift_cards() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.team_egift_cards() TO authenticated;

-- At the counter: the card with the code that the customer says.
CREATE OR REPLACE FUNCTION public.check_egift_code(p_code text) RETURNS SETOF public.gift_vouchers
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN
    RAISE EXCEPTION 'You cannot check eGift Cards' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT (jsonb_populate_record(g, '{"view_key": null}')).* FROM public.gift_vouchers g
    WHERE g.code = upper(regexp_replace(p_code, '[[:space:]-]', '', 'g'));
END $$;
REVOKE ALL ON FUNCTION public.check_egift_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_egift_code(text) TO authenticated;

-- ---------- The buyer's own page ----------
-- p_ref is the private key, or the code itself. An older link with the id still shows the card, but not its code.
CREATE OR REPLACE FUNCTION public.my_egift_card(p_ref text)
RETURNS TABLE(status text, code text, amount bigint, balance bigint, buyer_name text, recipient_name text, personal_message text, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN g.status = 'active' AND g.expires_at <= now() THEN 'expired' ELSE g.status END,
    CASE WHEN g.payment_approved AND (g.view_key::text = lower(btrim(p_ref)) OR g.code = upper(btrim(p_ref))) THEN g.code END,
    g.amount, g.balance, g.buyer_name, g.recipient_name, g.personal_message, g.expires_at
  FROM public.gift_vouchers g
  WHERE g.view_key::text = lower(btrim(p_ref)) OR g.id::text = lower(btrim(p_ref)) OR (g.code = upper(btrim(p_ref)) AND g.payment_approved)
  LIMIT 1;
$$;

-- As before, but what the page makes is now the private key. The team only ever sees the id.
CREATE OR REPLACE FUNCTION public.buy_egift_card(p_id uuid, p_card jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_amount bigint;
  v_id uuid := gen_random_uuid();
  v_buyer text := NULLIF(btrim(p_card->>'buyer_name'), '');
  v_phone text := NULLIF(btrim(p_card->>'buyer_phone'), '');
  v_for text := NULLIF(btrim(p_card->>'recipient_name'), '');
  v_method text := COALESCE(NULLIF(p_card->>'payment_method', ''), 'mtn_momo');
BEGIN
  IF p_id IS NULL OR jsonb_typeof(p_card) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid eGift Card'; END IF;
  IF EXISTS (SELECT 1 FROM public.gift_vouchers WHERE view_key = p_id) THEN RETURN p_id; END IF;
  IF EXISTS (SELECT 1 FROM public.business_settings WHERE vouchers_enabled = false) THEN
    RAISE EXCEPTION 'eGift Cards are not for sale right now';
  END IF;
  IF COALESCE(p_card->>'amount', '') !~ '^[0-9]{1,9}$' THEN RAISE EXCEPTION 'Please check the amount'; END IF;
  v_amount := (p_card->>'amount')::bigint;
  IF v_amount < 1000 OR v_amount > 10000000 THEN RAISE EXCEPTION 'The amount must be between 1,000 and 10,000,000 RWF'; END IF;
  IF v_buyer IS NULL OR v_phone IS NULL OR v_for IS NULL THEN RAISE EXCEPTION 'Please add both names and your phone number'; END IF;
  IF v_method NOT IN ('mtn_momo', 'airtel_money') THEN RAISE EXCEPTION 'Please choose Mobile Money'; END IF;
  IF (SELECT count(*) FROM public.gift_vouchers WHERE buyer_phone = left(v_phone, 40) AND status = 'pending'
        AND created_at > now() - interval '1 hour') >= 5 THEN
    RAISE EXCEPTION 'You have several eGift Cards waiting for payment. Please contact us first.';
  END IF;

  INSERT INTO public.gift_vouchers (id, view_key, code, amount, balance, buyer_name, buyer_email, buyer_phone, recipient_name, recipient_email,
    recipient_phone, personal_message, payment_method, payment_status, status, expires_at)
  VALUES (v_id, p_id, '', v_amount, 0, left(v_buyer, 100), left(NULLIF(btrim(p_card->>'buyer_email'), ''), 200), left(v_phone, 40),
    left(v_for, 100), left(NULLIF(btrim(p_card->>'recipient_email'), ''), 200), left(NULLIF(btrim(p_card->>'recipient_phone'), ''), 40),
    left(NULLIF(btrim(p_card->>'personal_message'), ''), 200), v_method, 'unpaid', 'pending', now() + interval '1 year')
  ON CONFLICT (view_key) DO NOTHING;
  IF FOUND THEN
    PERFORM public.notify_staff('order', 'New eGift Card to approve',
      to_char(v_amount, 'FM999,999,999') || ' RWF from ' || left(v_buyer, 100), '/admin/gift-vouchers', jsonb_build_object('voucher_id', v_id));
  END IF;
  RETURN p_id;
END $$;

-- As before, but only an admin gets the code back. A card sold by the team waits for an admin to send it.
CREATE OR REPLACE FUNCTION public.sell_egift_card(p_id uuid, p_location uuid, p_card jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  g public.gift_vouchers%ROWTYPE;
  v_amount bigint;
  v_buyer text := NULLIF(btrim(p_card->>'buyer_name'), '');
  v_phone text := NULLIF(btrim(p_card->>'buyer_phone'), '');
  v_for text := NULLIF(btrim(p_card->>'recipient_name'), '');
  v_method text := COALESCE(p_card->>'payment_method', '');
  v_admin boolean := public.has_role(auth.uid(), 'admin');
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
    OR p_location IS NULL OR NOT public.can_access_location(p_location) THEN
    RAISE EXCEPTION 'You cannot sell eGift Cards at this branch' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL OR jsonb_typeof(p_card) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid eGift Card'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('egift-sale:' || p_id::text, 0));
  SELECT * INTO g FROM public.gift_vouchers WHERE id = p_id;
  IF FOUND THEN
    IF g.sold_location_id IS DISTINCT FROM p_location THEN RAISE EXCEPTION 'Invalid eGift Card'; END IF;
    RETURN to_jsonb(g) || CASE WHEN v_admin THEN '{}'::jsonb ELSE '{"code": null, "view_key": null}'::jsonb END;
  END IF;
  IF EXISTS (SELECT 1 FROM public.business_settings WHERE vouchers_enabled = false) THEN
    RAISE EXCEPTION 'eGift Cards are not for sale right now';
  END IF;
  IF COALESCE(p_card->>'amount', '') !~ '^[0-9]{1,9}$' THEN RAISE EXCEPTION 'Please check the amount'; END IF;
  v_amount := (p_card->>'amount')::bigint;
  IF v_amount < 1000 OR v_amount > 10000000 THEN RAISE EXCEPTION 'The amount must be between 1,000 and 10,000,000 RWF'; END IF;
  IF v_buyer IS NULL OR v_phone IS NULL OR v_for IS NULL THEN RAISE EXCEPTION 'Please add both names and the phone number of the buyer'; END IF;
  IF v_method NOT IN ('cash', 'mtn_momo', 'airtel_money', 'card') THEN RAISE EXCEPTION 'Choose how the customer paid'; END IF;

  -- A day closing of this branch waits for the card, or the card for the closing.
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('pos-day:' || p_location::text, 0));
  INSERT INTO public.gift_vouchers (id, code, amount, balance, buyer_name, buyer_phone, recipient_name, recipient_phone, personal_message,
    payment_method, payment_reference, payment_status, status, payment_approved, payment_approved_at, payment_approved_by, expires_at, sold_location_id, to_send)
  VALUES (p_id, '', v_amount, v_amount, left(v_buyer, 100), left(v_phone, 40), left(v_for, 100),
    left(NULLIF(btrim(p_card->>'recipient_phone'), ''), 40), left(NULLIF(btrim(p_card->>'personal_message'), ''), 200),
    v_method, left(NULLIF(btrim(p_card->>'payment_reference'), ''), 100), 'paid', 'active', true, clock_timestamp(), auth.uid(), now() + interval '1 year', p_location, NOT v_admin)
  RETURNING * INTO g;
  PERFORM public.notify_staff('payment', CASE WHEN v_admin THEN 'eGift Card sold at the counter' ELSE 'eGift Card to send to the customer' END,
    to_char(v_amount, 'FM999,999,999') || ' RWF from ' || g.buyer_name || COALESCE(', ' || (SELECT name FROM public.stock_locations WHERE id = p_location), ''),
    '/admin/gift-vouchers', jsonb_build_object('voucher_id', p_id));
  RETURN to_jsonb(g) || CASE WHEN v_admin THEN '{}'::jsonb ELSE '{"code": null, "view_key": null}'::jsonb END;
END $$;

-- ---------- Sending, admins only ----------
ALTER TABLE public.egift_events DROP CONSTRAINT IF EXISTS egift_events_kind_check;
ALTER TABLE public.egift_events ADD CONSTRAINT egift_events_kind_check CHECK (kind IN ('email', 'whatsapp', 'reminder', 'more_time', 'print'));

-- whatsapp, reminder: the message was opened in WhatsApp. print: an admin saved the card as a file, to print or hand over.
CREATE OR REPLACE FUNCTION public.log_egift_message(p_id uuid, p_kind text, p_to text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only an admin can send eGift Cards' USING ERRCODE = '42501'; END IF;
  IF COALESCE(p_kind, '') NOT IN ('whatsapp', 'reminder', 'print') OR (p_kind <> 'print' AND COALESCE(p_to, '') NOT IN ('buyer', 'recipient')) THEN
    RAISE EXCEPTION 'Invalid message';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.gift_vouchers WHERE id = p_id AND payment_approved AND status = 'active') THEN
    RAISE EXCEPTION 'This eGift Card can not be used';
  END IF;
  INSERT INTO public.egift_events (voucher_id, kind, sent_to) VALUES (p_id, p_kind, CASE WHEN p_kind <> 'print' THEN p_to END);
  IF p_kind = 'reminder' THEN UPDATE public.gift_vouchers SET reminded_at = now() WHERE id = p_id; END IF;
END $$;

-- Sent in any way, also by the email service.
CREATE OR REPLACE FUNCTION public.tg_egift_sent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.gift_vouchers SET to_send = false WHERE id = NEW.voucher_id AND to_send;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.tg_egift_sent() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_egift_sent ON public.egift_events;
CREATE TRIGGER trg_egift_sent AFTER INSERT ON public.egift_events
  FOR EACH ROW WHEN (NEW.ok AND NEW.kind IN ('email', 'whatsapp', 'reminder', 'print')) EXECUTE FUNCTION public.tg_egift_sent();

COMMIT;

NOTIFY pgrst, 'reload schema';
SELECT to_regprocedure('public.team_egift_cards()') IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'gift_vouchers' AND cmd IN ('SELECT', 'ALL') AND qual LIKE '%staff%') AS ready;
