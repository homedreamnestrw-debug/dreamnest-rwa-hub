-- Guests (anon) could not read products.hidden_images.
-- Since 20260504141320 anon only has column-level SELECT on products, so the
-- hidden_images column added later (20260516140526) was never granted to anon.
-- The storefront (Shop, Home, Featured, Product page) selects hidden_images, so
-- for signed-out visitors every product query failed with "permission denied"
-- and no products were shown. Signed-in users have table-level SELECT and were
-- unaffected. hidden_images is just a list of image URLs to hide, not sensitive.
GRANT SELECT (hidden_images) ON public.products TO anon;
