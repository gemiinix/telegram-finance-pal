-- ============================================================
-- MIGRAÇÃO: Adicionar valores individuais de parcelas (loan_installment_values)
-- ============================================================

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS loan_installment_values numeric[] DEFAULT NULL;

-- ============================================================
-- ✅ PRONTO! Suporte a valores customizados por parcela.
-- ============================================================
