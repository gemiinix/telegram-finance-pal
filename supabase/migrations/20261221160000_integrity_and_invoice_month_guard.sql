CREATE OR REPLACE FUNCTION public.validate_invoice_payment_allocation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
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
  IF NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Acesso não autorizado para distribuir o pagamento'
      USING ERRCODE = '42501';
  END IF;

  SELECT ip.user_id, ip.card_account_id, ip.amount, ip.invoice_month
    INTO v_payment
    FROM public.invoice_payments ip
   WHERE ip.id = NEW.payment_id
   FOR UPDATE;

  IF NOT FOUND OR v_payment.user_id IS DISTINCT FROM NEW.user_id THEN
    RAISE EXCEPTION 'Pagamento de fatura não encontrado ou sem permissão'
      USING ERRCODE = '42501';
  END IF;

  SELECT t.user_id, t.account_id, t.type, t.amount, t.paid,
         COALESCE(t.purchase_date, t.transaction_date) AS source_date,
         t.installment_number
    INTO v_purchase
    FROM public.transactions t
   WHERE t.id = NEW.transaction_id
   FOR UPDATE;

  IF NOT FOUND
     OR v_purchase.user_id IS DISTINCT FROM NEW.user_id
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
     AND a.id IS DISTINCT FROM NEW.id;

  SELECT COALESCE(sum(a.amount), 0)
    INTO v_payment_allocated
    FROM public.invoice_payment_allocations a
   WHERE a.payment_id = NEW.payment_id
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

