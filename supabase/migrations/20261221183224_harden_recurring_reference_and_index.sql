DROP INDEX IF EXISTS public.transactions_recurring_occurrence_unique_idx;

CREATE UNIQUE INDEX transactions_recurring_occurrence_unique_idx
  ON public.transactions (recurring_transaction_id, recurrence_due_date, user_id)
  WHERE recurring_transaction_id IS NOT NULL;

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

  IF NEW.type IS DISTINCT FROM 'expense' THEN
    RAISE EXCEPTION 'A recurring transaction reference can only be attached to an expense'
      USING ERRCODE = '23514';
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
BEFORE INSERT OR UPDATE OF recurring_transaction_id, recurrence_due_date, user_id, type
ON public.transactions
FOR EACH ROW
EXECUTE FUNCTION public.validate_recurring_transaction_reference();

REVOKE ALL ON FUNCTION public.validate_recurring_transaction_reference()
  FROM PUBLIC, anon, authenticated;
