-- The backup reads every list in the order of its id. document_links had none, so it was left out.
-- Safe to run more than once. Nothing needs deploying.
ALTER TABLE public.document_links ADD COLUMN IF NOT EXISTS id uuid GENERATED ALWAYS AS (invoice_id) STORED;
NOTIFY pgrst, 'reload schema';
SELECT count(*) AS links, count(*) = count(id) AS ready FROM public.document_links;
