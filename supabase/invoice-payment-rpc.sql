-- Safely settle a credit-card invoice only for its full outstanding amount.
CREATE OR REPLACE FUNCTION public.pay_invoice(
  p_user_id UUID,
  p_transaction_ids UUID[],
  p_payment_account_id UUID,
  p_amount NUMERIC,
  p_payment_date DATE,
  p_description TEXT,
  p_category_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
DECLARE
  v_payment_id UUID;
  v_selected_count BIGINT;
  v_card_count BIGINT;
  v_credit_account_id UUID;
  v_credit_account_type TEXT;
  v_payment_account_type TEXT;
  v_pending_total NUMERIC(14,2);
  v_pending_count BIGINT;
  v_updated_count BIGINT;
BEGIN
  IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Acesso não autorizado para registrar o pagamento da fatura'
      USING ERRCODE = '42501';
  END IF;

  IF p_transaction_ids IS NULL OR cardinality(p_transaction_ids) = 0
     OR p_payment_account_id IS NULL
     OR p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2)
     OR p_payment_date IS NULL
     OR p_description IS NULL OR trim(p_description) = '' THEN
    RAISE EXCEPTION 'Dados inválidos para registrar o pagamento da fatura'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM unnest(p_transaction_ids) AS ids(transaction_id)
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

  SELECT
    count(*),
    count(DISTINCT t.account_id),
    (array_agg(DISTINCT t.account_id))[1],
    COALESCE(sum(t.amount) FILTER (WHERE t.paid = false), 0),
    count(*) FILTER (WHERE t.paid = false)
  INTO
    v_selected_count,
    v_card_count,
    v_credit_account_id,
    v_pending_total,
    v_pending_count
  FROM public.transactions t
  WHERE t.id = ANY(p_transaction_ids)
    AND t.user_id = p_user_id
    AND t.type = 'expense';

  IF v_selected_count <> cardinality(p_transaction_ids)
     OR v_card_count <> 1
     OR v_credit_account_id IS NULL THEN
    RAISE EXCEPTION 'Selecione somente compras de uma única fatura do seu próprio cartão'
      USING ERRCODE = '22023';
  END IF;

  SELECT a.type
    INTO v_credit_account_type
    FROM public.accounts a
   WHERE a.id = v_credit_account_id
     AND a.user_id = p_user_id
   FOR UPDATE;

  IF NOT FOUND OR v_credit_account_type <> 'credit' THEN
    RAISE EXCEPTION 'As compras selecionadas não pertencem a um cartão de crédito válido'
      USING ERRCODE = '22023';
  END IF;

  SELECT a.type
    INTO v_payment_account_type
    FROM public.accounts a
   WHERE a.id = p_payment_account_id
     AND a.user_id = p_user_id
   FOR UPDATE;

  IF NOT FOUND OR v_payment_account_type = 'credit' THEN
    RAISE EXCEPTION 'A conta de origem precisa ser uma conta sua que não seja cartão de crédito'
      USING ERRCODE = '22023';
  END IF;

  IF p_category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
      FROM public.categories c
     WHERE c.id = p_category_id
       AND c.user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'A categoria informada não pertence ao usuário autenticado'
      USING ERRCODE = '42501';
  END IF;

  IF v_pending_count = 0 OR v_pending_total <= 0 THEN
    RAISE EXCEPTION 'Esta fatura não possui valor pendente para quitar'
      USING ERRCODE = '22023';
  END IF;

  IF p_amount <> v_pending_total THEN
    RAISE EXCEPTION 'Pagamento parcial ainda não está disponível. O valor deve ser igual ao total pendente da fatura: %',
      to_char(v_pending_total, 'FM999999990.00')
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.transactions
     SET paid = true,
         paid_at = now()
   WHERE id = ANY(p_transaction_ids)
     AND user_id = p_user_id
     AND type = 'expense'
     AND paid = false;

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;

  IF v_updated_count <> v_pending_count THEN
    RAISE EXCEPTION 'A fatura foi alterada durante o pagamento. Atualize os dados e tente novamente'
      USING ERRCODE = '40001';
  END IF;

  INSERT INTO public.transactions (
    user_id, type, amount, description, transaction_date,
    paid, paid_at, source, account_id, category_id
  )
  VALUES (
    p_user_id, 'expense', p_amount, p_description, p_payment_date,
    true, now(), 'manual', p_payment_account_id, p_category_id
  )
  RETURNING id INTO v_payment_id;

  RETURN v_payment_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.pay_invoice(uuid, uuid[], uuid, numeric, date, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pay_invoice(uuid, uuid[], uuid, numeric, date, text, uuid)
  TO authenticated;

-- RPC: undo_invoice_payment
-- Atomically: mark transactions as unpaid, delete the payment transaction
CREATE OR REPLACE FUNCTION undo_invoice_payment(
  p_user_id UUID,
  p_transaction_ids UUID[],
  p_payment_description_prefix TEXT
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  -- 1. Mark invoice transactions as unpaid
  UPDATE transactions
  SET paid = false, paid_at = NULL
  WHERE id = ANY(p_transaction_ids)
    AND user_id = p_user_id;

  -- 2. Delete the most recent payment transaction matching the description prefix
  DELETE FROM transactions
  WHERE id = (
    SELECT id FROM transactions
    WHERE user_id = p_user_id
      AND type = 'expense'
      AND source = 'manual'
      AND description ILIKE p_payment_description_prefix || '%'
    ORDER BY created_at DESC
    LIMIT 1
  );

  -- 3. Balance is auto-updated by fn_update_account_balance trigger
END;
$$;
