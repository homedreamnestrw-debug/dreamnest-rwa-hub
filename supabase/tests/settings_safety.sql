-- Tests for the settings history, the Drive runs and the Supabase usage alert. Rolls everything back.
DO $tests$
DECLARE v_admin uuid; v_staff uuid; v_n integer; r record;
BEGIN
  BEGIN
    INSERT INTO auth.users(email) VALUES ('safety-admin@example.com') RETURNING id INTO v_admin;
    INSERT INTO auth.users(email) VALUES ('safety-staff@example.com') RETURNING id INTO v_staff;
    INSERT INTO public.user_roles(user_id, role) VALUES (v_admin, 'admin'), (v_staff, 'staff');
    DELETE FROM public.settings_history; DELETE FROM public.notifications; DELETE FROM public.drive_runs;
    UPDATE public.business_settings SET vat_percentage = 18, tagline = NULL, delivery_fee = 0;
    DELETE FROM public.website_content WHERE content_key = 'zz_test';
    DELETE FROM public.settings_history;

    -- 1. One line for each value that really changed, with the person's name.
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin)::text, true), set_config('request.jwt.claim.sub', v_admin::text, true);
    SET LOCAL ROLE authenticated;
    UPDATE public.business_settings SET vat_percentage = 0, tagline = '', delivery_fee = 0;
    ASSERT (SELECT count(*) = 1 AND min(field) = 'vat_percentage' AND min(old_value) = '18.00' AND min(changed_by::text) = v_admin::text AND min(changed_by_name) = 'safety-admin@example.com' FROM public.settings_history), 'only VAT';
    INSERT INTO public.website_content(content_key, content_value) VALUES ('zz_test', 'A');
    UPDATE public.website_content SET content_value = 'A' WHERE content_key = 'zz_test';
    UPDATE public.website_content SET content_value = 'B' WHERE content_key = 'zz_test';
    DELETE FROM public.website_content WHERE content_key = 'zz_test';
    ASSERT (SELECT count(*) = 3 FROM public.settings_history WHERE area = 'texts' AND field = 'zz_test'), 'text added, changed, removed';
    BEGIN DELETE FROM public.settings_history; RAISE EXCEPTION 'history could be deleted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    -- 2. An admin starts a copy, once at a time, and never sees the id that starts the function.
    PERFORM public.make_drive_backup();
    ASSERT (SELECT count(*) = 1 AND bool_and(NOT automatic AND status = 'asked') FROM (SELECT automatic, status FROM public.drive_runs) t), 'run waits';
    BEGIN PERFORM public.make_drive_backup(); RAISE EXCEPTION 'started twice'; EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'A copy is already being made', SQLERRM; END;
    BEGIN PERFORM id FROM public.drive_runs; RAISE EXCEPTION 'id visible'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN PERFORM public.start_drive_run('backup'); RAISE EXCEPTION 'internal function open'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    ASSERT (SELECT count(*) = 3 FROM public.supabase_usage()), 'usage for admins';

    -- 3. Staff and visitors get nothing.
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_staff)::text, true), set_config('request.jwt.claim.sub', v_staff::text, true);
    ASSERT (SELECT count(*) = 0 FROM public.settings_history) AND (SELECT count(*) = 0 FROM (SELECT status FROM public.drive_runs) t), 'staff see no rows';
    BEGIN PERFORM public.make_drive_backup(); RAISE EXCEPTION 'staff backup'; EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'Only admins%', SQLERRM; END;
    BEGIN PERFORM * FROM public.supabase_usage(); RAISE EXCEPTION 'staff usage'; EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'Only admins%', SQLERRM; END;
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
    SET LOCAL ROLE anon;
    BEGIN PERFORM * FROM public.supabase_usage(); RAISE EXCEPTION 'visitor usage'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN PERFORM public.make_drive_backup(); RAISE EXCEPTION 'visitor backup'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RESET ROLE;

    -- 4. A silent weekly copy is reported once, a silent check is not.
    DELETE FROM public.drive_runs;
    INSERT INTO public.drive_runs(kind, status, created_at) VALUES ('backup', 'running', now() - interval '2 hours'), ('check', 'asked', now() - interval '2 hours'), ('backup', 'asked', now());
    PERFORM public.close_silent_drive_runs(), public.close_silent_drive_runs();
    ASSERT (SELECT count(*) = 1 AND min(audience) = 'admin' FROM public.notifications WHERE type = 'backup'), 'one alert';
    ASSERT (SELECT count(*) = 2 FROM public.drive_runs WHERE status = 'failed'), 'both closed';

    -- 5. The usage alert: nothing under 80%, then at 80, 95 and 100, and again after a week.
    DELETE FROM storage.objects;
    PERFORM public.check_supabase_usage();
    ASSERT NOT EXISTS (SELECT 1 FROM public.notifications WHERE type = 'usage'), 'quiet when low';
    FOR r IN SELECT * FROM (VALUES (1, 0.79, 0), (2, 0.80, 1), (3, 0.90, 1), (4, 0.96, 2), (5, 0.97, 2), (6, 1.10, 3), (7, 0.99, 3)) t(step, share, alerts) ORDER BY step LOOP
      DELETE FROM storage.objects;
      INSERT INTO storage.objects(bucket_id, name, metadata) VALUES ('product-images', 'big', jsonb_build_object('size', ceil(1073741824 * r.share)::bigint));
      PERFORM public.check_supabase_usage();
      SELECT count(*) INTO v_n FROM public.notifications WHERE type = 'usage' AND audience = 'admin';
      ASSERT v_n = r.alerts, format('step %s: %s alerts', r.step, v_n);
    END LOOP;
    UPDATE public.notifications SET created_at = now() - interval '7 days';
    PERFORM public.check_supabase_usage();
    ASSERT (SELECT count(*) = 4 FROM public.notifications WHERE type = 'usage'), 'again after a week';

    RAISE EXCEPTION USING ERRCODE = 'ZZ999', MESSAGE = 'undo';
  EXCEPTION WHEN SQLSTATE 'ZZ999' THEN RAISE NOTICE 'settings_safety: all tests passed';
  END;
END $tests$;
