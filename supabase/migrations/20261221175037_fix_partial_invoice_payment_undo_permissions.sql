CREATE OR REPLACE FUNCTION public.undo_invoice_payment(
  p_user_id uuid,
  p_payment_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  v_payment_transaction_id uuid;
  v_payment_amount numeric(14,2);
  v_payment_account_id uuid;
  v_card_account_id uuid;
BEGIN
  IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Acesso não autorizado para desfazer o pagamento'
      USING ERRCODE = '42501';
  END IF;

  SELECT ip.payment_transaction_id,
         ip.amount,
         ip.payment_account_id,
         ip.card_account_id
    INTO v_payment_transaction_id,
         v_payment_amount,
         v_payment_account_id,
         v_card_account_id
    FROM public.invoice_payments ip
   WHERE ip.id = p_payment_id
     AND ip.user_id = p_user_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pagamento não encontrado'
      USING ERRCODE = 'P0002';
  END IF;

  -- Delete only the exact transfer linked to this owner's ledger entry.
  -- SECURITY DEFINER is required because authenticated intentionally has no
  -- DELETE privilege on the immutable payment ledger tables; the FK cascades
  -- remove the linked header and allocations atomically.
  DELETE FROM public.transactions t
   WHERE t.id = v_payment_transaction_id
     AND t.user_id = p_user_id
     AND t.type = 'transfer'
     AND t.source = 'invoice_payment'
     AND t.amount = v_payment_amount
     AND t.account_id IS NOT DISTINCT FROM v_payment_account_id
     AND t.transfer_account_id IS NOT DISTINCT FROM v_card_account_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lançamento bancário do pagamento não encontrado'
      USING ERRCODE = 'P0002';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.undo_invoice_payment(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.undo_invoice_payment(uuid, uuid)
  TO authenticated, service_role;