CREATE OR REPLACE FUNCTION public.pay_invoice(
  p_user_id uuid,
  p_transaction_ids uuid[],
  p_payment_account_id uuid,
  p_amount numeric,
  p_payment_date date,
  p_description text,
  p_category_id uuid DEFAULT NULL,
  p_invoice_month date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
DECLARE
  v_payment_transaction_id uuid;
  v_card_account_id uuid;
  v_card_type text;
  v_payment_account_type text;
  v_closing_day integer;
  v_due_day integer;
  v_selected_count bigint;
  v_expected_count bigint;
  v_pending_total numeric(14,2);
  v_remaining numeric(14,2);
  v_purchase record;
  v_available numeric(14,2);
  v_allocation numeric(14,2);
  v_purchase_month date;
BEGIN
  IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Acesso não autorizado para registrar o pagamento da fatura'
      USING ERRCODE = '42501';
  END IF;

  IF p_transaction_ids IS NULL OR cardinality(p_transaction_ids) = 0
     OR p_payment_account_id IS NULL
     OR p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2)
     OR p_payment_date IS NULL
     OR p_description IS NULL OR trim(p_description) = ''
     OR p_invoice_month IS NULL OR p_invoice_month <> date_trunc('month', p_invoice_month)::date THEN
    RAISE EXCEPTION 'Dados inválidos para registrar o pagamento da fatura'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(p_transaction_ids) AS ids(transaction_id)
     WHERE transaction_id IS NULL
  ) OR cardinality(p_transaction_ids) <> (
    SELECT count(DISTINCT transaction_id)
      FROM unnest(p_transaction_ids) AS ids(transaction_id)
  ) THEN
    RAISE EXCEPTION 'A lista de compras da fatura contém identificadores inválidos ou repetidos'
      USING ERRCODE = '22023';
  END IF;

  PERFORM t.id
    FROM public.transactions t
   WHERE t.id = ANY(p_transaction_ids)
     AND t.user_id = p_user_id
   ORDER BY t.id
   FOR UPDATE;

  SELECT count(*), count(DISTINCT t.account_id), (array_agg(DISTINCT t.account_id))[1]
    INTO v_selected_count, v_expected_count, v_card_account_id
    FROM public.transactions t
   WHERE t.id = ANY(p_transaction_ids)
     AND t.user_id = p_user_id
     AND t.type = 'expense';

  IF v_selected_count <> cardinality(p_transaction_ids)
     OR v_expected_count <> 1
     OR v_card_account_id IS NULL THEN
    RAISE EXCEPTION 'Selecione somente compras de uma única fatura do seu próprio cartão'
      USING ERRCODE = '22023';
  END IF;

  SELECT a.type, a.statement_closing_day, a.payment_due_day
    INTO v_card_type, v_closing_day, v_due_day
    FROM public.accounts a
   WHERE a.id = v_card_account_id
     AND a.user_id = p_user_id
   FOR UPDATE;

  IF NOT FOUND OR v_card_type <> 'credit' THEN
    RAISE EXCEPTION 'Cartão de crédito inválido'
      USING ERRCODE = '22023';
  END IF;

  SELECT a.type
    INTO v_payment_account_type
    FROM public.accounts a
   WHERE a.id = p_payment_account_id
     AND a.user_id = p_user_id
   FOR UPDATE;

  IF NOT FOUND OR v_payment_account_type = 'credit' OR p_payment_account_id = v_card_account_id THEN
    RAISE EXCEPTION 'A conta de origem precisa ser uma conta sua que não seja cartão de crédito'
      USING ERRCODE = '22023';
  END IF;

  IF p_category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.categories c WHERE c.id = p_category_id AND c.user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'A categoria informada não pertence ao usuário autenticado'
      USING ERRCODE = '42501';
  END IF;

  -- The selected IDs must be the complete set of purchases in this card/month.
  SELECT count(*)
    INTO v_expected_count
    FROM public.transactions t
   WHERE t.user_id = p_user_id
     AND t.account_id = v_card_account_id
     AND t.type = 'expense'
     AND (
       date_trunc('month', COALESCE(t.purchase_date, t.transaction_date)::timestamp)
       + make_interval(months =>
           CASE WHEN COALESCE(v_closing_day, 0) > 0
                     AND EXTRACT(DAY FROM COALESCE(t.purchase_date, t.transaction_date)) >= v_closing_day
                THEN 1 ELSE 0 END
         + CASE WHEN COALESCE(v_closing_day, 0) > 0
                     AND COALESCE(v_due_day, 0) > 0
                     AND v_due_day <= v_closing_day
                THEN 1 ELSE 0 END
         + CASE WHEN COALESCE(t.installment_number, 0) > 0
                THEN GREATEST(t.installment_number - 1, 0) ELSE 0 END
       )
     )::date = p_invoice_month;

  IF v_expected_count <> cardinality(p_transaction_ids)
     OR EXISTS (
       SELECT 1
         FROM public.transactions t
        WHERE t.id = ANY(p_transaction_ids)
          AND (
            t.account_id IS DISTINCT FROM v_card_account_id
            OR t.type <> 'expense'
            OR (
              date_trunc('month', COALESCE(t.purchase_date, t.transaction_date)::timestamp)
              + make_interval(months =>
                  CASE WHEN COALESCE(v_closing_day, 0) > 0
                            AND EXTRACT(DAY FROM COALESCE(t.purchase_date, t.transaction_date)) >= v_closing_day
                       THEN 1 ELSE 0 END
                + CASE WHEN COALESCE(v_closing_day, 0) > 0
                            AND COALESCE(v_due_day, 0) > 0
                            AND v_due_day <= v_closing_day
                       THEN 1 ELSE 0 END
                + CASE WHEN COALESCE(t.installment_number, 0) > 0
                       THEN GREATEST(t.installment_number - 1, 0) ELSE 0 END
              )
            )::date <> p_invoice_month
          )
     ) THEN
    RAISE EXCEPTION 'A seleção não corresponde a todas as compras da fatura informada'
      USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(sum(GREATEST(t.amount - COALESCE(alloc.total_allocated, 0), 0))
                    FILTER (WHERE COALESCE(t.paid, false) = false), 0)
    INTO v_pending_total
    FROM public.transactions t
    LEFT JOIN LATERAL (
      SELECT sum(a.amount) AS total_allocated
        FROM public.invoice_payment_allocations a
       WHERE a.transaction_id = t.id
         AND a.user_id = p_user_id
    ) alloc ON true
   WHERE t.id = ANY(p_transaction_ids)
     AND t.user_id = p_user_id
     AND t.type = 'expense';

  IF v_pending_total <= 0 THEN
    RAISE EXCEPTION 'Esta fatura não possui valor pendente para pagamento'
      USING ERRCODE = '22023';
  END IF;

  IF p_amount > v_pending_total THEN
    RAISE EXCEPTION 'O pagamento não pode ultrapassar o saldo pendente da fatura: %',
      to_char(v_pending_total, 'FM999999990.00')
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.transactions (
    user_id, type, amount, description, transaction_date, paid, paid_at,
    source, account_id, transfer_account_id, category_id
  )
  VALUES (
    p_user_id, 'transfer', p_amount, p_description, p_payment_date, true, now(),
    'invoice_payment', p_payment_account_id, v_card_account_id, p_category_id
  )
  RETURNING id INTO v_payment_transaction_id;

  INSERT INTO public.invoice_payments (
    user_id, card_account_id, payment_account_id, payment_transaction_id,
    invoice_month, amount, payment_date, description
  )
  VALUES (
    p_user_id, v_card_account_id, p_payment_account_id, v_payment_transaction_id,
    p_invoice_month, p_amount, p_payment_date, p_description
  );

  v_remaining := p_amount;

  FOR v_purchase IN
    SELECT t.id, t.amount,
           COALESCE((
             SELECT sum(a.amount)
               FROM public.invoice_payment_allocations a
              WHERE a.transaction_id = t.id
                AND a.user_id = p_user_id
           ), 0) AS already_allocated
      FROM public.transactions t
     WHERE t.id = ANY(p_transaction_ids)
       AND t.user_id = p_user_id
       AND t.type = 'expense'
       AND COALESCE(t.paid, false) = false
     ORDER BY COALESCE(t.purchase_date, t.transaction_date), t.transaction_date,
              t.installment_number NULLS FIRST, t.id
     FOR UPDATE
  LOOP
    EXIT WHEN v_remaining <= 0;

    v_available := GREATEST(v_purchase.amount - v_purchase.already_allocated, 0);
    IF v_available <= 0 THEN
      CONTINUE;
    END IF;

    v_allocation := LEAST(v_remaining, v_available);

    INSERT INTO public.invoice_payment_allocations (
      user_id, payment_id, transaction_id, amount
    )
    SELECT p_user_id, ip.id, v_purchase.id, v_allocation
      FROM public.invoice_payments ip
     WHERE ip.payment_transaction_id = v_payment_transaction_id;

    v_remaining := v_remaining - v_allocation;
  END LOOP;

  IF v_remaining > 0 THEN
    RAISE EXCEPTION 'Não foi possível distribuir todo o valor do pagamento'
      USING ERRCODE = '22023';
  END IF;

  RETURN v_payment_transaction_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_allocated_card_purchase_updates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
