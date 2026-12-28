-- Campaigns: emails to the team about what changed in the admin. Safe to run more than once.
-- A team email is a campaign with audience 'team'. Its updates are kept with it, so the admin can
-- change the text before sending and see later what was sent.
ALTER TABLE public.campaigns ADD COLUMN IF NOT EXISTS team_updates jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.campaigns DROP CONSTRAINT IF EXISTS campaigns_audience_check;
ALTER TABLE public.campaigns ADD CONSTRAINT campaigns_audience_check
  CHECK (audience IN ('business', 'newsletter', 'team'));

NOTIFY pgrst, 'reload schema';
