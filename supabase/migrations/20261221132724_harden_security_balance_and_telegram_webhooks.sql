-- Security, balance consistency, and Telegram webhook hardening.
-- The application service role is the only role allowed to manage webhook update records.

ALTER VIEW public.v_loan_summary SET (security_invoker = true);
REVOKE ALL ON TABLE public.v_loan_summary FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.v_loan_summary TO authenticated, service_role;

-- Keep SECURITY DEFINER helpers out of the public RPC surface.
REVOKE EXECUTE ON FUNCTION public.calculate_account_current_balance(uuid, text, numeric) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_account_current_balance() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_update_account_balance() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.recalc_account_balance(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reconcile_account_balance(uuid, numeric, date, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refresh_account_balance_from_transaction() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refresh_account_current_balance(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.trg_recalc_balance() FROM PUBLIC, anon, authenticated;

-- Reconciliation is the one intentional SECURITY DEFINER RPC. Its function
-- body verifies auth.uid() and ownership before writing to the account.
GRANT EXECUTE ON FUNCTION public.reconcile_account_balance(uuid, numeric, date, text) TO authenticated;

-- Remove mutable search_path warnings from the remaining public functions.
ALTER FUNCTION public.fn_after_loan_payment() SET search_path TO public;
ALTER FUNCTION public.fn_update_loan_updated_at() SET search_path TO public;
ALTER FUNCTION public.pay_invoice(uuid, uuid[], uuid, numeric, date, text, uuid) SET search_path TO public;
ALTER FUNCTION public.recalc_account_balance(uuid) SET search_path TO public;
ALTER FUNCTION public.set_notification_settings_updated_at() SET search_path TO public;
ALTER FUNCTION public.trg_recalc_balance() SET search_path TO public;
ALTER FUNCTION public.undo_invoice_payment(uuid, uuid[], text) SET search_path TO public;

-- Account reconciliation is an adjustment on top of the transaction ledger.
-- Keep it in the balance formula so later transactions do not erase it.
CREATE OR REPLACE FUNCTION public.enforce_account_current_balance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
BEGIN
  NEW.current_balance := COALESCE(NEW.initial_balance, 0);
  RETURN NEW;
END;
$function$;

-- Use one canonical balance trigger. The previous three trigger families
-- could overwrite one another with different formulas.
DROP TRIGGER IF EXISTS enforce_account_current_balance_before_save ON public.accounts;
CREATE TRIGGER enforce_account_current_balance_before_insert
BEFORE INSERT ON public.accounts
FOR EACH ROW
EXECUTE FUNCTION public.enforce_account_current_balance();

DROP TRIGGER IF EXISTS refresh_account_balance_after_transaction_change ON public.transactions;
DROP TRIGGER IF EXISTS trigger_recalc_balance ON public.transactions;
DROP TRIGGER IF EXISTS trg_update_balance_insert ON public.transactions;
DROP TRIGGER IF EXISTS trg_update_balance_update ON public.transactions;
DROP TRIGGER IF EXISTS trg_update_balance_delete ON public.transactions;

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
    IF OLD.type = 'transfer'
       AND OLD.transfer_account_id IS NOT NULL
       AND (
         NEW.type IS DISTINCT FROM 'transfer'
         OR OLD.transfer_account_id IS DISTINCT FROM NEW.transfer_account_id
       ) THEN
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

    -- A deleted account can be absent during an ON DELETE CASCADE.
    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    -- A transaction must never update another user's account balance.
    IF v_account_user_id IS DISTINCT FROM v_user_id THEN
      RAISE EXCEPTION 'Transaction account does not belong to its owner';
    END IF;

    IF v_account_type = 'credit' THEN
      UPDATE public.accounts a
         SET current_balance = -COALESCE((
           SELECT SUM(COALESCE(t.amount, 0))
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

CREATE TRIGGER refresh_account_balances_after_transaction_change
AFTER INSERT OR UPDATE OR DELETE ON public.transactions
FOR EACH ROW
EXECUTE FUNCTION public.fn_update_account_balance();

-- Keep the RPC inaccessible to public roles; it is only invoked by the trigger.
REVOKE EXECUTE ON FUNCTION public.fn_update_account_balance() FROM PUBLIC, anon, authenticated;

-- Persistent, service-role-only idempotency ledger for Telegram deliveries.
CREATE TABLE IF NOT EXISTS public.telegram_webhook_updates (
  update_id bigint PRIMARY KEY,
  status text NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'processed', 'failed')),
  received_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  error text
);

ALTER TABLE public.telegram_webhook_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.telegram_webhook_updates FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.telegram_webhook_updates TO service_role;

COMMENT ON TABLE public.telegram_webhook_updates IS
  'Telegram Bot API update_id deduplication ledger. Managed only by the server service role.';
