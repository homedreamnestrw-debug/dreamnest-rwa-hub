ALTER TABLE public.active_sessions ADD COLUMN IF NOT EXISTS auth_session_id uuid;

CREATE OR REPLACE FUNCTION public.terminate_active_session(_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  _uid uuid := auth.uid();
  _sid uuid;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  SELECT auth_session_id INTO _sid FROM public.active_sessions WHERE id = _id AND user_id = _uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session not found';
  END IF;
  UPDATE public.active_sessions SET terminated_at = now() WHERE id = _id AND user_id = _uid;
  IF _sid IS NOT NULL THEN
    DELETE FROM auth.sessions WHERE id = _sid AND user_id = _uid;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.terminate_active_session(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.terminate_active_session(uuid) TO authenticated, service_role;