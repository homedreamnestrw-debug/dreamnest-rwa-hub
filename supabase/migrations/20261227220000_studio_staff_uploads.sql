-- Creative Studio: sales staff can add their own photos.
-- Only the studio-uploads folder: the logo and other business files stay admin-only.
DROP POLICY IF EXISTS "Staff can upload studio photos" ON storage.objects;
CREATE POLICY "Staff can upload studio photos" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'business-assets'
    AND (storage.foldername(name))[1] = 'studio-uploads'
    AND public.has_role((SELECT auth.uid()), 'staff'::public.app_role)
  );

-- People remove their own photos; admins can already remove any.
DROP POLICY IF EXISTS "Staff can delete their studio photos" ON storage.objects;
CREATE POLICY "Staff can delete their studio photos" ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'business-assets'
    AND (storage.foldername(name))[1] = 'studio-uploads'
    AND owner_id = (SELECT auth.uid())::text
    AND public.has_role((SELECT auth.uid()), 'staff'::public.app_role)
  );
