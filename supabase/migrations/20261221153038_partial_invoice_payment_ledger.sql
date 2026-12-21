-- Partial credit-card invoice payments with immutable purchase amounts and an auditable allocation ledger.

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS transactions_source_check;

ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_source_check
  CHECK (source IS NULL OR source = ANY (ARRAY['manual'::text, 'telegram'::text, 'invoice_payment'::text]));

CREATE TABLE public.invoice_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  card_account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  payment_account_id uuid REFERENCES public.accounts(id) ON DELETE SET NULL,
  payment_transaction_id uuid NOT NULL UNIQUE REFERENCES public.transactions(id) ON DELETE CASCADE,
  invoice_month date NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  payment_date date NOT NULL,
  description text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invoice_payments_month_start_check
    CHECK (invoice_month = date_trunc('month', invoice_month)::date)
);

CREATE TABLE public.invoice_payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  payment_id uuid NOT NULL REFERENCES public.invoice_payments(id) ON DELETE CASCADE,
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invoice_payment_allocations_unique_purchase
    UNIQUE (payment_id, transaction_id)
);

CREATE INDEX invoice_payments_user_invoice_idx
  ON public.invoice_payments(user_id, card_account_id, invoice_month, payment_date);

CREATE INDEX invoice_payment_allocations_transaction_idx
  ON public.invoice_payment_allocations(transaction_id);

CREATE INDEX invoice_payment_allocations_payment_idx
  ON public.invoice_payment_allocations(payment_id);

ALTER TABLE public.invoice_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_payment_allocations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.invoice_payments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.invoice_payment_allocations FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT ON TABLE public.invoice_payments TO authenticated;
GRANT SELECT, INSERT ON TABLE public.invoice_payment_allocations TO authenticated;

CREATE POLICY "Users can view own invoice payments"
  ON public.invoice_payments FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can register own invoice payments"
  ON public.invoice_payments FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can view own invoice payment allocations"
  ON public.invoice_payment_allocations FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can register own invoice payment allocations"
  ON public.invoice_payment_allocations FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE OR REPLACE FUNCTION public.validate_invoice_payment_record()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
DECLARE
  v_payment_user uuid;
  v_payment_type text;
  v_payment_source text;
  v_payment_amount numeric(14,2);
  v_payment_account uuid;
  v_transfer_account uuid;
