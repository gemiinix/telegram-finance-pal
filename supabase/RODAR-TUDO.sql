-- =============================================================================
-- 🔧 FINZAP — SQL CONSOLIDADO (rodar uma vez no Supabase SQL Editor)
-- =============================================================================
-- Contém TODAS as migrações pendentes em ordem:
--   1. Trigger de atualização automática de saldos (auto-balance-update)
--   2. RPCs atômicas de pagamento de fatura (invoice-payment-rpc)
--
-- Seguro para rodar múltiplas vezes (idempotente).
-- =============================================================================


-- ╔═══════════════════════════════════════════════════════════════════════════╗
-- ║  PARTE 1: TRIGGER DE SALDO AUTOMÁTICO                                   ║
-- ╚═══════════════════════════════════════════════════════════════════════════╝

-- Garantir que a coluna transfer_account_id existe
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS transfer_account_id uuid REFERENCES public.accounts(id) ON DELETE SET NULL;

-- Função principal do trigger
CREATE OR REPLACE FUNCTION public.fn_update_account_balance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account_id uuid;
  v_account_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.account_id IS NOT NULL THEN
      v_account_ids := v_account_ids || NEW.account_id;
    END IF;
    IF NEW.type = 'transfer' AND NEW.transfer_account_id IS NOT NULL THEN
      v_account_ids := v_account_ids || NEW.transfer_account_id;
    END IF;

  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.account_id IS NOT NULL THEN
      v_account_ids := v_account_ids || OLD.account_id;
    END IF;
    IF OLD.type = 'transfer' AND OLD.transfer_account_id IS NOT NULL THEN
      v_account_ids := v_account_ids || OLD.transfer_account_id;
    END IF;

  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.account_id IS NOT NULL THEN
      v_account_ids := v_account_ids || NEW.account_id;
    END IF;
    IF OLD.account_id IS NOT NULL AND OLD.account_id IS DISTINCT FROM NEW.account_id THEN
      v_account_ids := v_account_ids || OLD.account_id;
    END IF;
    IF NEW.type = 'transfer' AND NEW.transfer_account_id IS NOT NULL THEN
      v_account_ids := v_account_ids || NEW.transfer_account_id;
    END IF;
    IF OLD.type = 'transfer' AND OLD.transfer_account_id IS NOT NULL
       AND OLD.transfer_account_id IS DISTINCT FROM NEW.transfer_account_id THEN
      v_account_ids := v_account_ids || OLD.transfer_account_id;
    END IF;
  END IF;

  IF array_length(v_account_ids, 1) IS NULL OR array_length(v_account_ids, 1) = 0 THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;

  FOREACH v_account_id IN ARRAY (
    SELECT array_agg(DISTINCT x) FROM unnest(v_account_ids) AS x WHERE x IS NOT NULL
  )
  LOOP
    IF EXISTS (SELECT 1 FROM accounts WHERE id = v_account_id AND type = 'credit') THEN
      UPDATE accounts
      SET current_balance = -1 * COALESCE(
        (SELECT SUM(COALESCE(t.amount, 0))
         FROM transactions t
         WHERE t.account_id = v_account_id
           AND t.type = 'expense'
           AND t.paid = false
        ), 0)
      WHERE id = v_account_id;
    ELSE
      UPDATE accounts
      SET current_balance =
        COALESCE(initial_balance, 0)
        + COALESCE((
            SELECT SUM(COALESCE(t.amount, 0))
            FROM transactions t
            WHERE t.account_id = v_account_id AND t.type = 'income' AND t.paid = true
          ), 0)
        - COALESCE((
            SELECT SUM(COALESCE(t.amount, 0))
            FROM transactions t
            WHERE t.account_id = v_account_id AND t.type = 'expense' AND t.paid = true
          ), 0)
        - COALESCE((
            SELECT SUM(COALESCE(t.amount, 0))
            FROM transactions t
            WHERE t.account_id = v_account_id AND t.type = 'transfer' AND t.paid = true
          ), 0)
        + COALESCE((
            SELECT SUM(COALESCE(t.amount, 0))
            FROM transactions t
            WHERE t.transfer_account_id = v_account_id AND t.type = 'transfer' AND t.paid = true
          ), 0)
      WHERE id = v_account_id;
    END IF;
  END LOOP;

  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;

