-- Admin > Expenses: who recorded an expense, who was paid and how, and monthly budgets shared by all admins.
-- Safe to run more than once.
BEGIN;

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS payment_method text,
  ADD COLUMN IF NOT EXISTS paid_to text;

-- NOT VALID: older rows are left as they are, new and changed rows must follow the rule.
ALTER TABLE public.expenses DROP CONSTRAINT IF EXISTS expenses_payment_method_check;
ALTER TABLE public.expenses ADD CONSTRAINT expenses_payment_method_check
  CHECK (payment_method IN ('cash', 'mtn_momo', 'airtel_money', 'bank', 'card')) NOT VALID;
ALTER TABLE public.expenses DROP CONSTRAINT IF EXISTS expenses_paid_to_check;
ALTER TABLE public.expenses ADD CONSTRAINT expenses_paid_to_check CHECK (char_length(paid_to) <= 120) NOT VALID;
ALTER TABLE public.expenses DROP CONSTRAINT IF EXISTS expenses_amount_check;
ALTER TABLE public.expenses ADD CONSTRAINT expenses_amount_check CHECK (amount > 0) NOT VALID;

-- The person who records an expense is filled in here, so the browser cannot choose another name.
CREATE OR REPLACE FUNCTION public.tg_expense_author() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
  ELSIF auth.uid() IS NOT NULL THEN
    NEW.created_by := auth.uid();
    NEW.created_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_expense_author ON public.expenses;
CREATE TRIGGER trg_expense_author BEFORE INSERT OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.tg_expense_author();

CREATE TABLE IF NOT EXISTS public.expense_budgets (
  category text PRIMARY KEY CHECK (char_length(category) BETWEEN 1 AND 40),
  amount bigint NOT NULL CHECK (amount > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.expense_budgets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.expense_budgets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.expense_budgets TO authenticated;
GRANT ALL ON public.expense_budgets TO service_role;

DROP POLICY IF EXISTS "Admins manage expense budgets" ON public.expense_budgets;
CREATE POLICY "Admins manage expense budgets" ON public.expense_budgets FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT to_regclass('public.expense_budgets') IS NOT NULL AS expenses_update_ready;
