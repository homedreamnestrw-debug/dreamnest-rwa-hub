-- Fix: guest orders failed with "duplicate key value violates unique constraint
-- idx_contacts_email" when the guest's email already belonged to a contact with a
-- different (or no) phone number. The old trigger upserted on phone first, which
-- inserted a second row with the same email. It could also fail the other way round
-- (email matches one contact, phone matches another).
--
-- Now the trigger reuses the existing contact (matched by phone, then by email),
-- only fills in an email/phone that no other contact already has, and never lets
-- a contact-book problem block the order itself.
CREATE OR REPLACE FUNCTION public.save_guest_contact_on_order()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text := NULLIF(btrim(NEW.guest_email), '');
  v_phone text := NULLIF(btrim(NEW.guest_phone), '');
  v_contact uuid;
BEGIN
  IF NEW.customer_id IS NOT NULL OR (v_email IS NULL AND v_phone IS NULL) THEN
    RETURN NEW;
  END IF;

  BEGIN
    IF v_phone IS NOT NULL THEN
      SELECT id INTO v_contact FROM public.contacts WHERE phone = v_phone LIMIT 1;
    END IF;
    IF v_contact IS NULL AND v_email IS NOT NULL THEN
      SELECT id INTO v_contact FROM public.contacts WHERE email = v_email LIMIT 1;
    END IF;

    IF v_contact IS NOT NULL THEN
      UPDATE public.contacts c SET
        full_name = COALESCE(NEW.guest_name, c.full_name),
        email = CASE WHEN v_email IS NOT NULL AND NOT EXISTS (
                  SELECT 1 FROM public.contacts o WHERE o.email = v_email AND o.id <> c.id)
                THEN v_email ELSE c.email END,
        phone = CASE WHEN v_phone IS NOT NULL AND NOT EXISTS (
                  SELECT 1 FROM public.contacts o WHERE o.phone = v_phone AND o.id <> c.id)
                THEN v_phone ELSE c.phone END,
        shipping_address = COALESCE(NEW.shipping_address, c.shipping_address),
        city = COALESCE(NEW.shipping_city, c.city),
        updated_at = now()
      WHERE c.id = v_contact;
    ELSE
      INSERT INTO public.contacts (full_name, email, phone, shipping_address, city, source)
      VALUES (NEW.guest_name, v_email, v_phone, NEW.shipping_address, NEW.shipping_city, 'online_order');
    END IF;
  EXCEPTION WHEN unique_violation THEN
    -- A concurrent order saved the same contact; the order must still go through.
    NULL;
  END;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.save_guest_contact_on_order() FROM PUBLIC, anon, authenticated;
