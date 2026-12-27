-- Calendar: reminders for every repeat, "done" on events, and one repeat that can move or be left out.

ALTER TABLE public.calendar_events
  ADD COLUMN IF NOT EXISTS done_dates date[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS skipped_dates date[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS reminder_notified_for date;
-- 0 = the same morning (or at the set time). Empty = no reminder.
ALTER TABLE public.calendar_events ALTER COLUMN reminder_minutes_before SET DEFAULT 0;
ALTER TABLE public.calendar_tasks ADD COLUMN IF NOT EXISTS reminder_minutes_before integer DEFAULT 0;
-- "Whole team": every staff member sees it and can tick it off.
ALTER TABLE public.calendar_events ADD COLUMN IF NOT EXISTS for_team boolean NOT NULL DEFAULT false;
ALTER TABLE public.calendar_tasks ADD COLUMN IF NOT EXISTS for_team boolean NOT NULL DEFAULT false;

-- Entries the shop system makes keep a reminder.
UPDATE public.calendar_events SET reminder_minutes_before = 0 WHERE is_system AND reminder_minutes_before IS NULL;
-- What was already sent stays sent, unless the entry was moved to a later day afterwards.
UPDATE public.calendar_events
  SET reminder_notified_for = LEAST(start_date, (reminder_notified_at AT TIME ZONE 'Africa/Kigali')::date + 3)
  WHERE reminder_notified_at IS NOT NULL AND reminder_notified_for IS NULL;
UPDATE public.calendar_tasks SET reminder_notified_at = NULL
  WHERE due_date > (reminder_notified_at AT TIME ZONE 'Africa/Kigali')::date + 1;
-- Salaries, tax and licence belong under "Money and tax".
UPDATE public.calendar_events SET event_type = 'invoice'
  WHERE is_system AND title IN ('Pay staff salaries', 'Quarterly RDB / RRA filing', 'Annual trading licence & audit');

-- The days an event falls on. Same rules as occurrences() in src/components/admin/calendar/agenda.ts.
CREATE OR REPLACE FUNCTION public.calendar_occurrences(e public.calendar_events, p_from date, p_to date)
RETURNS SETOF date LANGUAGE sql STABLE SET search_path = public AS $$
  WITH rule AS (
    SELECT GREATEST(e.recurrence_interval, 1) AS every,
           CASE WHEN e.is_recurring THEN e.recurrence_rule::text END AS unit,
           e.recurrence_rule = 'weekly' AND cardinality(e.recurrence_days_of_week) > 0 AS by_weekday
  ), days AS (
    SELECT e.start_date AS d FROM rule WHERE unit IS NULL
    UNION ALL
    SELECT CASE unit
             WHEN 'daily' THEN e.start_date + n * every
             WHEN 'weekly' THEN e.start_date + n * every * 7
             WHEN 'monthly' THEN (e.start_date + make_interval(months => n * every))::date
             ELSE (e.start_date + make_interval(years => n * every))::date END
    FROM rule, generate_series(0, GREATEST(p_to - e.start_date, 0)
      / (every * CASE unit WHEN 'daily' THEN 1 WHEN 'weekly' THEN 7 WHEN 'monthly' THEN 28 ELSE 365 END)) AS n
    WHERE unit IS NOT NULL AND NOT by_weekday
    UNION ALL
    SELECT e.start_date + n
    FROM rule, generate_series(0, GREATEST(p_to - e.start_date, 0)) AS n
    WHERE unit IS NOT NULL AND by_weekday
      AND EXTRACT(DOW FROM e.start_date + n)::int = ANY (e.recurrence_days_of_week)
      AND ((e.start_date + n - date_trunc('week', e.start_date)::date) / 7) % every = 0
  ), numbered AS (
    SELECT d, row_number() OVER (ORDER BY d) AS nr FROM days
  )
  SELECT d FROM numbered
  WHERE d BETWEEN p_from AND p_to
    AND (NOT e.is_recurring OR ((e.recurrence_count IS NULL OR nr <= e.recurrence_count)
      AND (e.recurrence_end_date IS NULL OR d <= e.recurrence_end_date)))
    AND NOT d = ANY (e.skipped_dates)
  ORDER BY d;
$$;
REVOKE ALL ON FUNCTION public.calendar_occurrences(public.calendar_events, date, date) FROM PUBLIC, anon, authenticated;

-- A new date, time or reminder means a new alert.
CREATE OR REPLACE FUNCTION public.tg_calendar_reminder_reset() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'calendar_events' THEN
    IF (NEW.start_date, NEW.start_time, NEW.all_day, NEW.reminder_minutes_before, NEW.is_recurring, NEW.recurrence_rule)
       IS DISTINCT FROM (OLD.start_date, OLD.start_time, OLD.all_day, OLD.reminder_minutes_before, OLD.is_recurring, OLD.recurrence_rule) THEN
      NEW.reminder_notified_for := NULL;
    END IF;
  ELSIF (NEW.due_date, NEW.due_time, NEW.reminder_minutes_before)
        IS DISTINCT FROM (OLD.due_date, OLD.due_time, OLD.reminder_minutes_before) THEN
    NEW.reminder_notified_at := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_calendar_events_reminder_reset ON public.calendar_events;
CREATE TRIGGER trg_calendar_events_reminder_reset BEFORE UPDATE ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.tg_calendar_reminder_reset();
DROP TRIGGER IF EXISTS trg_calendar_tasks_reminder_reset ON public.calendar_tasks;
CREATE TRIGGER trg_calendar_tasks_reminder_reset BEFORE UPDATE ON public.calendar_tasks
  FOR EACH ROW EXECUTE FUNCTION public.tg_calendar_reminder_reset();

-- Runs every 5 minutes (existing job "calendar-reminders").
CREATE OR REPLACE FUNCTION public.dispatch_calendar_reminders()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  r RECORD;
  today date := (now() AT TIME ZONE 'Africa/Kigali')::date;
BEGIN
  FOR r IN
    SELECT DISTINCT ON (e.id) e.id, e.title, e.priority, e.assigned_to, o.d, due.at
    FROM public.calendar_events e
    CROSS JOIN LATERAL public.calendar_occurrences(e, today - 1, today + 2 + e.reminder_minutes_before / 1440) AS o(d)
    CROSS JOIN LATERAL (SELECT (o.d + CASE WHEN e.all_day THEN time '08:00' ELSE COALESCE(e.start_time, time '08:00') END)
                               AT TIME ZONE 'Africa/Kigali' AS at) AS due
    WHERE e.status = 'pending' AND e.reminder_minutes_before IS NOT NULL
      AND e.start_date <= today + 2 + e.reminder_minutes_before / 1440
      AND NOT o.d = ANY (e.done_dates)
      AND (e.reminder_notified_for IS NULL OR o.d > e.reminder_notified_for)
      AND now() BETWEEN due.at - make_interval(mins => e.reminder_minutes_before) AND due.at + interval '1 day'
    ORDER BY e.id, o.d DESC
  LOOP
    INSERT INTO public.notifications (audience, user_id, type, title, body, link, metadata)
    VALUES (
      CASE WHEN r.assigned_to IS NULL THEN 'staff' ELSE 'user' END, r.assigned_to, 'calendar',
      'Reminder: ' || r.title,
      'Scheduled for ' || to_char(r.at AT TIME ZONE 'Africa/Kigali', 'Dy DD Mon HH24:MI') || ' (' || r.priority::text || ' priority)',
      '/admin/calendar', jsonb_build_object('event_id', r.id));
    UPDATE public.calendar_events SET reminder_notified_for = r.d, reminder_notified_at = now() WHERE id = r.id;
  END LOOP;

  FOR r IN
    SELECT t.id, t.title, t.priority, t.assigned_to, due.at
    FROM public.calendar_tasks t
    CROSS JOIN LATERAL (SELECT (t.due_date + COALESCE(t.due_time, time '08:00')) AT TIME ZONE 'Africa/Kigali' AS at) AS due
    WHERE t.status IN ('todo', 'in_progress') AND t.due_date IS NOT NULL
      AND t.reminder_notified_at IS NULL AND t.reminder_minutes_before IS NOT NULL
      AND now() BETWEEN due.at - make_interval(mins => t.reminder_minutes_before) AND due.at + interval '1 day'
  LOOP
    INSERT INTO public.notifications (audience, user_id, type, title, body, link, metadata)
    VALUES (
      CASE WHEN r.assigned_to IS NULL THEN 'staff' ELSE 'user' END, r.assigned_to, 'calendar',
      'Task due: ' || r.title,
      'Due ' || to_char(r.at AT TIME ZONE 'Africa/Kigali', 'Dy DD Mon HH24:MI') || ' (' || r.priority::text || ' priority)',
      '/admin/calendar', jsonb_build_object('task_id', r.id));
    UPDATE public.calendar_tasks SET reminder_notified_at = now() WHERE id = r.id;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.dispatch_calendar_reminders() FROM PUBLIC, anon, authenticated;

-- Tick one day of an event as done, or undo it. Staff may also tick what is for the
-- whole team, and deliveries and restocks made by the shop system.
CREATE OR REPLACE FUNCTION public.calendar_set_done(p_event_id uuid, p_date date, p_done boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
BEGIN
  UPDATE public.calendar_events SET
    status = CASE WHEN is_recurring THEN status WHEN p_done THEN 'completed' ELSE 'pending' END::public.calendar_event_status,
    done_dates = CASE WHEN NOT is_recurring THEN done_dates
                      WHEN p_done THEN array_append(array_remove(done_dates, p_date), p_date)
                      ELSE array_remove(done_dates, p_date) END
  WHERE id = p_event_id AND (
    public.has_role(me, 'admin')
    OR ((public.has_role(me, 'staff') OR public.has_role(me, 'stock_manager'))
        AND (assigned_to = me OR created_by = me OR for_team
             OR (is_system AND linked_entity_type IN ('purchase_order', 'product')))));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'You cannot change this calendar entry';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.calendar_set_done(uuid, date, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.calendar_set_done(uuid, date, boolean) TO authenticated;

-- Stock managers get the same calendar as staff.
DROP POLICY IF EXISTS "Stock managers view own events" ON public.calendar_events;
CREATE POLICY "Stock managers view own events" ON public.calendar_events FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'stock_manager') AND (assigned_to = auth.uid() OR created_by = auth.uid() OR is_system));
DROP POLICY IF EXISTS "Stock managers create events" ON public.calendar_events;
CREATE POLICY "Stock managers create events" ON public.calendar_events FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'stock_manager') AND created_by = auth.uid());
DROP POLICY IF EXISTS "Stock managers update own events" ON public.calendar_events;
CREATE POLICY "Stock managers update own events" ON public.calendar_events FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'stock_manager') AND (assigned_to = auth.uid() OR created_by = auth.uid()))
  WITH CHECK (public.has_role(auth.uid(), 'stock_manager') AND (assigned_to = auth.uid() OR created_by = auth.uid()));
