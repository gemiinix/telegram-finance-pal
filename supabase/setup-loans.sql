-- ============================================================
-- MIGRAÇÃO: Criar tabelas de empréstimos separadas + migrar dados
-- ============================================================
-- EXECUTE TUDO DE UMA VEZ NO SUPABASE SQL EDITOR
-- ============================================================

-- 1. Criar tabela loans (se não existir)
CREATE TABLE IF NOT EXISTS public.loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  creditor text,
  total_amount numeric NOT NULL CHECK (total_amount >= 0),
  interest_rate numeric NOT NULL CHECK (interest_rate >= 0), -- taxa mensal em %
  installments integer NOT NULL CHECK (installments >= 1),
  paid_installments integer NOT NULL DEFAULT 0 CHECK (paid_installments >= 0),
  start_date date,
  end_date date,
  installment_values numeric[] DEFAULT NULL,
  current_balance numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- RLS
ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "loans_isolation" ON public.loans;
CREATE POLICY "loans_isolation" ON public.loans FOR ALL USING (user_id = auth.uid());

-- Índices
CREATE INDEX IF NOT EXISTS idx_loans_user_id ON public.loans(user_id);
CREATE INDEX IF NOT EXISTS idx_loans_user_created ON public.loans(user_id, created_at);

-- 2. Trigger para atualizar updated_at
CREATE OR REPLACE FUNCTION fn_update_loan_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_loan_updated_at ON public.loans;
CREATE TRIGGER trg_loan_updated_at
  BEFORE UPDATE ON public.loans
  FOR EACH ROW EXECUTE FUNCTION fn_update_loan_updated_at();

-- 3. Criar tabela loan_payments (se não existir)
CREATE TABLE IF NOT EXISTS public.loan_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  loan_id uuid NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  installment_number integer NOT NULL CHECK (installment_number >= 1),
  nominal_amount numeric NOT NULL CHECK (nominal_amount >= 0), -- valor original da parcela
  paid_amount numeric NOT NULL CHECK (paid_amount >= 0), -- valor real pago (com desconto)
  discount numeric NOT NULL DEFAULT 0 CHECK (discount >= 0), -- desconto obtido
  payment_date date NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- RLS
ALTER TABLE public.loan_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "loan_payments_isolation" ON public.loan_payments;
CREATE POLICY "loan_payments_isolation" ON public.loan_payments FOR ALL USING (user_id = auth.uid());

-- Índices
CREATE INDEX IF NOT EXISTS idx_loan_payments_loan ON public.loan_payments(loan_id);
CREATE INDEX IF NOT EXISTS idx_loan_payments_user ON public.loan_payments(user_id);
CREATE INDEX IF NOT EXISTS idx_loan_payments_date ON public.loan_payments(payment_date);

-- 4. Trigger para atualizar saldo do empréstimo e parcelas pagas
CREATE OR REPLACE FUNCTION fn_after_loan_payment()
RETURNS TRIGGER AS $$
DECLARE
  v_loan record;
  v_loan_id uuid;
BEGIN
  -- Determinar qual loan_id usar
  IF TG_OP = 'DELETE' THEN
    v_loan_id = OLD.loan_id;
  ELSE
    v_loan_id = NEW.loan_id;
  END IF;
  
  -- Buscar o empréstimo
  SELECT * INTO v_loan FROM public.loans WHERE id = v_loan_id;
  
  IF NOT FOUND THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;
  
  -- Atualizar parcelas pagas e saldo (sempre baseado no valor PAGO, não nominal)
  UPDATE public.loans
  SET paid_installments = (
    SELECT COUNT(DISTINCT installment_number) 
    FROM public.loan_payments 
    WHERE loan_id = v_loan_id
  ),
  current_balance = GREATEST(0, v_loan.total_amount - (
    SELECT COALESCE(SUM(paid_amount), 0) 
    FROM public.loan_payments 
    WHERE loan_id = v_loan_id
  ))
  WHERE id = v_loan_id;
  
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_after_loan_payment ON public.loan_payments;
CREATE TRIGGER trg_after_loan_payment
  AFTER INSERT OR UPDATE OR DELETE ON public.loan_payments
  FOR EACH ROW EXECUTE FUNCTION fn_after_loan_payment();

