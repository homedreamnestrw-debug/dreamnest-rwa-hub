-- Product detail sections shown on the product page: "Key Features" and
-- "What's Included". One list item per array entry; an item like
-- "Durable Construction: Thick glass" shows its label in bold.
-- Safe to run more than once.
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS key_features text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS whats_included text[] NOT NULL DEFAULT '{}';

-- Guests read products column by column, so the new columns need their own grant.
GRANT SELECT (key_features, whats_included) ON public.products TO anon;
GRANT SELECT (key_features, whats_included) ON public.products TO authenticated;