DROP POLICY IF EXISTS "Stock managers delete own events" ON public.calendar_events;
CREATE POLICY "Stock managers delete own events" ON public.calendar_events FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'stock_manager') AND created_by = auth.uid());
DROP POLICY IF EXISTS "Stock managers view own tasks" ON public.calendar_tasks;
CREATE POLICY "Stock managers view own tasks" ON public.calendar_tasks FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'stock_manager') AND (assigned_to = auth.uid() OR created_by = auth.uid()));
DROP POLICY IF EXISTS "Stock managers create tasks" ON public.calendar_tasks;
CREATE POLICY "Stock managers create tasks" ON public.calendar_tasks FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'stock_manager') AND created_by = auth.uid());
DROP POLICY IF EXISTS "Stock managers update own tasks" ON public.calendar_tasks;
CREATE POLICY "Stock managers update own tasks" ON public.calendar_tasks FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'stock_manager') AND (assigned_to = auth.uid() OR created_by = auth.uid()))
  WITH CHECK (public.has_role(auth.uid(), 'stock_manager') AND (assigned_to = auth.uid() OR created_by = auth.uid()));
DROP POLICY IF EXISTS "Stock managers delete own tasks" ON public.calendar_tasks;
CREATE POLICY "Stock managers delete own tasks" ON public.calendar_tasks FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'stock_manager') AND created_by = auth.uid());

