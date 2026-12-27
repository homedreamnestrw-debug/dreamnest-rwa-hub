-- Creative Studio "My posts": saved drafts, planned and posted posts, and ideas for the next one.

-- Rows without a status are the old download log. They stay, but are not shown as posts.
ALTER TABLE public.creative_assets
  ADD COLUMN IF NOT EXISTS status text,
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS thumbnail text,
  ADD COLUMN IF NOT EXISTS planned_for timestamptz,
  ADD COLUMN IF NOT EXISTS posted_at timestamptz,
  ADD COLUMN IF NOT EXISTS posted_on text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.creative_assets DROP CONSTRAINT IF EXISTS creative_assets_status_check;
ALTER TABLE public.creative_assets ADD CONSTRAINT creative_assets_status_check
  CHECK (status IS NULL OR status IN ('draft', 'posted') OR (status = 'planned' AND planned_for IS NOT NULL));
CREATE INDEX IF NOT EXISTS idx_creative_assets_status ON public.creative_assets (status, updated_at DESC) WHERE status IS NOT NULL;

CREATE OR REPLACE FUNCTION public.tg_studio_post_dates() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status = 'posted' THEN
    NEW.posted_at := COALESCE(NEW.posted_at, now());
  ELSE
    NEW.posted_at := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_studio_post_dates ON public.creative_assets;
CREATE TRIGGER trg_studio_post_dates BEFORE INSERT OR UPDATE ON public.creative_assets
  FOR EACH ROW EXECUTE FUNCTION public.tg_studio_post_dates();

-- A planned post is on the team's calendar, which sends the phone reminder at its time.
CREATE OR REPLACE FUNCTION public.tg_studio_post_calendar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  at timestamp;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.calendar_events WHERE is_system AND linked_entity_type = 'studio_post' AND linked_entity_id = OLD.id;
    RETURN OLD;
  END IF;
  IF NEW.status = 'planned' THEN
    at := NEW.planned_for AT TIME ZONE 'Africa/Kigali';
    UPDATE public.calendar_events
      SET title = 'Post: ' || COALESCE(NEW.title, 'Studio post'), start_date = at::date, start_time = at::time, status = 'pending'
      WHERE is_system AND linked_entity_type = 'studio_post' AND linked_entity_id = NEW.id;
    IF NOT FOUND THEN
      INSERT INTO public.calendar_events (title, event_type, start_date, start_time, all_day, color, priority, status,
        is_system, for_team, reminder_minutes_before, created_by, linked_entity_type, linked_entity_id)
      VALUES ('Post: ' || COALESCE(NEW.title, 'Studio post'), 'marketing', at::date, at::time, false, '#8A2C63', 'medium', 'pending',
        true, true, 0, NEW.created_by, 'studio_post', NEW.id);
    END IF;
  ELSIF NEW.status = 'posted' THEN
    UPDATE public.calendar_events SET status = 'completed'
      WHERE is_system AND linked_entity_type = 'studio_post' AND linked_entity_id = NEW.id AND status = 'pending';
  ELSE
    DELETE FROM public.calendar_events WHERE is_system AND linked_entity_type = 'studio_post' AND linked_entity_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_studio_post_calendar ON public.creative_assets;
CREATE TRIGGER trg_studio_post_calendar AFTER INSERT OR DELETE OR UPDATE OF status, planned_for, title ON public.creative_assets
  FOR EACH ROW EXECUTE FUNCTION public.tg_studio_post_calendar();

-- Ticking it off in the calendar marks the post as posted; taking the tick away plans it again.
CREATE OR REPLACE FUNCTION public.tg_calendar_studio_post() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'completed' THEN
    UPDATE public.creative_assets SET status = 'posted' WHERE id = NEW.linked_entity_id AND status = 'planned';
  ELSIF NEW.status = 'pending' THEN
    UPDATE public.creative_assets SET status = 'planned'
      WHERE id = NEW.linked_entity_id AND status = 'posted' AND planned_for IS NOT NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_calendar_studio_post ON public.calendar_events;
CREATE TRIGGER trg_calendar_studio_post AFTER UPDATE OF status ON public.calendar_events
  FOR EACH ROW WHEN (NEW.is_system AND NEW.linked_entity_type = 'studio_post' AND NEW.status IS DISTINCT FROM OLD.status)
  EXECUTE FUNCTION public.tg_calendar_studio_post();

-- The reminder opens the post itself instead of the calendar.
CREATE OR REPLACE FUNCTION public.tg_notification_studio_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  post uuid;
BEGIN
  SELECT linked_entity_id INTO post FROM public.calendar_events
    WHERE id::text = NEW.metadata->>'event_id' AND is_system AND linked_entity_type = 'studio_post';
  IF post IS NOT NULL THEN
    NEW.link := '/admin/creative-studio?post=' || post;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_notification_studio_link ON public.notifications;
