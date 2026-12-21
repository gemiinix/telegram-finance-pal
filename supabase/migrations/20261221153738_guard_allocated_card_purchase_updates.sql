-- Prevent manual status or amount edits from bypassing invoice payment allocations.
CREATE OR REPLACE FUNCTION public.guard_allocated_card_purchase_updates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
DECLARE
  v_account_type text;
  v_allocated numeric(14,2);
BEGIN
  IF OLD.type <> 'expense' OR OLD.account_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT a.type
    INTO v_account_type
    FROM public.accounts a
   WHERE a.id = OLD.account_id
     AND a.user_id = OLD.user_id;

  IF v_account_type IS DISTINCT FROM 'credit' THEN
    RETURN NEW;
  END IF;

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

  IF NEW.paid IS TRUE
     AND OLD.paid IS DISTINCT FROM TRUE
     AND v_allocated < NEW.amount THEN
    RAISE EXCEPTION 'Uma compra de cartão só pode ser marcada como paga quando houver alocações que quitem seu valor integral'
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER guard_allocated_card_purchase_before_update
BEFORE UPDATE ON public.transactions
FOR EACH ROW
EXECUTE FUNCTION public.guard_allocated_card_purchase_updates();

REVOKE EXECUTE ON FUNCTION public.guard_allocated_card_purchase_updates() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.validate_invoice_payment_record() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.validate_invoice_payment_allocation() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refresh_transaction_paid_from_invoice_allocations() FROM PUBLIC, anon, authenticated;
