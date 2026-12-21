CREATE OR REPLACE FUNCTION public.validate_invoice_payment_allocation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  v_payment record;
  v_purchase record;
  v_source_date date;
  v_statement_closing_day integer;
  v_payment_due_day integer;
  v_closing_offset integer;
  v_due_offset integer;
  v_installment_offset integer;
  v_expected_month date;
  v_payment_allocated numeric(14,2);
  v_purchase_allocated numeric(14,2);
BEGIN
  IF auth.uid() IS NULL OR NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Acesso não autorizado para distribuir o pagamento'
      USING ERRCODE = '42501';
  END IF;

  -- This trigger runs as its owner so it can lock the header row without
  -- granting UPDATE on the immutable invoice_payments table to end users.
  SELECT ip.user_id, ip.card_account_id, ip.amount, ip.invoice_month
    INTO v_payment
    FROM public.invoice_payments ip
   WHERE ip.id = NEW.payment_id
     AND ip.user_id = NEW.user_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pagamento de fatura não encontrado ou sem permissão'
      USING ERRCODE = '42501';
  END IF;

  SELECT t.user_id, t.account_id, t.type, t.amount, t.paid,
         COALESCE(t.purchase_date, t.transaction_date) AS source_date,
         t.installment_number
    INTO v_purchase
    FROM public.transactions t
   WHERE t.id = NEW.transaction_id
     AND t.user_id = NEW.user_id
   FOR UPDATE;

  IF NOT FOUND
     OR v_purchase.account_id IS DISTINCT FROM v_payment.card_account_id
     OR v_purchase.type <> 'expense'
     OR COALESCE(v_purchase.paid, false) THEN
    RAISE EXCEPTION 'A compra não pertence à fatura ou já foi quitada'
      USING ERRCODE = '22023';
  END IF;

  SELECT a.statement_closing_day, a.payment_due_day
    INTO v_statement_closing_day, v_payment_due_day
    FROM public.accounts a
   WHERE a.id = v_payment.card_account_id
     AND a.user_id = NEW.user_id
     AND a.type = 'credit';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cartão de crédito inválido'
      USING ERRCODE = '22023';
  END IF;

  v_source_date := v_purchase.source_date;
  v_closing_offset := CASE
    WHEN COALESCE(v_statement_closing_day, 0) > 0
     AND EXTRACT(DAY FROM v_source_date) >= v_statement_closing_day THEN 1
    ELSE 0
  END;

  v_due_offset := CASE
    WHEN COALESCE(v_statement_closing_day, 0) > 0
     AND COALESCE(v_payment_due_day, 0) > 0
     AND v_payment_due_day <= v_statement_closing_day
    THEN 1 ELSE 0
  END;

  v_installment_offset := CASE
    WHEN COALESCE(v_purchase.installment_number, 0) > 0
      THEN GREATEST(v_purchase.installment_number - 1, 0)
    ELSE 0
  END;

  v_expected_month := (
    date_trunc('month', v_source_date::timestamp)
    + make_interval(months => v_closing_offset + v_due_offset + v_installment_offset)
  )::date;

  IF v_expected_month IS DISTINCT FROM v_payment.invoice_month THEN
    RAISE EXCEPTION 'A compra não pertence ao mês de fatura informado'
      USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(sum(a.amount), 0)
    INTO v_purchase_allocated
    FROM public.invoice_payment_allocations a
   WHERE a.transaction_id = NEW.transaction_id
     AND a.user_id = NEW.user_id
     AND a.id IS DISTINCT FROM NEW.id;

  SELECT COALESCE(sum(a.amount), 0)
    INTO v_payment_allocated
    FROM public.invoice_payment_allocations a
   WHERE a.payment_id = NEW.payment_id
     AND a.user_id = NEW.user_id
     AND a.id IS DISTINCT FROM NEW.id;

  IF NEW.amount <= 0 OR NEW.amount <> round(NEW.amount, 2)
     OR v_purchase_allocated + NEW.amount > v_purchase.amount
     OR v_payment_allocated + NEW.amount > v_payment.amount THEN
    RAISE EXCEPTION 'A distribuição excede o valor disponível da compra ou do pagamento'
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.validate_invoice_payment_allocation()
  FROM PUBLIC, anon, authenticated;