DECLARE
  v_new_account_type text;
  v_old_account_type text;
  v_allocated numeric(14,2) := 0;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.type = 'expense' AND OLD.account_id IS NOT NULL THEN
    SELECT a.type INTO v_old_account_type
      FROM public.accounts a
     WHERE a.id = OLD.account_id
       AND a.user_id = OLD.user_id;

    IF v_old_account_type = 'credit' THEN
      SELECT COALESCE(sum(a.amount), 0)
        INTO v_allocated
        FROM public.invoice_payment_allocations a
       WHERE a.transaction_id = OLD.id
         AND a.user_id = OLD.user_id;

      IF v_allocated > 0 AND (
        NEW.account_id IS DISTINCT FROM OLD.account_id
        OR NEW.type IS DISTINCT FROM 'expense'
      ) THEN
        RAISE EXCEPTION 'Desfaça os pagamentos vinculados antes de mudar a conta ou o tipo desta compra'
          USING ERRCODE = '22023';
      END IF;

      IF NEW.amount < v_allocated THEN
        RAISE EXCEPTION 'O valor da compra não pode ficar abaixo do valor já pago'
          USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  IF NEW.type = 'expense' AND NEW.account_id IS NOT NULL THEN
    SELECT a.type INTO v_new_account_type
      FROM public.accounts a
     WHERE a.id = NEW.account_id
       AND a.user_id = NEW.user_id;

    IF v_new_account_type = 'credit' THEN
      IF TG_OP = 'INSERT' AND COALESCE(NEW.paid, false) THEN
        RAISE EXCEPTION 'Uma nova compra no cartão deve ser quitada pela tela de Faturas'
          USING ERRCODE = '22023';
      END IF;

      IF TG_OP = 'UPDATE' AND COALESCE(NEW.paid, false)
         AND OLD.paid IS DISTINCT FROM TRUE
         AND v_allocated < NEW.amount THEN
        RAISE EXCEPTION 'Uma compra de cartão só pode ser marcada como paga quando houver alocações que quitem seu valor integral'
          USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS guard_allocated_card_purchase_before_update ON public.transactions;
