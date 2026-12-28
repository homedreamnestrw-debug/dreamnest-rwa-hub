-- Tests for my_devices and sign_out_device. Rolls everything back.
DO $tests$
DECLARE v_me uuid; v_other uuid; v_here uuid; v_phone uuid; v_theirs uuid; v_n integer;
BEGIN
  BEGIN
    INSERT INTO auth.users(email) VALUES ('dev-me@example.com') RETURNING id INTO v_me;
    INSERT INTO auth.users(email) VALUES ('dev-other@example.com') RETURNING id INTO v_other;
    INSERT INTO auth.sessions(id, user_id, created_at, updated_at) VALUES (gen_random_uuid(), v_me, now(), now()) RETURNING id INTO v_here;
    INSERT INTO auth.sessions(id, user_id, created_at, updated_at) VALUES (gen_random_uuid(), v_me, now() - interval '3 days', now()) RETURNING id INTO v_phone;
    INSERT INTO auth.sessions(id, user_id, created_at, updated_at) VALUES (gen_random_uuid(), v_other, now(), now()) RETURNING id INTO v_theirs;
    INSERT INTO auth.sessions(id, user_id, created_at, updated_at, not_after) VALUES (gen_random_uuid(), v_me, now(), now(), now() - interval '1 hour');

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_me, 'session_id', v_here)::text, true);
    -- 1. Only one's own, still valid sign-ins, this device first.
    SELECT count(*) INTO v_n FROM public.my_devices();
    ASSERT v_n = 2, 'own devices';
    ASSERT (SELECT id FROM public.my_devices() LIMIT 1) = v_here AND (SELECT is_current FROM public.my_devices() LIMIT 1);
    -- 2. Signing out works once, and never for someone else.
    PERFORM public.sign_out_device(v_phone);
    ASSERT (SELECT count(*) FROM public.my_devices()) = 1;
    BEGIN PERFORM public.sign_out_device(v_theirs); RAISE EXCEPTION 'signed out someone else';
    EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'This device is already signed out', SQLERRM; END;
    -- 3. Visitors get nothing.
    SET LOCAL ROLE anon;
    BEGIN PERFORM * FROM public.my_devices(); RAISE EXCEPTION 'open to visitors';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RAISE EXCEPTION 'ROLLBACK_OK';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'ROLLBACK_OK' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'signed_in_devices: all tests passed';
END $tests$;
