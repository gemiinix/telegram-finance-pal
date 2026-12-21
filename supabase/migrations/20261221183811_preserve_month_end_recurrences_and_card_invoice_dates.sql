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
  v_closing_day integer;
  v_payment_due_day integer;
  v_month_offset integer;
  v_target_month timestamp without time zone;
  v_target_year integer;
  v_days_in_target_month integer;
  v_invoice_month date;
  v_due_date date;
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
    CASE v_rec.frequency
      WHEN 'weekly' THEN
        v_next_due := v_rec.next_due + 7;
      WHEN 'biweekly' THEN
        v_next_due := v_rec.next_due + 14;
      WHEN 'monthly' THEN
        v_target_month := date_trunc('month', v_rec.next_due::timestamp) + interval '1 month';
        v_days_in_target_month := EXTRACT(DAY FROM (v_target_month + interval '1 month - 1 day'))::integer;
        v_next_due := make_date(
          EXTRACT(YEAR FROM v_target_month)::integer,
          EXTRACT(MONTH FROM v_target_month)::integer,
          LEAST(v_rec.anchor_day, v_days_in_target_month)
        );
      WHEN 'yearly' THEN
        v_target_year := EXTRACT(YEAR FROM v_rec.next_due)::integer + 1;
        v_target_month := make_timestamp(v_target_year, v_rec.anchor_month, 1, 0, 0, 0);
        v_days_in_target_month := EXTRACT(DAY FROM (v_target_month + interval '1 month - 1 day'))::integer;
        v_next_due := make_date(
          v_target_year,
          v_rec.anchor_month,
          LEAST(v_rec.anchor_day, v_days_in_target_month)
        );
      ELSE
        RAISE EXCEPTION 'Unsupported recurrence frequency: %', v_rec.frequency
          USING ERRCODE = '22023';
    END CASE;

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
    SELECT a.type, a.statement_closing_day, a.payment_due_day
      INTO v_account_type, v_closing_day, v_payment_due_day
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

  CASE v_rec.frequency
    WHEN 'weekly' THEN
      v_next_due := v_rec.next_due + 7;
    WHEN 'biweekly' THEN
      v_next_due := v_rec.next_due + 14;
    WHEN 'monthly' THEN
      v_target_month := date_trunc('month', v_rec.next_due::timestamp) + interval '1 month';
      v_days_in_target_month := EXTRACT(DAY FROM (v_target_month + interval '1 month - 1 day'))::integer;
      v_next_due := make_date(
        EXTRACT(YEAR FROM v_target_month)::integer,
        EXTRACT(MONTH FROM v_target_month)::integer,
        LEAST(v_rec.anchor_day, v_days_in_target_month)
      );
    WHEN 'yearly' THEN
      v_target_year := EXTRACT(YEAR FROM v_rec.next_due)::integer + 1;
      v_target_month := make_timestamp(v_target_year, v_rec.anchor_month, 1, 0, 0, 0);
      v_days_in_target_month := EXTRACT(DAY FROM (v_target_month + interval '1 month - 1 day'))::integer;
      v_next_due := make_date(
        v_target_year,
        v_rec.anchor_month,
        LEAST(v_rec.anchor_day, v_days_in_target_month)
      );
    ELSE
      RAISE EXCEPTION 'Unsupported recurrence frequency: %', v_rec.frequency
        USING ERRCODE = '22023';
  END CASE;

  -- Credit card purchases must use the same closing/due-day calculation as manual purchases.
  IF v_account_type = 'credit' THEN
    v_month_offset :=
      CASE WHEN COALESCE(v_closing_day, 0) > 0
                 AND EXTRACT(DAY FROM p_expected_due_date) >= v_closing_day
           THEN 1 ELSE 0 END
      +
      CASE WHEN COALESCE(v_closing_day, 0) > 0
                 AND COALESCE(v_payment_due_day, 0) > 0
                 AND v_payment_due_day <= v_closing_day
           THEN 1 ELSE 0 END;

    v_invoice_month := (
      date_trunc('month', p_expected_due_date::timestamp)
      + make_interval(months => v_month_offset)
    )::date;

    IF COALESCE(v_payment_due_day, 0) > 0 THEN
      v_target_month := date_trunc('month', v_invoice_month::timestamp);
      v_days_in_target_month := EXTRACT(DAY FROM (v_target_month + interval '1 month - 1 day'))::integer;
      v_due_date := make_date(
        EXTRACT(YEAR FROM v_target_month)::integer,
        EXTRACT(MONTH FROM v_target_month)::integer,
        LEAST(v_payment_due_day, v_days_in_target_month)
      );
    ELSE
      -- Keep parity with the application's getDueDateFromInvoiceMonth fallback.
      v_due_date := v_invoice_month;
    END IF;
  ELSE
    v_invoice_month := NULL;
    v_due_date := p_expected_due_date;
  END IF;

  INSERT INTO public.transactions (
    user_id,
    type,
    amount,
    description,
    transaction_date,
    purchase_date,
    due_date,
    invoice_month,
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
    v_due_date,
    p_expected_due_date,
    v_due_date,
    v_invoice_month,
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
