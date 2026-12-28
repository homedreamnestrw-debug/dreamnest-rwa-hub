-- Team emails are saved in one step, so nobody can change an email while it is being sent.
-- Safe to run more than once. It runs with the rights of the person who calls it: only admins can write campaigns.
CREATE OR REPLACE FUNCTION public.save_team_email(p_id uuid, p_subject text, p_message text, p_updates jsonb, p_people jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE v_id uuid := p_id; v_status text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an admin can email the team' USING ERRCODE = '42501';
  END IF;
  IF v_id IS NULL THEN
    INSERT INTO public.campaigns(name, subject, message, audience, include_catalogue, team_updates)
      VALUES (p_subject, p_subject, p_message, 'team', false, p_updates) RETURNING id INTO v_id;
  ELSE
    -- The sender marks the email as sending before it reads it, and waits here while it is being saved.
    SELECT status INTO v_status FROM public.campaigns WHERE id = v_id AND audience = 'team' FOR UPDATE;
    IF v_status IS NULL THEN RAISE EXCEPTION 'This email no longer exists'; END IF;
    IF v_status <> 'draft' THEN RAISE EXCEPTION 'This email has already started sending and can''t be changed'; END IF;
    UPDATE public.campaigns SET name = p_subject, subject = p_subject, message = p_message, team_updates = p_updates WHERE id = v_id;
    DELETE FROM public.campaign_recipients WHERE campaign_id = v_id;
  END IF;
  INSERT INTO public.campaign_recipients(campaign_id, email, greeting_name)
    SELECT v_id, lower(p.email), nullif(btrim(p.name), '') FROM jsonb_to_recordset(p_people) AS p(email text, name text);
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.save_team_email(uuid, text, text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_team_email(uuid, text, text, jsonb, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
