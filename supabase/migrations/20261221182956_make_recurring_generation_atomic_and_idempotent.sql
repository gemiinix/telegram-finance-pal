-- Link each generated expense to the exact recurrence occurrence that created it.
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS recurring_transaction_id uuid
    REFERENCES public.recurring_transactions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS recurrence_due_date date;

ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_recurring_due_requires_recurrence
  CHECK (recurring_transaction_id IS NULL OR recurrence_due_date IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS transactions_recurring_occurrence_unique_idx
  ON public.transactions (user_id, recurring_transaction_id, recurrence_due_date)
  WHERE recurring_transaction_id IS NOT NULL;

-- A user may only attach an expense to one of their own recurring schedules.
CREATE OR REPLACE FUNCTION public.validate_recurring_transaction_reference()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
DECLARE
  v_owner_id uuid;
BEGIN
  IF NEW.recurring_transaction_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.recurrence_due_date IS NULL THEN
    RAISE EXCEPTION 'A recurring transaction must include its scheduled date'
      USING ERRCODE = '23514';
  END IF;

  SELECT r.user_id
    INTO v_owner_id
    FROM public.recurring_transactions r
   WHERE r.id = NEW.recurring_transaction_id;

  IF NOT FOUND OR v_owner_id IS DISTINCT FROM NEW.user_id THEN
    RAISE EXCEPTION 'Recurring transaction does not belong to this transaction owner'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS validate_recurring_transaction_reference_before_write
  ON public.transactions;

CREATE TRIGGER validate_recurring_transaction_reference_before_write
BEFORE INSERT OR UPDATE OF recurring_transaction_id, recurrence_due_date, user_id
ON public.transactions
FOR EACH ROW
EXECUTE FUNCTION public.validate_recurring_transaction_reference();

REVOKE ALL ON FUNCTION public.validate_recurring_transaction_reference()
  FROM PUBLIC, anon, authenticated;

-- Insert the expense and move the schedule forward in the same transaction.
-- The row lock serializes concurrent requests for the same recurrence.
CREATE OR REPLACE FUNCTION public.generate_recurring_transaction(
  p_recurring_transaction_id uuid,
  p_expected_due_date date
)
RETURNS TABLE (
  transaction_id uuid,
  recurrence_due_date date,
  next_due date,
  already_generated boolean
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_rec public.recurring_transactions%ROWTYPE;
  v_existing_transaction_id uuid;
  v_next_due date;
  v_account_type text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required'
      USING ERRCODE = '42501';
  END IF;

  IF p_recurring_transaction_id IS NULL OR p_expected_due_date IS NULL THEN
    RAISE EXCEPTION 'A recurrence and its expected due date are required'
      USING ERRCODE = '22023';
  END IF;

  SELECT r.*
    INTO v_rec
    FROM public.recurring_transactions r
   WHERE r.id = p_recurring_transaction_id
     AND r.user_id = v_user_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recurrence not found or not owned by the current user'
      USING ERRCODE = '42501';
  END IF;

  -- Idempotent retry: return the occurrence already created by an earlier call.
  IF v_rec.next_due IS DISTINCT FROM p_expected_due_date THEN
    SELECT t.id
      INTO v_existing_transaction_id
      FROM public.transactions t
     WHERE t.user_id = v_user_id
       AND t.recurring_transaction_id = p_recurring_transaction_id
       AND t.recurrence_due_date = p_expected_due_date
     LIMIT 1;

    IF FOUND THEN
      RETURN QUERY
      SELECT v_existing_transaction_id, p_expected_due_date, v_rec.next_due, true;
      RETURN;
    END IF;

    RAISE EXCEPTION 'The recurrence date has changed. Refresh the list before generating it again.'
      USING ERRCODE = '40001';
  END IF;

  -- Recover safely if a linked occurrence exists but the schedule still points to it.
  SELECT t.id
    INTO v_existing_transaction_id
    FROM public.transactions t
   WHERE t.user_id = v_user_id
     AND t.recurring_transaction_id = p_recurring_transaction_id
     AND t.recurrence_due_date = p_expected_due_date
   LIMIT 1;

  IF FOUND THEN
    v_next_due := CASE v_rec.frequency
      WHEN 'weekly' THEN v_rec.next_due + 7
      WHEN 'biweekly' THEN v_rec.next_due + 14
      WHEN 'monthly' THEN (v_rec.next_due + interval '1 month')::date
      WHEN 'yearly' THEN (v_rec.next_due + interval '1 year')::date
      ELSE NULL
    END;

    IF v_next_due IS NULL THEN
      RAISE EXCEPTION 'Unsupported recurrence frequency: %', v_rec.frequency
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.recurring_transactions r
       SET next_due = v_next_due,
           updated_at = now()
     WHERE r.id = p_recurring_transaction_id
       AND r.user_id = v_user_id;

    RETURN QUERY
    SELECT v_existing_transaction_id, p_expected_due_date, v_next_due, true;
    RETURN;
  END IF;

  IF NOT v_rec.active THEN
    RAISE EXCEPTION 'This recurrence is inactive'
      USING ERRCODE = '22023';
  END IF;

  IF v_rec.amount IS NULL OR v_rec.amount <= 0 THEN
    RAISE EXCEPTION 'The recurrence amount must be greater than zero'
      USING ERRCODE = '22023';
  END IF;

  IF v_rec.account_id IS NOT NULL THEN
    SELECT a.type
      INTO v_account_type
      FROM public.accounts a
     WHERE a.id = v_rec.account_id
       AND a.user_id = v_user_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'The selected account does not belong to the current user'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_rec.category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
      FROM public.categories c
     WHERE c.id = v_rec.category_id
       AND c.user_id = v_user_id
  ) THEN
    RAISE EXCEPTION 'The selected category does not belong to the current user'
      USING ERRCODE = '42501';
  END IF;

  v_next_due := CASE v_rec.frequency
    WHEN 'weekly' THEN v_rec.next_due + 7
    WHEN 'biweekly' THEN v_rec.next_due + 14
    WHEN 'monthly' THEN (v_rec.next_due + interval '1 month')::date
    WHEN 'yearly' THEN (v_rec.next_due + interval '1 year')::date
    ELSE NULL
  END;

  IF v_next_due IS NULL THEN
    RAISE EXCEPTION 'Unsupported recurrence frequency: %', v_rec.frequency
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.transactions (
    user_id,
    type,
    amount,
    description,
    transaction_date,
    purchase_date,
    due_date,
    paid,
    source,
    account_id,
    category_id,
    recurring_transaction_id,
    recurrence_due_date
  )
  VALUES (
    v_user_id,
    'expense',
    v_rec.amount,
    v_rec.title,
    p_expected_due_date,
    p_expected_due_date,
    CASE WHEN v_account_type IS DISTINCT FROM 'credit' THEN p_expected_due_date ELSE NULL END,
    false,
    'manual',
    v_rec.account_id,
    v_rec.category_id,
    v_rec.id,
    p_expected_due_date
  )
  RETURNING id INTO v_existing_transaction_id;

  UPDATE public.recurring_transactions r
     SET next_due = v_next_due,
         updated_at = now()
   WHERE r.id = p_recurring_transaction_id
     AND r.user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Could not advance the recurring schedule'
      USING ERRCODE = '40001';
  END IF;

  RETURN QUERY
  SELECT v_existing_transaction_id, p_expected_due_date, v_next_due, false;
END;
$function$;

REVOKE ALL ON FUNCTION public.generate_recurring_transaction(uuid, date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_recurring_transaction(uuid, date)
  TO authenticated;