-- Triggers (idempotente)
DROP TRIGGER IF EXISTS trg_update_balance_insert ON public.transactions;
DROP TRIGGER IF EXISTS trg_update_balance_update ON public.transactions;
DROP TRIGGER IF EXISTS trg_update_balance_delete ON public.transactions;

CREATE TRIGGER trg_update_balance_insert
  AFTER INSERT ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.fn_update_account_balance();

CREATE TRIGGER trg_update_balance_update
  AFTER UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.fn_update_account_balance();

CREATE TRIGGER trg_update_balance_delete
  AFTER DELETE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.fn_update_account_balance();

-- Índices para performance
CREATE INDEX IF NOT EXISTS idx_transactions_account_paid_type
  ON public.transactions (account_id, paid, type);

CREATE INDEX IF NOT EXISTS idx_transactions_transfer_account_id
  ON public.transactions (transfer_account_id)
  WHERE transfer_account_id IS NOT NULL;

-- Recálculo inicial de todos os saldos
UPDATE accounts a
SET current_balance =
  COALESCE(a.initial_balance, 0)
  + COALESCE((SELECT SUM(COALESCE(t.amount, 0)) FROM transactions t WHERE t.account_id = a.id AND t.type = 'income' AND t.paid = true), 0)
  - COALESCE((SELECT SUM(COALESCE(t.amount, 0)) FROM transactions t WHERE t.account_id = a.id AND t.type = 'expense' AND t.paid = true), 0)
  - COALESCE((SELECT SUM(COALESCE(t.amount, 0)) FROM transactions t WHERE t.account_id = a.id AND t.type = 'transfer' AND t.paid = true), 0)
  + COALESCE((SELECT SUM(COALESCE(t.amount, 0)) FROM transactions t WHERE t.transfer_account_id = a.id AND t.type = 'transfer' AND t.paid = true), 0)
WHERE a.type != 'credit' OR a.type IS NULL;

UPDATE accounts a
SET current_balance = -1 * COALESCE(
  (SELECT SUM(COALESCE(t.amount, 0)) FROM transactions t WHERE t.account_id = a.id AND t.type = 'expense' AND t.paid = false), 0)
WHERE a.type = 'credit';


-- ╔═══════════════════════════════════════════════════════════════════════════╗
-- ║  PARTE 2: RPCs ATÔMICAS DE PAGAMENTO DE FATURA                          ║
-- ╚═══════════════════════════════════════════════════════════════════════════╝

-- Pagar fatura (atômico: marca pago + cria transação de pagamento)
CREATE OR REPLACE FUNCTION pay_invoice(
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
AS $$
DECLARE
  v_payment_id UUID;
BEGIN
  UPDATE transactions
  SET paid = true, paid_at = NOW()
  WHERE id = ANY(p_transaction_ids)
    AND user_id = p_user_id;

  INSERT INTO transactions (user_id, type, amount, description, transaction_date, paid, paid_at, source, account_id, category_id)
  VALUES (p_user_id, 'expense', p_amount, p_description, p_payment_date, true, NOW(), 'manual', p_payment_account_id, p_category_id)
  RETURNING id INTO v_payment_id;

  RETURN v_payment_id;
END;
$$;

-- Desfazer pagamento de fatura (atômico: desmarca pago + deleta transação)
CREATE OR REPLACE FUNCTION undo_invoice_payment(
  p_user_id UUID,
  p_transaction_ids UUID[],
  p_payment_description_prefix TEXT
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE transactions
  SET paid = false, paid_at = NULL
  WHERE id = ANY(p_transaction_ids)
    AND user_id = p_user_id;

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
END;
$$;


-- =============================================================================
-- ✅ PRONTO! Todas as migrações aplicadas.
-- =============================================================================
