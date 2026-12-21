ALTER TABLE public.recurring_transactions
  ADD COLUMN IF NOT EXISTS anchor_day smallint,
  ADD COLUMN IF NOT EXISTS anchor_month smallint;

UPDATE public.recurring_transactions
   SET anchor_day = EXTRACT(DAY FROM next_due)::smallint,
       anchor_month = EXTRACT(MONTH FROM next_due)::smallint
 WHERE anchor_day IS NULL
    OR anchor_month IS NULL;

ALTER TABLE public.recurring_transactions
  ALTER COLUMN anchor_day SET NOT NULL,
  ALTER COLUMN anchor_month SET NOT NULL;

ALTER TABLE public.recurring_transactions
  ADD CONSTRAINT recurring_transactions_anchor_day_check
    CHECK (anchor_day BETWEEN 1 AND 31),
  ADD CONSTRAINT recurring_transactions_anchor_month_check
    CHECK (anchor_month BETWEEN 1 AND 12);

-- New rows created by older clients still receive a stable anchor derived from next_due.
CREATE OR REPLACE FUNCTION public.set_recurring_transaction_anchors()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
BEGIN
  IF NEW.anchor_day IS NULL THEN
    NEW.anchor_day := EXTRACT(DAY FROM NEW.next_due)::smallint;
  END IF;

  IF NEW.anchor_month IS NULL THEN
    NEW.anchor_month := EXTRACT(MONTH FROM NEW.next_due)::smallint;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS set_recurring_transaction_anchors_before_insert
  ON public.recurring_transactions;

CREATE TRIGGER set_recurring_transaction_anchors_before_insert
BEFORE INSERT ON public.recurring_transactions
FOR EACH ROW
EXECUTE FUNCTION public.set_recurring_transaction_anchors();

REVOKE ALL ON FUNCTION public.set_recurring_transaction_anchors()
  FROM PUBLIC, anon, authenticated;
