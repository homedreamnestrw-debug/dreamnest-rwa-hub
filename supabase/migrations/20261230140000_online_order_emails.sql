-- Emails for online orders, started by the database when an order is placed.
-- Before this the shopper's browser asked for them, and the email function refuses everyone who is not staff.
-- Safe to run more than once.
BEGIN;

-- One row per order. The order-emails function only works for a waiting row, so the row's id is its key.
CREATE TABLE IF NOT EXISTS public.order_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'asked' CHECK (status IN ('asked', 'sending', 'sent', 'failed')),
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.order_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_emails FROM anon, authenticated;
GRANT ALL ON public.order_emails TO service_role;

CREATE OR REPLACE FUNCTION public.tg_online_order_emails() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO public.order_emails (order_id) VALUES (NEW.id) RETURNING id INTO v_id;
  -- Sent once the whole order is saved, items included.
  PERFORM net.http_post(
    url := 'https://mreuawvrjanwcolbathu.supabase.co/functions/v1/order-emails',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := jsonb_build_object('id', v_id));
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- An email must never stop an order.
  RAISE WARNING 'order emails not started: %', SQLERRM;
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION public.tg_online_order_emails() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_online_order_emails ON public.orders;
CREATE TRIGGER trg_online_order_emails AFTER INSERT ON public.orders FOR EACH ROW
  WHEN (NEW.channel = 'online') EXECUTE FUNCTION public.tg_online_order_emails();

COMMIT;

NOTIFY pgrst, 'reload schema';
SELECT count(*) = 1 AS ready FROM pg_trigger WHERE tgname = 'trg_online_order_emails';
