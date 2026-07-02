-- ============================================================
-- MIGRAÇÃO: Migrar dados de empréstimos existentes para nova tabela
-- ============================================================

-- 1. Criar a tabela loans se ainda não existir
CREATE TABLE IF NOT EXISTS public.loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  creditor text,
  total_amount numeric NOT NULL CHECK (total_amount >= 0),
  interest_rate numeric NOT NULL CHECK (interest_rate >= 0),
  installments integer NOT NULL CHECK (installments >= 1),
  paid_installments integer NOT NULL DEFAULT 0 CHECK (paid_installments >= 0),
  start_date date,
  end_date date,
  installment_values numeric[] DEFAULT NULL,
  current_balance numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Criar a tabela loan_payments se ainda não existir
CREATE TABLE IF NOT EXISTS public.loan_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  loan_id uuid NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  installment_number integer NOT NULL CHECK (installment_number >= 1),
  nominal_amount numeric NOT NULL CHECK (nominal_amount >= 0),
  paid_amount numeric NOT NULL CHECK (paid_amount >= 0),
  discount numeric NOT NULL DEFAULT 0 CHECK (discount >= 0),
  payment_date date NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Migrar dados de accounts (loan) para loans
INSERT INTO public.loans (
  id, user_id, name, creditor, total_amount, interest_rate, 
  installments, paid_installments, start_date, end_date, 
  installment_values, current_balance, created_at, updated_at
)
SELECT 
  id, -- reutilizar o mesmo ID para facilitar referências
  user_id,
  name,
  NULL as creditor, -- ajustar se tiver campo no futuro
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
ON CONFLICT (id) DO NOTHING; -- evita duplicar se já tiver sido migrado

-- 4. Migrar transações de pagamento de empréstimos para loan_payments
INSERT INTO public.loan_payments (
  user_id, loan_id, installment_number, nominal_amount, 
  paid_amount, discount, payment_date, description
)
SELECT 
  t.user_id,
  a.id as loan_id,
  ROW_NUMBER() OVER (PARTITION BY a.id ORDER BY t.transaction_date) as installment_number,
  t.amount as nominal_amount, -- ajustar se tiver valor original diferente
  t.amount as paid_amount,
  0 as discount, -- calcular se necessário
  t.transaction_date as payment_date,
  t.description
FROM public.transactions t
JOIN public.accounts a ON a.id = t.account_id
WHERE a.type = 'loan'
  AND t.type = 'expense'
  AND t.paid = true
ON CONFLICT DO NOTHING;

-- 5. Recalcular saldos dos empréstimos migrados
UPDATE public.loans l
SET current_balance = l.total_amount - COALESCE(
  (SELECT SUM(paid_amount) FROM public.loan_payments WHERE loan_id = l.id),
  0
),
paid_installments = COALESCE(
  (SELECT COUNT(DISTINCT installment_number) FROM public.loan_payments WHERE loan_id = l.id),
  0
);

-- 6. Limpar: remover empréstimos antigos da tabela accounts (opcional - descomente se quiser)
-- DELETE FROM public.accounts WHERE type = 'loan';

-- 7. Limpar: remover transações antigas de empréstimos (opcional - descomente se quiser)
-- DELETE FROM public.transactions t WHERE t.account_id IN (
--   SELECT id FROM public.accounts WHERE type = 'loan'
-- );

-- ============================================================
-- ✅ MIGRAÇÃO CONCLUÍDA! Empréstimos agora na tabela separada.
-- ============================================================