-- eGift Cards, step 2: what was sent to whom, reminders before a card ends, and more time.
-- Needs 20261231200000_egift_cards_safe.sql. Safe to run more than once.
BEGIN;

ALTER TABLE public.gift_vouchers ADD COLUMN IF NOT EXISTS reminded_at timestamptz;

CREATE TABLE IF NOT EXISTS public.egift_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  voucher_id uuid NOT NULL REFERENCES public.gift_vouchers(id) ON DELETE CASCADE,
  -- email: written by the email service. whatsapp, reminder: the message was opened in WhatsApp. more_time: a later last day.
  kind text NOT NULL CHECK (kind IN ('email', 'whatsapp', 'reminder', 'more_time')),
  sent_to text CHECK (sent_to IN ('buyer', 'recipient')),
  ok boolean NOT NULL DEFAULT true,
  old_end timestamptz,
  new_end timestamptz,
  note text CHECK (char_length(note) <= 300),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_egift_events_voucher ON public.egift_events (voucher_id, created_at);
ALTER TABLE public.egift_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.egift_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.egift_events TO authenticated;
GRANT ALL ON public.egift_events TO service_role;
DROP POLICY IF EXISTS "Sellers read eGift events" ON public.egift_events;
CREATE POLICY "Sellers read eGift events" ON public.egift_events FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin') OR public.has_role((SELECT auth.uid()), 'staff'));

-- The message was opened in WhatsApp.
CREATE OR REPLACE FUNCTION public.log_egift_message(p_id uuid, p_kind text, p_to text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501'; END IF;
  IF COALESCE(p_kind, '') NOT IN ('whatsapp', 'reminder') OR COALESCE(p_to, '') NOT IN ('buyer', 'recipient') THEN RAISE EXCEPTION 'Invalid message'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.gift_vouchers WHERE id = p_id AND payment_approved AND status = 'active') THEN
    RAISE EXCEPTION 'This eGift Card can not be used';
  END IF;
  INSERT INTO public.egift_events (voucher_id, kind, sent_to) VALUES (p_id, p_kind, p_to);
  IF p_kind = 'reminder' THEN UPDATE public.gift_vouchers SET reminded_at = now() WHERE id = p_id; END IF;
END $$;
REVOKE ALL ON FUNCTION public.log_egift_message(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_egift_message(uuid, text, text) TO authenticated;

-- A later last day, also for a card that has already ended. The card works until the end of that day in Kigali.
CREATE OR REPLACE FUNCTION public.extend_egift_card(p_id uuid, p_until date, p_note text DEFAULT NULL) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  g public.gift_vouchers%ROWTYPE;
  v_end timestamptz := (p_until + 1)::timestamp AT TIME ZONE 'Africa/Kigali' - interval '1 minute';
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only an admin can give more time' USING ERRCODE = '42501'; END IF;
  SELECT * INTO g FROM public.gift_vouchers WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This eGift Card was not found'; END IF;
  IF NOT g.payment_approved OR g.status <> 'active' OR g.balance <= 0 THEN RAISE EXCEPTION 'There is no money left to use on this card'; END IF;
  IF v_end IS NULL OR v_end <= GREATEST(g.expires_at, now()) THEN RAISE EXCEPTION 'Choose a day after the last day of the card'; END IF;
  IF v_end > now() + interval '3 years' THEN RAISE EXCEPTION 'Choose a day within 3 years'; END IF;
  INSERT INTO public.egift_events (voucher_id, kind, old_end, new_end, note)
    VALUES (p_id, 'more_time', g.expires_at, v_end, left(NULLIF(btrim(p_note), ''), 300));
  -- The next end needs its own reminder.
  UPDATE public.gift_vouchers SET expires_at = v_end, reminded_at = NULL WHERE id = p_id;
  RETURN v_end;
END $$;
REVOKE ALL ON FUNCTION public.extend_egift_card(uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.extend_egift_card(uuid, date, text) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
SELECT to_regclass('public.egift_events') IS NOT NULL AS ready;
