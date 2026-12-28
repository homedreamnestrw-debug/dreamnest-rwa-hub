-- eGift Cards, step 1: buying works again, each payment is approved once, and a cancelled order gives the money back.
-- Safe to run more than once.
BEGIN;

ALTER TABLE public.gift_vouchers
  ADD COLUMN IF NOT EXISTS payment_reference text CHECK (char_length(payment_reference) <= 100),
  ADD COLUMN IF NOT EXISTS refused_reason text CHECK (char_length(refused_reason) <= 300),
  ADD COLUMN IF NOT EXISTS refused_by uuid,
  ADD COLUMN IF NOT EXISTS refused_at timestamptz,
  ADD COLUMN IF NOT EXISTS purchase_emailed_at timestamptz;
ALTER TABLE public.voucher_redemptions ADD COLUMN IF NOT EXISTS returned_at timestamptz;

-- Cards and their uses are written only by the functions below, by redeem_voucher and by the order trigger.
DROP POLICY IF EXISTS "Anyone can purchase vouchers" ON public.gift_vouchers;
REVOKE INSERT, UPDATE, DELETE ON public.gift_vouchers, public.voucher_redemptions FROM anon, authenticated;

-- ---------- Buying ----------
-- The page makes the id, so a second try after a lost answer does not make a second card.
CREATE OR REPLACE FUNCTION public.buy_egift_card(p_id uuid, p_card jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_amount bigint;
  v_buyer text := NULLIF(btrim(p_card->>'buyer_name'), '');
  v_phone text := NULLIF(btrim(p_card->>'buyer_phone'), '');
  v_for text := NULLIF(btrim(p_card->>'recipient_name'), '');
  v_method text := COALESCE(NULLIF(p_card->>'payment_method', ''), 'mtn_momo');
BEGIN
  IF p_id IS NULL OR jsonb_typeof(p_card) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid eGift Card'; END IF;
  IF EXISTS (SELECT 1 FROM public.gift_vouchers WHERE id = p_id) THEN RETURN p_id; END IF;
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

  INSERT INTO public.gift_vouchers (id, code, amount, balance, buyer_name, buyer_email, buyer_phone, recipient_name, recipient_email,
    recipient_phone, personal_message, payment_method, payment_status, status, expires_at)
  VALUES (p_id, '', v_amount, 0, left(v_buyer, 100), left(NULLIF(btrim(p_card->>'buyer_email'), ''), 200), left(v_phone, 40),
    left(v_for, 100), left(NULLIF(btrim(p_card->>'recipient_email'), ''), 200), left(NULLIF(btrim(p_card->>'recipient_phone'), ''), 40),
    left(NULLIF(btrim(p_card->>'personal_message'), ''), 200), v_method, 'unpaid', 'pending', now() + interval '1 year')
  ON CONFLICT (id) DO NOTHING;
  IF FOUND THEN
    PERFORM public.notify_staff('order', 'New eGift Card to approve',
      to_char(v_amount, 'FM999,999,999') || ' RWF from ' || left(v_buyer, 100), '/admin/gift-vouchers', jsonb_build_object('voucher_id', p_id));
  END IF;
  RETURN p_id;
END $$;
REVOKE ALL ON FUNCTION public.buy_egift_card(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buy_egift_card(uuid, jsonb) TO anon, authenticated;

-- The buyer's own page. p_ref is the id from the purchase, or the code of an approved card.
-- The code is given only once the payment is approved.
CREATE OR REPLACE FUNCTION public.my_egift_card(p_ref text)
RETURNS TABLE(status text, code text, amount bigint, balance bigint, buyer_name text, recipient_name text, personal_message text, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN g.status = 'active' AND g.expires_at <= now() THEN 'expired' ELSE g.status END,
    CASE WHEN g.payment_approved THEN g.code END, g.amount, g.balance, g.buyer_name, g.recipient_name, g.personal_message, g.expires_at
  FROM public.gift_vouchers g
  WHERE g.id::text = lower(btrim(p_ref)) OR (g.code = upper(btrim(p_ref)) AND g.payment_approved)
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.my_egift_card(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_egift_card(text) TO anon, authenticated;

-- ---------- Approving, once ----------
CREATE OR REPLACE FUNCTION public.decide_egift_card(p_id uuid, p_approve boolean, p_note text DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  g public.gift_vouchers%ROWTYPE;
  v_note text := NULLIF(btrim(p_note), '');
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only an admin can approve eGift Cards' USING ERRCODE = '42501'; END IF;
  SELECT * INTO g FROM public.gift_vouchers WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This eGift Card was not found'; END IF;
  IF g.status <> 'pending' OR g.payment_approved THEN
    RAISE EXCEPTION 'This eGift Card was already %', CASE WHEN g.payment_approved THEN 'approved' ELSE 'refused' END;
  END IF;
  IF p_approve IS TRUE THEN
    -- The year starts when the card can be used.
    UPDATE public.gift_vouchers SET status = 'active', payment_status = 'paid', payment_approved = true, balance = amount,
      payment_approved_at = now(), payment_approved_by = auth.uid(), payment_reference = v_note, expires_at = now() + interval '1 year'
      WHERE id = p_id;
  ELSE
    IF v_note IS NULL OR char_length(v_note) < 3 THEN RAISE EXCEPTION 'Please say why'; END IF;
    UPDATE public.gift_vouchers SET status = 'cancelled', refused_reason = v_note, refused_at = now(), refused_by = auth.uid() WHERE id = p_id;
  END IF;
  RETURN g.code;
END $$;
REVOKE ALL ON FUNCTION public.decide_egift_card(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_egift_card(uuid, boolean, text) TO authenticated;

-- ---------- A cancelled order puts the money back on the card ----------
CREATE OR REPLACE FUNCTION public.return_egift_money(p_order uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id, voucher_id, amount_used FROM public.voucher_redemptions
           WHERE order_id = p_order AND returned_at IS NULL ORDER BY voucher_id FOR UPDATE LOOP
    UPDATE public.voucher_redemptions SET returned_at = now() WHERE id = r.id;
    UPDATE public.gift_vouchers SET balance = LEAST(amount, balance + r.amount_used),
      status = CASE WHEN status = 'redeemed' THEN 'active' ELSE status END WHERE id = r.voucher_id;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.return_egift_money(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tg_order_egift_money() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.voucher_redemptions WHERE order_id = OLD.id AND returned_at IS NULL) THEN
      RAISE EXCEPTION 'This order was paid with an eGift Card. Cancel it first, so the money goes back on the card.';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.status = 'cancelled' OR NEW.payment_status = 'refunded' THEN
    PERFORM public.return_egift_money(NEW.id);
  ELSIF (OLD.status = 'cancelled' OR OLD.payment_status = 'refunded')
    AND EXISTS (SELECT 1 FROM public.voucher_redemptions WHERE order_id = NEW.id AND returned_at IS NOT NULL) THEN
    RAISE EXCEPTION 'The eGift Card money of this order was already given back. Please make a new order.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tg_order_egift_money() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_order_egift_money ON public.orders;
CREATE TRIGGER trg_order_egift_money AFTER UPDATE OF status, payment_status ON public.orders
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.payment_status IS DISTINCT FROM NEW.payment_status)
  EXECUTE FUNCTION public.tg_order_egift_money();
DROP TRIGGER IF EXISTS trg_order_egift_kept ON public.orders;
CREATE TRIGGER trg_order_egift_kept BEFORE DELETE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.tg_order_egift_money();

-- Orders that were cancelled before this update.
DO $$
DECLARE v_order uuid;
BEGIN
  FOR v_order IN SELECT DISTINCT r.order_id FROM public.voucher_redemptions r JOIN public.orders o ON o.id = r.order_id
    WHERE r.returned_at IS NULL AND (o.status = 'cancelled' OR o.payment_status = 'refunded') LOOP
    PERFORM public.return_egift_money(v_order);
  END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
SELECT to_regprocedure('public.buy_egift_card(uuid, jsonb)') IS NOT NULL AS ready;
