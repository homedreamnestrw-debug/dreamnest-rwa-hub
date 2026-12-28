-- Settings > Alerts and devices: every place where the signed-in person's account is open,
-- read from the sign-ins themselves. Before, a device was listed only if someone had opened that page on it.
CREATE OR REPLACE FUNCTION public.my_devices()
RETURNS TABLE(id uuid, signed_in_at timestamptz, last_used_at timestamptz, user_agent text, ip text, is_current boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.id, s.created_at,
    greatest(s.created_at, s.updated_at, s.refreshed_at AT TIME ZONE 'UTC'),
    s.user_agent, host(s.ip),
    s.id::text = COALESCE(auth.jwt()->>'session_id', '')
  FROM auth.sessions s
  WHERE s.user_id = auth.uid() AND (s.not_after IS NULL OR s.not_after > now())
  ORDER BY 6 DESC, 3 DESC
$$;

CREATE OR REPLACE FUNCTION public.sign_out_device(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM auth.sessions s WHERE s.id = p_id AND s.user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'This device is already signed out'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.my_devices(), public.sign_out_device(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_devices(), public.sign_out_device(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
SELECT to_regprocedure('public.my_devices()') IS NOT NULL AS ready;