-- 5. Migrar dados de accounts (type='loan') para loans
-- ATENÇÃO: Só migra se ainda não tiver sido migrado
INSERT INTO public.loans (
  user_id, name, creditor, total_amount, interest_rate, 
  installments, paid_installments, start_date, end_date, 
  installment_values, current_balance, created_at, updated_at
)
SELECT 
  user_id,
  name,
  NULL as creditor,
  COALESCE(loan_total_amount, initial_balance) as total_amount,
  COALESCE(loan_interest_rate, 0) as interest_rate,
  COALESCE(loan_installments, 1) as installments,
  COALESCE(loan_paid_installments, 0) as paid_installments,
  loan_start_date,
  loan_end_date,
  loan_installment_values,
  current_balance,
  created_at,
  updated_at
FROM public.accounts
WHERE type = 'loan'
  AND NOT EXISTS (
    SELECT 1 FROM public.loans l 
    WHERE l.user_id = accounts.user_id 
    AND l.name = accounts.name
    AND l.created_at = accounts.created_at
  );

-- 6. Migrar transações de pagamento de empréstimos para loan_payments
-- Primeiro, precisamos mapear loan_id para cada account_id
INSERT INTO public.loan_payments (
  user_id, loan_id, installment_number, nominal_amount, 
  paid_amount, discount, payment_date, description
)
SELECT 
  t.user_id,
  l.id as loan_id,
  ROW_NUMBER() OVER (
    PARTITION BY a.id 
    ORDER BY t.transaction_date, t.created_at
  ) as installment_number,
  COALESCE(
    -- Tentar usar o valor original da parcela (do installment_values)
    (SELECT (a.loan_installment_values)[
      ROW_NUMBER() OVER (
        PARTITION BY a.id 
        ORDER BY t.transaction_date, t.created_at
      )::int
    ] 
    WHERE a.loan_installment_values IS NOT NULL 
    AND array_length(a.loan_installment_values, 1) >= 
      ROW_NUMBER() OVER (PARTITION BY a.id ORDER BY t.transaction_date, t.created_at)
    ),
    -- Fallback: valor da transação (assumimos que foi pago sem desconto)
    t.amount
  ) as nominal_amount,
  t.amount as paid_amount,
  0 as discount, -- Não sabemos o desconto histórico, mas futuro será calculado
  t.transaction_date as payment_date,
  t.description
FROM public.transactions t
JOIN public.accounts a ON a.id = t.account_id
JOIN public.loans l ON l.user_id = a.user_id AND l.name = a.name AND l.created_at = a.created_at
WHERE a.type = 'loan'
  AND t.type = 'expense'
  AND t.paid = true
  AND NOT EXISTS (
    SELECT 1 FROM public.loan_payments lp 
    WHERE lp.loan_id = l.id 
    AND lp.payment_date = t.transaction_date
    AND lp.paid_amount = t.amount
  );

-- 7. Recalcular saldos e parcelas pagas de todos os empréstimos
UPDATE public.loans l
SET 
  paid_installments = COALESCE(
    (SELECT COUNT(DISTINCT installment_number) 
     FROM public.loan_payments 
     WHERE loan_id = l.id),
    0
  ),
  current_balance = GREATEST(0, l.total_amount - COALESCE(
    (SELECT SUM(paid_amount) 
     FROM public.loan_payments 
     WHERE loan_id = l.id),
    0
  ));

-- 8. Criar view para dashboard/consolidação
CREATE OR REPLACE VIEW public.v_loan_summary AS
SELECT 
  l.id,
  l.user_id,
  l.name,
  l.creditor,
  l.total_amount,
  l.interest_rate,
  l.installments,
  l.paid_installments,
  l.current_balance,
  l.start_date,
  l.end_date,
  l.installment_values,
  l.created_at,
  l.updated_at,
  COALESCE(
    (SELECT SUM(discount) FROM public.loan_payments WHERE loan_id = l.id),
    0
  ) as total_discount,
  COALESCE(
    (SELECT SUM(paid_amount) FROM public.loan_payments WHERE loan_id = l.id),
    0
  ) as total_paid,
  CASE 
    WHEN l.paid_installments >= l.installments THEN 'paid'
    WHEN l.paid_installments > 0 THEN 'partial'
    ELSE 'pending'
  END as status
FROM public.loans l;

-- ============================================================
-- ✅ MIGRAÇÃO CONCLUÍDA! 
-- Empréstimos agora estão em tabelas separadas com:
-- - Saldo debitado pelo valor PAGO (com desconto)
-- - Descontos rastreados separadamente
-- - Parcelas pagas contadas corretamente
-- ============================================================