BEGIN
  IF NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Acesso não autorizado para registrar o pagamento'
      USING ERRCODE = '42501';
  END IF;

  SELECT t.user_id, t.type, t.source, t.amount, t.account_id, t.transfer_account_id
    INTO v_payment_user, v_payment_type, v_payment_source, v_payment_amount,
         v_payment_account, v_transfer_account
    FROM public.transactions t
   WHERE t.id = NEW.payment_transaction_id;

  IF NOT FOUND
     OR v_payment_user IS DISTINCT FROM NEW.user_id
     OR v_payment_type <> 'transfer'
     OR v_payment_source <> 'invoice_payment'
     OR v_payment_amount <> NEW.amount
     OR v_payment_account IS DISTINCT FROM NEW.payment_account_id
     OR v_transfer_account IS DISTINCT FROM NEW.card_account_id THEN
    RAISE EXCEPTION 'O lançamento financeiro não corresponde ao pagamento da fatura'
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER validate_invoice_payment_record_before_insert
BEFORE INSERT ON public.invoice_payments
FOR EACH ROW EXECUTE FUNCTION public.validate_invoice_payment_record();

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

  v_expected_month := date_trunc(
    'month',
    v_source_date::timestamp + make_interval(months => v_closing_offset + v_due_offset + v_installment_offset)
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

CREATE TRIGGER validate_invoice_payment_allocation_before_insert
BEFORE INSERT ON public.invoice_payment_allocations
FOR EACH ROW EXECUTE FUNCTION public.validate_invoice_payment_allocation();

CREATE OR REPLACE FUNCTION public.refresh_transaction_paid_from_invoice_allocations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
DECLARE
  v_transaction_id uuid;
  v_user_id uuid;
  v_amount numeric(14,2);
  v_allocated numeric(14,2);
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_transaction_id := OLD.transaction_id;
    v_user_id := OLD.user_id;
  ELSE
    v_transaction_id := NEW.transaction_id;
    v_user_id := NEW.user_id;
  END IF;

  SELECT t.amount
    INTO v_amount
    FROM public.transactions t
   WHERE t.id = v_transaction_id
     AND t.user_id = v_user_id;

  IF NOT FOUND THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;

  SELECT COALESCE(sum(a.amount), 0)
    INTO v_allocated
    FROM public.invoice_payment_allocations a
   WHERE a.transaction_id = v_transaction_id
     AND a.user_id = v_user_id;

  UPDATE public.transactions
     SET paid = (v_allocated >= v_amount),
         paid_at = CASE WHEN v_allocated >= v_amount THEN COALESCE(paid_at, now()) ELSE NULL END
   WHERE id = v_transaction_id
     AND user_id = v_user_id
     AND type = 'expense';

  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$function$;

CREATE TRIGGER refresh_transaction_paid_after_allocation_change
AFTER INSERT OR DELETE ON public.invoice_payment_allocations
FOR EACH ROW EXECUTE FUNCTION public.refresh_transaction_paid_from_invoice_allocations();

-- Recalculate credit-card liabilities using the unpaid remainder of each purchase.
CREATE OR REPLACE FUNCTION public.fn_update_account_balance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  v_account_id uuid;
  v_account_ids uuid[] := ARRAY[]::uuid[];
  v_user_id uuid;
  v_account_type text;
  v_account_user_id uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_user_id := NEW.user_id;
    IF NEW.account_id IS NOT NULL THEN
      v_account_ids := array_append(v_account_ids, NEW.account_id);
    END IF;
    IF NEW.type = 'transfer' AND NEW.transfer_account_id IS NOT NULL THEN
      v_account_ids := array_append(v_account_ids, NEW.transfer_account_id);
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    v_user_id := OLD.user_id;
    IF OLD.account_id IS NOT NULL THEN
      v_account_ids := array_append(v_account_ids, OLD.account_id);
    END IF;
    IF OLD.type = 'transfer' AND OLD.transfer_account_id IS NOT NULL THEN
      v_account_ids := array_append(v_account_ids, OLD.transfer_account_id);
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    v_user_id := NEW.user_id;
    IF NEW.account_id IS NOT NULL THEN
      v_account_ids := array_append(v_account_ids, NEW.account_id);
    END IF;
    IF OLD.account_id IS NOT NULL AND OLD.account_id IS DISTINCT FROM NEW.account_id THEN
      v_account_ids := array_append(v_account_ids, OLD.account_id);
    END IF;
    IF NEW.type = 'transfer' AND NEW.transfer_account_id IS NOT NULL THEN
      v_account_ids := array_append(v_account_ids, NEW.transfer_account_id);
    END IF;
    IF OLD.type = 'transfer' AND OLD.transfer_account_id IS NOT NULL
       AND (NEW.type IS DISTINCT FROM 'transfer'
            OR OLD.transfer_account_id IS DISTINCT FROM NEW.transfer_account_id) THEN
      v_account_ids := array_append(v_account_ids, OLD.transfer_account_id);
    END IF;
  END IF;

  FOR v_account_id IN
    SELECT DISTINCT account_id
      FROM unnest(v_account_ids) AS ids(account_id)
     WHERE account_id IS NOT NULL
  LOOP
    SELECT a.type, a.user_id
      INTO v_account_type, v_account_user_id
      FROM public.accounts a
     WHERE a.id = v_account_id;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    IF v_account_user_id IS DISTINCT FROM v_user_id THEN
      RAISE EXCEPTION 'Transaction account does not belong to its owner';
    END IF;

    IF v_account_type = 'credit' THEN
      UPDATE public.accounts a
         SET current_balance = -COALESCE((
           SELECT SUM(GREATEST(COALESCE(t.amount, 0) - COALESCE((
             SELECT SUM(alloc.amount)
               FROM public.invoice_payment_allocations alloc
              WHERE alloc.transaction_id = t.id
                AND alloc.user_id = v_user_id
           ), 0), 0))
             FROM public.transactions t
            WHERE t.account_id = v_account_id
              AND t.type = 'expense'
              AND COALESCE(t.paid, false) = false
         ), 0)
       WHERE a.id = v_account_id
         AND a.user_id = v_user_id;
    ELSE
      UPDATE public.accounts a
         SET current_balance =
           COALESCE(a.initial_balance, 0)
           + COALESCE((
             SELECT SUM(COALESCE(t.amount, 0))
               FROM public.transactions t
              WHERE t.account_id = v_account_id
                AND t.type = 'income'
                AND COALESCE(t.paid, false) = true
           ), 0)
           - COALESCE((
             SELECT SUM(COALESCE(t.amount, 0))
               FROM public.transactions t
              WHERE t.account_id = v_account_id
                AND t.type = 'expense'
                AND COALESCE(t.paid, false) = true
           ), 0)
           - COALESCE((
             SELECT SUM(COALESCE(t.amount, 0))
               FROM public.transactions t
              WHERE t.account_id = v_account_id
                AND t.type = 'transfer'
                AND COALESCE(t.paid, false) = true
           ), 0)
           + COALESCE((
             SELECT SUM(COALESCE(t.amount, 0))
               FROM public.transactions t
              WHERE t.transfer_account_id = v_account_id
                AND t.type = 'transfer'
                AND COALESCE(t.paid, false) = true
           ), 0)
           + COALESCE((
             SELECT SUM(COALESCE(r.difference, 0))
               FROM public.account_balance_reconciliations r
              WHERE r.account_id = v_account_id
           ), 0)
       WHERE a.id = v_account_id
         AND a.user_id = v_user_id;
    END IF;
  END LOOP;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_update_account_balance() FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.pay_invoice(uuid, uuid[], uuid, numeric, date, text, uuid);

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
     AND date_trunc(
       'month',
       COALESCE(t.purchase_date, t.transaction_date)::timestamp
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
            OR date_trunc(
              'month',
              COALESCE(t.purchase_date, t.transaction_date)::timestamp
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

REVOKE ALL ON FUNCTION public.pay_invoice(uuid, uuid[], uuid, numeric, date, text, uuid, date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pay_invoice(uuid, uuid[], uuid, numeric, date, text, uuid, date)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.undo_invoice_payment(
  p_user_id uuid,
  p_payment_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
DECLARE
  v_payment_transaction_id uuid;
BEGIN
  IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Acesso não autorizado para desfazer o pagamento'
      USING ERRCODE = '42501';
  END IF;

  SELECT ip.payment_transaction_id
    INTO v_payment_transaction_id
    FROM public.invoice_payments ip
   WHERE ip.id = p_payment_id
     AND ip.user_id = p_user_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pagamento não encontrado'
      USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM public.transactions t
   WHERE t.id = v_payment_transaction_id
     AND t.user_id = p_user_id
     AND t.type = 'transfer'
     AND t.source = 'invoice_payment';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lançamento bancário do pagamento não encontrado'
      USING ERRCODE = 'P0002';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.undo_invoice_payment(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.undo_invoice_payment(uuid, uuid)
  TO authenticated;
