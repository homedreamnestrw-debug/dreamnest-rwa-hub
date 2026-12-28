-- Settings, step 3: history of changes, weekly copy to Google Drive, Supabase usage with an alert at 80%.
-- Safe to run more than once.
BEGIN;

-- 1. Who changed what in Settings and in the website texts. Written by triggers only, read by admins.
CREATE TABLE IF NOT EXISTS public.settings_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_by_name text,
  area text NOT NULL CHECK (area IN ('settings', 'texts')),
  field text NOT NULL,
  old_value text,
  new_value text
);
CREATE INDEX IF NOT EXISTS idx_settings_history_changed_at ON public.settings_history (changed_at DESC);
ALTER TABLE public.settings_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.settings_history FROM anon, authenticated;
GRANT SELECT ON public.settings_history TO authenticated;
GRANT ALL ON public.settings_history TO service_role;
DROP POLICY IF EXISTS "Admins read the settings history" ON public.settings_history;
CREATE POLICY "Admins read the settings history" ON public.settings_history FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));

CREATE OR REPLACE FUNCTION public.tg_settings_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := (SELECT COALESCE(NULLIF(btrim(p.full_name), ''), u.email) FROM auth.users u LEFT JOIN public.profiles p ON p.user_id = u.id WHERE u.id = v_uid);
  v_old jsonb := CASE WHEN TG_OP = 'INSERT' THEN '{}' ELSE to_jsonb(OLD) END;
  v_new jsonb := CASE WHEN TG_OP = 'DELETE' THEN '{}' ELSE to_jsonb(NEW) END;
BEGIN
  IF TG_TABLE_NAME = 'website_content' THEN
    INSERT INTO public.settings_history (changed_by, changed_by_name, area, field, old_value, new_value)
    SELECT v_uid, v_name, 'texts', COALESCE(v_new->>'content_key', v_old->>'content_key'), NULLIF(v_old->>'content_value', ''), NULLIF(v_new->>'content_value', '')
    WHERE COALESCE(v_old->>'content_value', '') <> COALESCE(v_new->>'content_value', '');
  ELSE
    INSERT INTO public.settings_history (changed_by, changed_by_name, area, field, old_value, new_value)
    SELECT v_uid, v_name, 'settings', n.key, NULLIF(v_old->>n.key, ''), NULLIF(n.value, '')
    FROM jsonb_each_text(v_new) n
    WHERE n.key NOT IN ('id', 'created_at', 'updated_at') AND COALESCE(v_old->>n.key, '') <> COALESCE(n.value, '');
  END IF;
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION public.tg_settings_history() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_settings_history ON public.business_settings;
CREATE TRIGGER trg_settings_history AFTER UPDATE ON public.business_settings FOR EACH ROW EXECUTE FUNCTION public.tg_settings_history();
DROP TRIGGER IF EXISTS trg_settings_history ON public.website_content;
CREATE TRIGGER trg_settings_history AFTER INSERT OR UPDATE OR DELETE ON public.website_content FOR EACH ROW EXECUTE FUNCTION public.tg_settings_history();

-- 2. Copies to Google Drive and checks that Drive still works.
-- The drive-backup function only works for a run that waits here, so the run's id is its key.
CREATE TABLE IF NOT EXISTS public.drive_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('backup', 'check')),
  status text NOT NULL DEFAULT 'asked' CHECK (status IN ('asked', 'running', 'ok', 'failed')),
  automatic boolean NOT NULL DEFAULT true,
  detail text,
  file_url text,
  size_bytes bigint,
  row_count integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_drive_runs_created_at ON public.drive_runs (created_at DESC);
ALTER TABLE public.drive_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.drive_runs FROM anon, authenticated;
-- The id stays hidden from the browser: it is what lets the function start.
GRANT SELECT (kind, status, automatic, detail, file_url, size_bytes, row_count, created_at, finished_at) ON public.drive_runs TO authenticated;
GRANT ALL ON public.drive_runs TO service_role;
DROP POLICY IF EXISTS "Admins read the Drive runs" ON public.drive_runs;
CREATE POLICY "Admins read the Drive runs" ON public.drive_runs FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));

CREATE OR REPLACE FUNCTION public.start_drive_run(p_kind text, p_automatic boolean DEFAULT true) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO public.drive_runs (kind, automatic) VALUES (p_kind, p_automatic) RETURNING id INTO v_id;
  PERFORM net.http_post(
    url := 'https://mreuawvrjanwcolbathu.supabase.co/functions/v1/drive-backup',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := jsonb_build_object('run', v_id));
END $$;
REVOKE EXECUTE ON FUNCTION public.start_drive_run(text, boolean) FROM PUBLIC, anon, authenticated;

