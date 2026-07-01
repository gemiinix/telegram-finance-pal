-- =============================================================================
-- Trigger de atualização automática do current_balance nas contas
-- =============================================================================
-- Este script cria uma função de trigger e triggers que recalculam
-- automaticamente o campo accounts.current_balance sempre que uma transação
-- é inserida, atualizada ou excluída na tabela transactions.
--
-- Lógica:
--   - Contas NÃO-crédito (type != 'credit'):
--       current_balance = initial_balance
--         + SUM(amount) de receitas pagas (type='income' AND paid=true)
--         - SUM(amount) de despesas pagas (type='expense' AND paid=true)
--
--   - Contas de crédito (type = 'credit'):
--       current_balance = -1 * SUM(amount) de despesas NÃO pagas
--         (type='expense' AND paid=false)
--
-- Idempotente: usa CREATE OR REPLACE e DROP TRIGGER IF EXISTS.
-- =============================================================================

-- 0. Garantir que a coluna transfer_account_id existe (pode não ter sido criada)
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
  -- Coleta os account_ids afetados pela operação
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

  -- Sem contas afetadas → sai sem fazer nada
  IF array_length(v_account_ids, 1) IS NULL OR array_length(v_account_ids, 1) = 0 THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;

  -- Recalcula o saldo de cada conta afetada
  FOREACH v_account_id IN ARRAY (
    SELECT array_agg(DISTINCT x) FROM unnest(v_account_ids) AS x WHERE x IS NOT NULL
  )
  LOOP
    IF EXISTS (SELECT 1 FROM accounts WHERE id = v_account_id AND type = 'credit') THEN
      -- ═══ CARTÃO DE CRÉDITO ═══
      -- Saldo = valor negativo das despesas ainda não pagas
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
      -- ═══ CONTA NORMAL (banco, carteira, pix, etc.) ═══
      -- Saldo = inicial + receitas pagas - despesas pagas - transferências saída + transferências entrada
      UPDATE accounts
      SET current_balance =
        COALESCE(initial_balance, 0)
        -- receitas pagas
        + COALESCE((
            SELECT SUM(COALESCE(t.amount, 0))
            FROM transactions t
            WHERE t.account_id = v_account_id AND t.type = 'income' AND t.paid = true
          ), 0)
        -- despesas pagas
        - COALESCE((
            SELECT SUM(COALESCE(t.amount, 0))
            FROM transactions t
            WHERE t.account_id = v_account_id AND t.type = 'expense' AND t.paid = true
          ), 0)
        -- transferências de saída pagas
        - COALESCE((
            SELECT SUM(COALESCE(t.amount, 0))
            FROM transactions t
            WHERE t.account_id = v_account_id AND t.type = 'transfer' AND t.paid = true
          ), 0)
        -- transferências de entrada pagas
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

-- =============================================================================
-- Triggers (idempotente — remove e recria)
-- =============================================================================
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

-- =============================================================================
-- Índices para performance
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_transactions_account_paid_type
  ON public.transactions (account_id, paid, type);

CREATE INDEX IF NOT EXISTS idx_transactions_transfer_account_id
  ON public.transactions (transfer_account_id)
  WHERE transfer_account_id IS NOT NULL;

-- =============================================================================
-- Recálculo inicial de TODOS os saldos existentes
-- =============================================================================

-- Contas normais (não-crédito)
UPDATE accounts a
SET current_balance =
  COALESCE(a.initial_balance, 0)
  + COALESCE((
      SELECT SUM(COALESCE(t.amount, 0))
      FROM transactions t
      WHERE t.account_id = a.id AND t.type = 'income' AND t.paid = true
    ), 0)
  - COALESCE((
      SELECT SUM(COALESCE(t.amount, 0))
      FROM transactions t
      WHERE t.account_id = a.id AND t.type = 'expense' AND t.paid = true
    ), 0)
  - COALESCE((
      SELECT SUM(COALESCE(t.amount, 0))
      FROM transactions t
      WHERE t.account_id = a.id AND t.type = 'transfer' AND t.paid = true
    ), 0)
  + COALESCE((
      SELECT SUM(COALESCE(t.amount, 0))
      FROM transactions t
      WHERE t.transfer_account_id = a.id AND t.type = 'transfer' AND t.paid = true
    ), 0)
WHERE a.type != 'credit' OR a.type IS NULL;

-- Contas de crédito
UPDATE accounts a
SET current_balance = -1 * COALESCE(
  (SELECT SUM(COALESCE(t.amount, 0))
   FROM transactions t
   WHERE t.account_id = a.id AND t.type = 'expense' AND t.paid = false
  ), 0)
WHERE a.type = 'credit';
