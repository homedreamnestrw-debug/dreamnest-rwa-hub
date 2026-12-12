-- Expense receipts saved to the shop's Google Drive.
-- Safe to run more than once.

-- One row: the Google account receipts are saved to. Only edge functions
-- (service role) can read it, because it holds the Drive refresh token.
CREATE TABLE IF NOT EXISTS public.google_drive_connection (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  refresh_token text NOT NULL,
  account_email text,
  connected_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  connected_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.google_drive_connection ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.google_drive_connection FROM anon, authenticated;
GRANT ALL ON public.google_drive_connection TO service_role;

-- Which Drive file an expense's receipt is (receipt_url keeps the link).
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS receipt_drive_file_id text;

NOTIFY pgrst, 'reload schema';