CREATE TRIGGER trg_notification_studio_link BEFORE INSERT ON public.notifications
  FOR EACH ROW WHEN (NEW.type = 'calendar') EXECUTE FUNCTION public.tg_notification_studio_link();

REVOKE ALL ON FUNCTION public.tg_studio_post_dates(), public.tg_studio_post_calendar(),
  public.tg_calendar_studio_post(), public.tg_notification_studio_link() FROM PUBLIC, anon, authenticated;

-- What the ideas list needs to know about each product. "slow" keeps the sales numbers themselves out of it.
CREATE OR REPLACE FUNCTION public.studio_product_activity()
RETURNS TABLE (product_id uuid, created_at timestamptz, last_post timestamptz, planned boolean, restocked_at timestamptz, slow boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY
  WITH stock AS (
    SELECT p.id, p.created_at,
      COALESCE((SELECT sum(v.stock_quantity) FROM public.product_variants v WHERE v.product_id = p.id AND v.is_active), p.stock_quantity) AS units
    FROM public.products p WHERE p.is_active AND p.is_online
  ), posts AS (
    -- Before "My posts" a download was the only sign that a product was posted.
    SELECT a.product_id AS id, max(CASE WHEN a.status = 'posted' THEN a.posted_at WHEN a.status IS NULL THEN a.created_at END) AS at,
      bool_or(COALESCE(a.status = 'planned', false)) AS planned
    FROM public.creative_assets a WHERE a.product_id IS NOT NULL GROUP BY 1
  ), moves AS (
    SELECT s.id, s.units, m.created_at AS at, m.movement_type::text AS kind, m.new_stock - m.previous_stock AS change,
      -- Everything that changed from this moment until now, over all branches and options.
      sum(m.new_stock - m.previous_stock) OVER (PARTITION BY s.id ORDER BY m.created_at DESC) AS since
    FROM public.stock_movements m
    LEFT JOIN public.product_variants v ON v.id = m.variant_id
    JOIN stock s ON s.id = COALESCE(m.product_id, v.product_id)
    WHERE m.created_at > now() - interval '30 days'
  ), refills AS (
    -- Back in stock: the shop had none left before this delivery.
    SELECT moves.id, max(moves.at) AS at FROM moves
    WHERE moves.kind IN ('restock', 'adjustment') AND moves.change > 0 AND moves.units - moves.since <= 0
    GROUP BY 1
  ), sold AS (
    SELECT i.product_id AS id, sum(i.quantity) AS units
    FROM public.order_items i JOIN public.orders o ON o.id = i.order_id
    WHERE o.created_at > now() - interval '30 days' AND o.status::text <> 'cancelled' AND i.product_id IS NOT NULL
    GROUP BY 1
  )
  SELECT s.id, s.created_at, posts.at, COALESCE(posts.planned, false), refills.at,
    s.units >= 10 AND COALESCE(sold.units, 0) * 4 < s.units
  FROM stock s
  LEFT JOIN posts ON posts.id = s.id
  LEFT JOIN refills ON refills.id = s.id
  LEFT JOIN sold ON sold.id = s.id;
END $$;
REVOKE ALL ON FUNCTION public.studio_product_activity() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.studio_product_activity() TO authenticated;

-- Pieces sold in the 7 days before and after a post. Admin only, like the other sales numbers.
-- What counts as a sale: same rule as isSale() in src/lib/salesReport.ts.
CREATE OR REPLACE FUNCTION public.studio_post_results(p_ids uuid[])
RETURNS TABLE (post_id uuid, sold_before bigint, sold_after bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY
  SELECT a.id,
    COALESCE(sum(i.quantity) FILTER (WHERE o.created_at < a.posted_at), 0)::bigint,
    COALESCE(sum(i.quantity) FILTER (WHERE o.created_at >= a.posted_at), 0)::bigint
  FROM public.creative_assets a
  LEFT JOIN public.order_items i ON i.product_id = a.product_id
  LEFT JOIN public.orders o ON o.id = i.order_id
    AND o.created_at >= a.posted_at - interval '7 days' AND o.created_at < a.posted_at + interval '7 days'
    AND o.status::text <> 'cancelled' AND COALESCE(o.payment_status::text, '') <> 'refunded'
    AND (o.channel::text <> 'online' OR o.payment_approved OR o.payment_status::text IN ('paid', 'partial')
         OR o.status::text IN ('shipped', 'delivered'))
  WHERE a.id = ANY (p_ids) AND a.status = 'posted' AND a.product_id IS NOT NULL
  GROUP BY a.id;
END $$;
REVOKE ALL ON FUNCTION public.studio_post_results(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.studio_post_results(uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