DROP POLICY IF EXISTS "Team views team events" ON public.calendar_events;
CREATE POLICY "Team views team events" ON public.calendar_events FOR SELECT TO authenticated
  USING (for_team AND (public.has_role(auth.uid(), 'staff') OR public.has_role(auth.uid(), 'stock_manager')));
DROP POLICY IF EXISTS "Team views team tasks" ON public.calendar_tasks;
CREATE POLICY "Team views team tasks" ON public.calendar_tasks FOR SELECT TO authenticated
  USING (for_team AND (public.has_role(auth.uid(), 'staff') OR public.has_role(auth.uid(), 'stock_manager')));
DROP POLICY IF EXISTS "Team updates team tasks" ON public.calendar_tasks;
CREATE POLICY "Team updates team tasks" ON public.calendar_tasks FOR UPDATE TO authenticated
  USING (for_team AND (public.has_role(auth.uid(), 'staff') OR public.has_role(auth.uid(), 'stock_manager')))
  WITH CHECK (public.has_role(auth.uid(), 'staff') OR public.has_role(auth.uid(), 'stock_manager'));

-- One open "Restock" entry per product, ticked off by itself once the product is restocked.
CREATE OR REPLACE FUNCTION public.tg_calendar_low_stock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.stock_quantity > NEW.low_stock_threshold THEN
    UPDATE public.calendar_events SET status = 'completed'
      WHERE is_system AND status = 'pending' AND linked_entity_type = 'product' AND linked_entity_id = NEW.id;
  ELSIF OLD.stock_quantity > OLD.low_stock_threshold AND NOT EXISTS (
    SELECT 1 FROM public.calendar_events
    WHERE is_system AND status = 'pending' AND linked_entity_type = 'product' AND linked_entity_id = NEW.id) THEN
    INSERT INTO public.calendar_events (title, event_type, start_date, all_day, color, priority, status, is_system, linked_entity_type, linked_entity_id, notes)
    VALUES ('Restock: ' || NEW.name, 'operations', (now() AT TIME ZONE 'Africa/Kigali')::date, true, '#DC2626', 'high', 'pending', true, 'product', NEW.id, 'Only ' || NEW.stock_quantity || ' left');
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.tg_calendar_low_stock() FROM PUBLIC, anon, authenticated;

-- Tidy the old ones: products that were restocked, removed, or listed more than once.
UPDATE public.calendar_events e SET status = 'completed'
WHERE e.is_system AND e.status = 'pending' AND e.linked_entity_type = 'product' AND (
  NOT EXISTS (SELECT 1 FROM public.products p WHERE p.id = e.linked_entity_id AND p.stock_quantity <= p.low_stock_threshold)
  OR EXISTS (SELECT 1 FROM public.calendar_events n
             WHERE n.is_system AND n.status = 'pending' AND n.linked_entity_type = 'product'
               AND n.linked_entity_id = e.linked_entity_id AND (n.created_at, n.id) > (e.created_at, e.id)));

NOTIFY pgrst, 'reload schema';
