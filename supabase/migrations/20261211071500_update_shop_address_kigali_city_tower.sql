-- DreamNest moved to Kigali City Tower. Update the address shown on the website
-- (Contact page, footer, welcome popup) and on receipts/invoices/POS.
UPDATE public.website_content
SET content_value = 'Kigali City Tower, KN 81 St, Kigali, Rwanda'
WHERE content_key = 'contact_address';

INSERT INTO public.website_content (content_key, content_value)
SELECT 'contact_address', 'Kigali City Tower, KN 81 St, Kigali, Rwanda'
WHERE NOT EXISTS (SELECT 1 FROM public.website_content WHERE content_key = 'contact_address');

UPDATE public.business_settings
SET address = 'Kigali City Tower, KN 81 St',
    city = 'Kigali';
