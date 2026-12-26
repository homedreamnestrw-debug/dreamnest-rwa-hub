-- Monthly sales goal shown on Admin > Analytics. Administrators only. Safe to run more than once.
CREATE TABLE IF NOT EXISTS public.sales_goals (
  month date PRIMARY KEY CHECK (extract(day FROM month) = 1),
  amount bigint NOT NULL CHECK (amount > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sales_goals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_goals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sales_goals TO authenticated;
GRANT ALL ON public.sales_goals TO service_role;

DROP POLICY IF EXISTS "Admins manage sales goals" ON public.sales_goals;
CREATE POLICY "Admins manage sales goals" ON public.sales_goals FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

NOTIFY pgrst, 'reload schema';
