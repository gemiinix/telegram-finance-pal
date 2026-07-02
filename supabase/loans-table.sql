-- ============================================================
-- MIGRAÇÃO: Criar tabela de empréstimos separada (loans)
-- ============================================================

-- Drop se existir (cuidado em produção!)
DROP TABLE IF EXISTS public.loans CASCADE;

CREATE TABLE public.loans (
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
  installment_values numeric[] DEFAULT NULL, -- valores customizados por parcela
  current_balance numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- RLS
ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "loans_isolation" ON public.loans FOR ALL USING (user_id = auth.uid());

-- Índices
CREATE INDEX idx_loans_user_id ON public.loans(user_id);
CREATE INDEX idx_loans_user_created ON public.loans(user_id, created_at);

-- Trigger para atualizar updated_at
CREATE OR REPLACE FUNCTION fn_update_loan_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_loan_updated_at
  BEFORE UPDATE ON public.loans
  FOR EACH ROW EXECUTE FUNCTION fn_update_loan_updated_at();

-- ============================================================
-- MIGRAÇÃO: Criar tabela de pagamentos de parcelas (loan_payments)
-- ============================================================

DROP TABLE IF EXISTS public.loan_payments CASCADE;

CREATE TABLE public.loan_payments (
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
CREATE POLICY "loan_payments_isolation" ON public.loan_payments FOR ALL USING (user_id = auth.uid());

-- Índices
CREATE INDEX idx_loan_payments_loan ON public.loan_payments(loan_id);
CREATE INDEX idx_loan_payments_user ON public.loan_payments(user_id);
CREATE INDEX idx_loan_payments_date ON public.loan_payments(payment_date);

-- Trigger para atualizar saldo do empréstimo e parcelas pagas
CREATE OR REPLACE FUNCTION fn_after_loan_payment()
RETURNS TRIGGER AS $$
DECLARE
  v_loan record;
BEGIN
  -- Buscar o empréstimo
  SELECT * INTO v_loan FROM public.loans WHERE id = NEW.loan_id;
  
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  
  -- Atualizar parcelas pagas
  UPDATE public.loans
  SET paid_installments = (
    SELECT COUNT(DISTINCT installment_number) 
    FROM public.loan_payments 
    WHERE loan_id = NEW.loan_id
  ),
  current_balance = v_loan.total_amount - (
    SELECT COALESCE(SUM(paid_amount), 0) 
    FROM public.loan_payments 
    WHERE loan_id = NEW.loan_id
  )
  WHERE id = NEW.loan_id;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_after_loan_payment
  AFTER INSERT OR UPDATE OR DELETE ON public.loan_payments
  FOR EACH ROW EXECUTE FUNCTION fn_after_loan_payment();

-- ============================================================
-- MIGRAÇÃO: Criar view para dashboard/consolidação
-- ============================================================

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
-- ✅ PRONTO! Sistema de empréstimos com pagamentos separados.
-- ============================================================