DROP TRIGGER IF EXISTS guard_allocated_card_purchase_before_insert_or_update ON public.transactions;
CREATE TRIGGER guard_allocated_card_purchase_before_insert_or_update
BEFORE INSERT OR UPDATE ON public.transactions
FOR EACH ROW EXECUTE FUNCTION public.guard_allocated_card_purchase_updates();

REVOKE EXECUTE ON FUNCTION public.guard_allocated_card_purchase_updates() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.assert_invoice_payment_allocation_total()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
DECLARE
  v_payment_id uuid;
  v_user_id uuid;
  v_expected_amount numeric(14,2);
  v_allocated_amount numeric(14,2);
BEGIN
  IF TG_TABLE_NAME = 'invoice_payments' THEN
    IF TG_OP = 'DELETE' THEN v_payment_id := OLD.id; ELSE v_payment_id := NEW.id; END IF;
  ELSE
    IF TG_OP = 'DELETE' THEN v_payment_id := OLD.payment_id; ELSE v_payment_id := NEW.payment_id; END IF;
  END IF;

  SELECT ip.user_id, ip.amount
    INTO v_user_id, v_expected_amount
    FROM public.invoice_payments ip
   WHERE ip.id = v_payment_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(sum(a.amount), 0)
    INTO v_allocated_amount
    FROM public.invoice_payment_allocations a
   WHERE a.payment_id = v_payment_id
     AND a.user_id = v_user_id;

  IF v_allocated_amount <> v_expected_amount OR v_allocated_amount <= 0 THEN
    RAISE EXCEPTION 'A soma das alocações deve corresponder exatamente ao valor do pagamento da fatura'
      USING ERRCODE = '23514';
  END IF;

  RETURN NULL;
END;
$function$;

CREATE CONSTRAINT TRIGGER invoice_payment_header_requires_complete_allocations
AFTER INSERT OR UPDATE ON public.invoice_payments
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.assert_invoice_payment_allocation_total();

CREATE CONSTRAINT TRIGGER invoice_payment_allocations_must_match_header
AFTER INSERT OR UPDATE OR DELETE ON public.invoice_payment_allocations
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.assert_invoice_payment_allocation_total();

REVOKE EXECUTE ON FUNCTION public.assert_invoice_payment_allocation_total() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.assert_invoice_payment_transfer_has_record()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
DECLARE
  v_type text;
  v_source text;
  v_amount numeric(14,2);
  v_source_account uuid;
  v_target_account uuid;
  v_matches boolean;
BEGIN
  SELECT t.type, t.source, t.amount, t.account_id, t.transfer_account_id
    INTO v_type, v_source, v_amount, v_source_account, v_target_account
    FROM public.transactions t
   WHERE t.id = NEW.id
     AND t.user_id = NEW.user_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM public.invoice_payments ip
     WHERE ip.payment_transaction_id = NEW.id
       AND ip.user_id = NEW.user_id
       AND ip.amount = v_amount
       AND ip.payment_account_id = v_source_account
       AND ip.card_account_id = v_target_account
  ) INTO v_matches;

  IF v_source = 'invoice_payment' AND (v_type <> 'transfer' OR NOT v_matches) THEN
    RAISE EXCEPTION 'Lançamentos de pagamento de fatura exigem um registro completo no histórico de pagamentos'
      USING ERRCODE = '23514';
  END IF;

  IF v_matches AND (v_source <> 'invoice_payment' OR v_type <> 'transfer') THEN
    RAISE EXCEPTION 'O lançamento vinculado ao pagamento da fatura não pode ser alterado para outro tipo'
      USING ERRCODE = '23514';
  END IF;

  RETURN NULL;
END;
$function$;

CREATE CONSTRAINT TRIGGER invoice_payment_transfer_requires_ledger_record
AFTER INSERT OR UPDATE ON public.transactions
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
WHEN (NEW.source = 'invoice_payment')
EXECUTE FUNCTION public.assert_invoice_payment_transfer_has_record();

REVOKE EXECUTE ON FUNCTION public.assert_invoice_payment_transfer_has_record() FROM PUBLIC, anon, authenticated;
