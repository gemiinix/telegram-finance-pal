CREATE OR REPLACE FUNCTION public.undo_invoice_payment(
  p_user_id uuid,
  p_transaction_ids uuid[],
  p_payment_description_prefix text
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
DECLARE
  v_selected_count bigint;
  v_card_count bigint;
  v_card_account_id uuid;
  v_invoice_total numeric(14,2);
  v_payment_transaction_id uuid;
  v_payment_account_type text;
  v_updated_count bigint;
BEGIN
  IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Acesso não autorizado para desfazer o pagamento da fatura'
      USING ERRCODE = '42501';
  END IF;

  IF p_transaction_ids IS NULL
     OR cardinality(p_transaction_ids) = 0
     OR p_payment_description_prefix IS NULL
     OR trim(p_payment_description_prefix) = ''
     OR position('%' IN p_payment_description_prefix) > 0
     OR position('_' IN p_payment_description_prefix) > 0 THEN
    RAISE EXCEPTION 'Dados inválidos para desfazer o pagamento antigo'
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

  SELECT count(*),
         count(DISTINCT t.account_id),
         (array_agg(DISTINCT t.account_id))[1],
         COALESCE(sum(t.amount), 0)
    INTO v_selected_count, v_card_count, v_card_account_id, v_invoice_total
    FROM public.transactions t
   WHERE t.id = ANY(p_transaction_ids)
     AND t.user_id = p_user_id
     AND t.type = 'expense'
     AND t.paid = true;

  IF v_selected_count <> cardinality(p_transaction_ids)
     OR v_card_count <> 1
     OR v_card_account_id IS NULL THEN
    RAISE EXCEPTION 'Selecione somente compras já quitadas de uma única fatura do seu cartão'
      USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.accounts a
     WHERE a.id = v_card_account_id
       AND a.user_id = p_user_id
       AND a.type = 'credit'
  ) THEN
    RAISE EXCEPTION 'As compras selecionadas não pertencem a um cartão de crédito válido'
      USING ERRCODE = '22023';
  END IF;

  SELECT t.id, a.type
    INTO v_payment_transaction_id, v_payment_account_type
    FROM public.transactions t
    JOIN public.accounts a
      ON a.id = t.account_id
     AND a.user_id = t.user_id
   WHERE t.user_id = p_user_id
     AND t.type = 'expense'
     AND t.source = 'manual'
     AND round(t.amount, 2) = round(v_invoice_total, 2)
     AND a.type <> 'credit'
     AND left(lower(t.description), length(p_payment_description_prefix))
         = lower(p_payment_description_prefix)
   ORDER BY t.created_at DESC, t.id DESC
   LIMIT 1
   FOR UPDATE OF t;

  IF NOT FOUND OR v_payment_transaction_id IS NULL THEN
    RAISE EXCEPTION 'Não foi encontrado um pagamento antigo correspondente ao valor integral desta fatura'
      USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.transactions
     SET paid = false,
         paid_at = NULL
   WHERE id = ANY(p_transaction_ids)
     AND user_id = p_user_id
     AND type = 'expense'
     AND paid = true;

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;

  IF v_updated_count <> v_selected_count THEN
    RAISE EXCEPTION 'A fatura foi alterada durante a operação. Atualize os dados e tente novamente'
      USING ERRCODE = '40001';
  END IF;

  DELETE FROM public.transactions t
   WHERE t.id = v_payment_transaction_id
     AND t.user_id = p_user_id
     AND t.type = 'expense'
     AND t.source = 'manual';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'O lançamento bancário do pagamento antigo não foi encontrado'
      USING ERRCODE = 'P0002';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.undo_invoice_payment(uuid, uuid[], text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.undo_invoice_payment(uuid, uuid[], text)
  TO authenticated;
