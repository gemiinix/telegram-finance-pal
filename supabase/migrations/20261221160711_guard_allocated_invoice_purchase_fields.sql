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
        OR NEW.type IS DISTINCT FROM OLD.type
        OR NEW.amount IS DISTINCT FROM OLD.amount
        OR NEW.purchase_date IS DISTINCT FROM OLD.purchase_date
        OR NEW.transaction_date IS DISTINCT FROM OLD.transaction_date
        OR NEW.due_date IS DISTINCT FROM OLD.due_date
        OR NEW.invoice_month IS DISTINCT FROM OLD.invoice_month
        OR NEW.installment_number IS DISTINCT FROM OLD.installment_number
        OR NEW.installment_total IS DISTINCT FROM OLD.installment_total
      ) THEN
        RAISE EXCEPTION 'Desfaça os pagamentos vinculados antes de alterar valor, data, parcelamento ou conta desta compra'
          USING ERRCODE = '22023';
      END IF;

      IF v_allocated > 0
         AND COALESCE(NEW.paid, false) IS DISTINCT FROM (v_allocated >= NEW.amount) THEN
        RAISE EXCEPTION 'O status de quitação deve corresponder ao total alocado no histórico de pagamentos'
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

      IF TG_OP = 'UPDATE'
         AND COALESCE(NEW.paid, false)
         AND (v_old_account_type IS DISTINCT FROM 'credit' OR OLD.paid IS DISTINCT FROM TRUE)
         AND v_allocated < NEW.amount THEN
        RAISE EXCEPTION 'Uma compra de cartão só pode ser marcada como paga quando houver alocações que quitem seu valor integral'
          USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.guard_allocated_card_purchase_updates()
  FROM PUBLIC, anon, authenticated;
