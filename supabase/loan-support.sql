-- ============================================================
-- EMPRÉSTIMOS: Suporte a contas do tipo 'loan' no Finzap
-- ============================================================
-- Adiciona campos específicos para empréstimos na tabela accounts
-- e atualiza o trigger de saldo para tratá-los como dívida.
--
-- COMO USAR: Cole no Supabase SQL Editor e execute uma vez.
-- ============================================================

-- ╔═══════════════════════════════════════════════════════════════════════════╗
-- ║  PARTE 1: NOVOS CAMPOS PARA EMPRÉSTIMOS                                  ║
-- ╚═══════════════════════════════════════════════════════════════════════════╝

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS loan_total_amount numeric DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS loan_interest_rate numeric DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS loan_installments integer DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS loan_start_date date DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS loan_end_date date DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS loan_paid_installments integer DEFAULT 0;

-- Constraints para valores válidos
ALTER TABLE public.accounts
  DROP CONSTRAINT IF EXISTS accounts_loan_total_amount_check,
  DROP CONSTRAINT IF EXISTS accounts_loan_interest_rate_check,
  DROP CONSTRAINT IF EXISTS accounts_loan_installments_check,
  DROP CONSTRAINT IF EXISTS accounts_loan_paid_installments_check;

ALTER TABLE public.accounts
  ADD CONSTRAINT accounts_loan_total_amount_check
    CHECK (loan_total_amount IS NULL OR loan_total_amount >= 0) NOT VALID,
  ADD CONSTRAINT accounts_loan_interest_rate_check
    CHECK (loan_interest_rate IS NULL OR loan_interest_rate >= 0) NOT VALID,
  ADD CONSTRAINT accounts_loan_installments_check
    CHECK (loan_installments IS NULL OR loan_installments >= 1) NOT VALID,
  ADD CONSTRAINT accounts_loan_paid_installments_check
    CHECK (loan_paid_installments IS NULL OR loan_paid_installments >= 0) NOT VALID;

-- Índice para performance em consultas de empréstimos
CREATE INDEX IF NOT EXISTS idx_accounts_loan_type ON public.accounts(type) WHERE type = 'loan';

-- ╔═══════════════════════════════════════════════════════════════════════════╗
-- ║  PARTE 2: ATUALIZAR TRIGGER DE SALDO PARA EMPRÉSTIMOS                     ║
-- ╚═══════════════════════════════════════════════════════════════════════════╝

-- Empréstimos são dívidas: o saldo reflete o quanto ainda se deve.
-- Transações de 'expense' na conta de empréstimo = pagamento de parcela (diminui dívida)
-- Transações de 'income' na conta de empréstimo = aumento da dívida (novo saque/adiantamento)
-- O saldo é calculado como: initial_balance (dívida inicial) + income - expense
-- Ou seja: saldo positivo = quanto você ainda deve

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
    -- Cartões de crédito: saldo = -1 * soma de despesas não pagas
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

    -- Empréstimos: saldo = initial_balance + income - expense (tudo pago)
    -- Representa quanto ainda se deve. Saldo positivo = dívida ativa.
    ELSIF EXISTS (SELECT 1 FROM accounts WHERE id = v_account_id AND type = 'loan') THEN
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

    -- Contas normais: saldo = initial_balance + income - expense - transfer_out + transfer_in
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

-- Recriar triggers (já existentes, mas garantir que apontam para função atualizada)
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

-- ╔═══════════════════════════════════════════════════════════════════════════╗
-- ║  PARTE 3: RECALCULAR SALDOS DE EMPRÉSTIMOS EXISTENTES                     ║
-- ╚═══════════════════════════════════════════════════════════════════════════╝

UPDATE accounts a
SET current_balance =
  COALESCE(a.initial_balance, 0)
  + COALESCE((SELECT SUM(COALESCE(t.amount, 0)) FROM transactions t WHERE t.account_id = a.id AND t.type = 'income' AND t.paid = true), 0)
  - COALESCE((SELECT SUM(COALESCE(t.amount, 0)) FROM transactions t WHERE t.account_id = a.id AND t.type = 'expense' AND t.paid = true), 0)
  - COALESCE((SELECT SUM(COALESCE(t.amount, 0)) FROM transactions t WHERE t.account_id = a.id AND t.type = 'transfer' AND t.paid = true), 0)
  + COALESCE((SELECT SUM(COALESCE(t.amount, 0)) FROM transactions t WHERE t.transfer_account_id = a.id AND t.type = 'transfer' AND t.paid = true), 0)
WHERE a.type = 'loan';

-- ============================================================
-- ✅ PRONTO! Empréstimos habilitados no Finzap.
-- ============================================================
