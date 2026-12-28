-- Orders, step 2: who brings an order and when, and which messages the customer got.
-- Needs 20270101090000_orders_safe.sql. Safe to run more than once.
BEGIN;

-- The customer reads both in their account, so nothing private belongs here.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS delivery_by text, ADD COLUMN IF NOT EXISTS delivery_expected text;
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_delivery_text_length;
ALTER TABLE public.orders ADD CONSTRAINT orders_delivery_text_length
  CHECK (char_length(delivery_by) <= 120 AND char_length(delivery_expected) <= 120);

-- WhatsApp opens outside the shop, so it is saved that the message was opened, not that it was sent.
CREATE OR REPLACE FUNCTION public.log_order_message(p_order uuid, p_kind text, p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders%ROWTYPE;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN
    RAISE EXCEPTION 'You cannot write to customers' USING ERRCODE = '42501';
  END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('whatsapp', 'email') THEN RAISE EXCEPTION 'Invalid message'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order;
  IF NOT FOUND OR NOT public.can_access_location(o.location_id) THEN
    RAISE EXCEPTION 'This order belongs to another branch' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.order_events (order_id, kind, note) VALUES (o.id, p_kind, left(NULLIF(btrim(p_note), ''), 200));
END $$;
REVOKE ALL ON FUNCTION public.log_order_message(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_order_message(uuid, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Shows true when everything is in place.
SELECT to_regprocedure('public.log_order_message(uuid,text,text)') IS NOT NULL
   AND (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'orders'
        AND column_name IN ('delivery_by', 'delivery_expected')) = 2 AS ready;