-- "Make a copy now" in Settings.
CREATE OR REPLACE FUNCTION public.make_drive_backup() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can make a backup'; END IF;
  IF EXISTS (SELECT 1 FROM public.drive_runs WHERE kind = 'backup' AND status IN ('asked', 'running') AND created_at > now() - interval '5 minutes') THEN
    RAISE EXCEPTION 'A copy is already being made';
  END IF;
  PERFORM public.start_drive_run('backup', false);
END $$;
REVOKE EXECUTE ON FUNCTION public.make_drive_backup() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.make_drive_backup() TO authenticated;

-- A copy that never came back must not pass in silence.
CREATE OR REPLACE FUNCTION public.close_silent_drive_runs() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH silent AS (
    UPDATE public.drive_runs SET status = 'failed', finished_at = now(), detail = 'The copy did not finish.'
    WHERE status IN ('asked', 'running') AND created_at < now() - interval '1 hour' RETURNING kind, automatic
  )
  INSERT INTO public.notifications (audience, type, title, body, link)
  SELECT 'admin', 'backup', 'The weekly backup was not made', 'The copy did not finish. Open Settings and make one now.', '/admin/settings?tab=backup'
  FROM silent WHERE kind = 'backup' AND automatic LIMIT 1;
$$;
REVOKE EXECUTE ON FUNCTION public.close_silent_drive_runs() FROM PUBLIC, anon, authenticated;

-- 3. Supabase usage. Limits of the Free plan, checked on supabase.com/docs on 2026-12-28.
CREATE OR REPLACE FUNCTION public.supabase_usage() RETURNS TABLE(item text, used bigint, allowed bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Nobody signed in means the daily check: visitors have no right to run this.
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can see this'; END IF;
  RETURN QUERY
    SELECT 'database', (SELECT sum(pg_database_size(d.datname))::bigint FROM pg_database d), 500 * 1024 * 1024::bigint
    UNION ALL
    SELECT 'files', (SELECT COALESCE(sum((o.metadata->>'size')::bigint), 0)::bigint FROM storage.objects o), 1024 * 1024 * 1024::bigint
    UNION ALL
    SELECT 'users', (SELECT count(*) FROM (
      SELECT u.id FROM auth.users u WHERE u.last_sign_in_at > now() - interval '30 days'
      UNION SELECT s.user_id FROM auth.sessions s WHERE COALESCE(s.refreshed_at AT TIME ZONE 'UTC', s.created_at) > now() - interval '30 days') active), 50000::bigint;
END $$;
REVOKE EXECUTE ON FUNCTION public.supabase_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supabase_usage() TO authenticated, service_role;

-- Tells the admins at 80%, 95% and 100%, then once a week while it stays there.
CREATE OR REPLACE FUNCTION public.check_supabase_usage() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.notifications (audience, type, title, body, link, metadata)
  SELECT 'admin', 'usage',
    CASE u.item WHEN 'database' THEN 'Supabase database' WHEN 'files' THEN 'Supabase file storage' ELSE 'Supabase active users' END || ': ' || floor(u.pct) || '% used',
    CASE WHEN u.item = 'users' THEN u.used || ' of ' || u.allowed || ' in the last 30 days.' ELSE round(u.used / 1048576.0) || ' of ' || u.allowed / 1048576 || ' MB.' END
      || ' Make space or move to a bigger plan before it is full.',
    '/admin/settings?tab=usage', jsonb_build_object('item', u.item, 'level', u.level)
  FROM (SELECT s.*, s.used * 100.0 / s.allowed AS pct,
      CASE WHEN s.used >= s.allowed THEN 100 WHEN s.used * 100 >= s.allowed * 95 THEN 95 ELSE 80 END AS level
    FROM public.supabase_usage() s) u
  WHERE u.pct >= 80 AND NOT EXISTS (
    SELECT 1 FROM public.notifications n WHERE n.type = 'usage' AND n.metadata->>'item' = u.item
      AND (n.metadata->>'level')::int >= u.level AND n.created_at > now() - interval '7 days' + interval '1 hour');
$$;
REVOKE EXECUTE ON FUNCTION public.check_supabase_usage() FROM PUBLIC, anon, authenticated;

-- 4. The clock runs on UTC: 05:00 on Sunday and 08:00 every day in Kigali.
SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname IN ('weekly-drive-backup', 'daily-safety-check');
SELECT cron.schedule('weekly-drive-backup', '0 3 * * 0', $$SELECT public.start_drive_run('backup');$$);
SELECT cron.schedule('daily-safety-check', '0 6 * * *', $$SELECT public.close_silent_drive_runs(), public.check_supabase_usage(), public.start_drive_run('check');$$);

COMMIT;

NOTIFY pgrst, 'reload schema';
SELECT item, used, allowed, count(*) OVER () = 3 AS ready FROM public.supabase_usage();
