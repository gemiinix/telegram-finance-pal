-- ============================================================
-- ⚠️  LIMPEZA TOTAL — IRREVERSÍVEL
-- ============================================================
-- Este script apaga TODOS os dados do sistema mantendo apenas a
-- estrutura das tabelas e o usuário de autenticação (auth.users).
--
-- INSTRUÇÕES:
-- 1. Abra o Supabase SQL Editor (https://supabase.com/dashboard)
-- 2. Cole este script inteiro
-- 3. Clique em "Run"
-- 4. Não há desfazer. Se quiser backup, exporte antes.
-- ============================================================

BEGIN;

-- Filhos primeiro (tabelas com FKs para outras), depois pais
TRUNCATE TABLE transactions          RESTART IDENTITY CASCADE;
TRUNCATE TABLE audit_log             RESTART IDENTITY CASCADE;
TRUNCATE TABLE import_history        RESTART IDENTITY CASCADE;
TRUNCATE TABLE saved_views           RESTART IDENTITY CASCADE;
TRUNCATE TABLE recurring_transactions RESTART IDENTITY CASCADE;
TRUNCATE TABLE automation_rules      RESTART IDENTITY CASCADE;
TRUNCATE TABLE telegram_conversation_states RESTART IDENTITY CASCADE;
TRUNCATE TABLE telegram_integrations RESTART IDENTITY CASCADE;
TRUNCATE TABLE telegram_links        RESTART IDENTITY CASCADE;
TRUNCATE TABLE notification_settings  RESTART IDENTITY CASCADE;

-- Pais / independentes
TRUNCATE TABLE categories            RESTART IDENTITY CASCADE;
TRUNCATE TABLE accounts              RESTART IDENTITY CASCADE;
TRUNCATE TABLE profiles              RESTART IDENTITY CASCADE;

COMMIT;

-- ============================================================
-- ✅ Limpo. O sistema está virgem. Faça login novamente para
--    recriar seu profile automaticamente.
-- ============================================================
