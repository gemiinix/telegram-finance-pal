-- ============================================================
-- SEED: Regras de Automação pré-prontas para o Finzap
-- ============================================================
-- Este script cria categorias (se não existirem) e regras de
-- automação para categorização automática de transações.
--
-- COMO USAR:
--   1. Copie e cole no Supabase SQL Editor
--   2. Execute uma vez
--   3. As regras aparecerão em Regras de Automação
--
-- SEGURO para rodar múltiplas vezes (não duplica regras).
-- ============================================================

DO $$
DECLARE
  v_user_id uuid;
  v_cat_id uuid;
BEGIN
  -- Pega o primeiro usuário (ajuste se tiver múltiplos)
  SELECT id INTO v_user_id FROM auth.users LIMIT 1;
  
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Nenhum usuário encontrado. Faça login primeiro.';
  END IF;

  -- ════════════════════════════════════════════════════════════
  -- HELPER: Garantir categoria existe e pegar o ID
  -- ════════════════════════════════════════════════════════════
  
  -- Função auxiliar inline: cria categoria se não existir, retorna ID
  -- (Usaremos blocos aninhados para cada grupo)

  -- ============================================================
  -- 1. CONTAS FIXAS - Energia
  -- ============================================================
  SELECT id INTO v_cat_id FROM categories 
    WHERE user_id = v_user_id AND LOWER(name) = 'contas fixas' LIMIT 1;
  IF v_cat_id IS NULL THEN
    INSERT INTO categories (user_id, name, type, color, icon)
    VALUES (v_user_id, 'Contas Fixas', 'expense', '#6366F1', '🏠')
    RETURNING id INTO v_cat_id;
  END IF;

  -- Energia
  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Energia → Contas Fixas', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Enel', 'CPFL', 'Energisa', 'Light', 'Equatorial', 'Celesc', 
    'Cemig', 'Coelba', 'Elektro', 'Neoenergia', 'Copel', 
    'energia elétrica', 'conta de luz'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- Água
  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Água → Contas Fixas', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Sabesp', 'Sanepar', 'Corsan', 'Caesb', 'Copasa', 
    'Águas do Brasil', 'Iguá', 'BRK Ambiental', 'conta de água'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- Gás
  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Gás → Contas Fixas', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Comgás', 'Naturgy', 'Ultragaz', 'Supergasbras', 'Liquigás', 'Nacional Gás'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- Internet
  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Internet → Contas Fixas', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'SmartVelox', 'Vivo Fibra', 'Claro Internet', 'Tim Live', 'Oi Fibra', 'NET', 'internet'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- Telefonia
  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Telefonia → Contas Fixas', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Vivo', 'Claro', 'Tim', 'Oi', 'telefone', 'celular'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- TV / Streaming de TV
  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'TV → Contas Fixas', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'CorePlay', 'SKY', 'Claro TV', 'Oi TV', 'TV por assinatura'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- ============================================================
  -- 2. TRANSPORTE
  -- ============================================================
  SELECT id INTO v_cat_id FROM categories 
    WHERE user_id = v_user_id AND LOWER(name) = 'transporte' LIMIT 1;
  IF v_cat_id IS NULL THEN
    INSERT INTO categories (user_id, name, type, color, icon)
    VALUES (v_user_id, 'Transporte', 'expense', '#0EA5E9', '🚗')
    RETURNING id INTO v_cat_id;
  END IF;

  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Transporte → Transporte', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Uber', '99', 'inDrive', '99Pop', '99Taxi', 'Cabify', 'estacionamento', 'pedágio'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- ============================================================
  -- 3. COMBUSTÍVEL
  -- ============================================================
  SELECT id INTO v_cat_id FROM categories 
    WHERE user_id = v_user_id AND LOWER(name) = 'combustível' LIMIT 1;
  IF v_cat_id IS NULL THEN
    INSERT INTO categories (user_id, name, type, color, icon)
    VALUES (v_user_id, 'Combustível', 'expense', '#F97316', '⛽')
    RETURNING id INTO v_cat_id;
  END IF;

  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Combustível → Combustível', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Shell', 'Shell Box', 'Ipiranga', 'Abastece Aí', 'Petrobras', 
    'BR Mania', 'ALE', 'Raízen', 'Posto', 'Auto Posto', 
    'gasolina', 'etanol', 'diesel', 'combustível', 'abastecimento'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- ============================================================
  -- 4. ALIMENTAÇÃO (Mercado, Delivery, Restaurantes)
  -- ============================================================
  SELECT id INTO v_cat_id FROM categories 
    WHERE user_id = v_user_id AND LOWER(name) = 'alimentação' LIMIT 1;
  IF v_cat_id IS NULL THEN
    INSERT INTO categories (user_id, name, type, color, icon)
    VALUES (v_user_id, 'Alimentação', 'expense', '#22C55E', '🍽️')
    RETURNING id INTO v_cat_id;
  END IF;

  -- Mercado
  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Mercado → Alimentação', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Carrefour', 'Extra', 'Pão de Açúcar', 'Assaí', 'Atacadão', 
    'Dia', 'Oba Hortifruti', 'Muffato', 'Savegnago', 'Guanabara', 
    'Hirota', 'Big', 'Sam''s Club', 'supermercado', 'mercado', 
    'hortifruti', 'açougue', 'padaria', 'feira'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- Delivery
  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Delivery → Alimentação', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'iFood', 'Keeta', 'Rappi', 'delivery', 'entrega comida'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- Restaurantes
  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Restaurante → Alimentação', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'McDonald''s', 'Burger King', 'Subway', 'Outback', 'Coco Bambu', 
    'Habib''s', 'Ragazzo', 'Giraffas', 'China in Box', 'Madero',
    'restaurante', 'lanchonete', 'pizzaria', 'churrascaria'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- ============================================================
  -- 5. SAÚDE (Farmácia, Plano, Academia)
  -- ============================================================
  SELECT id INTO v_cat_id FROM categories 
    WHERE user_id = v_user_id AND LOWER(name) = 'saúde' LIMIT 1;
  IF v_cat_id IS NULL THEN
    INSERT INTO categories (user_id, name, type, color, icon)
    VALUES (v_user_id, 'Saúde', 'expense', '#EC4899', '💊')
    RETURNING id INTO v_cat_id;
  END IF;

  -- Farmácia
  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Farmácia → Saúde', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Drogasil', 'Droga Raia', 'Pague Menos', 'São João', 
    'Drogaria SP', 'Panvel', 'Ultrafarma', 'farmácia', 'drogaria'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- Plano de Saúde
  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Plano de Saúde → Saúde', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Unimed', 'Bradesco Saúde', 'SulAmérica', 'Amil', 'Hapvida', 'NotreDame'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- Academia
  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Academia → Saúde', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Smart Fit', 'Bluefit', 'Panobianco', 'Selfit', 'academia', 'gym'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- ============================================================
  -- 6. ASSINATURAS (Streaming)
  -- ============================================================
  SELECT id INTO v_cat_id FROM categories 
    WHERE user_id = v_user_id AND LOWER(name) = 'assinaturas' LIMIT 1;
  IF v_cat_id IS NULL THEN
    INSERT INTO categories (user_id, name, type, color, icon)
    VALUES (v_user_id, 'Assinaturas', 'expense', '#8B5CF6', '📺')
    RETURNING id INTO v_cat_id;
  END IF;

  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Streaming → Assinaturas', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Netflix', 'Spotify', 'Disney+', 'Max', 'Prime Video', 'Deezer', 
    'Apple TV+', 'YouTube Premium', 'Globoplay', 'Paramount+', 'Crunchyroll',
    'Apple Music', 'Amazon Prime', 'HBO'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- ============================================================
  -- 7. LAZER (Jogos)
  -- ============================================================
  SELECT id INTO v_cat_id FROM categories 
    WHERE user_id = v_user_id AND LOWER(name) = 'lazer' LIMIT 1;
  IF v_cat_id IS NULL THEN
    INSERT INTO categories (user_id, name, type, color, icon)
    VALUES (v_user_id, 'Lazer', 'expense', '#A855F7', '🎮')
    RETURNING id INTO v_cat_id;
  END IF;

  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Jogos → Lazer', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Steam', 'Epic Games', 'PlayStation', 'Xbox', 'Nintendo', 
    'Riot Games', 'Blizzard', 'Battle.net', 'PSN', 'Game Pass'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- ============================================================
  -- 8. COMPRAS (Online)
  -- ============================================================
  SELECT id INTO v_cat_id FROM categories 
    WHERE user_id = v_user_id AND LOWER(name) = 'compras' LIMIT 1;
  IF v_cat_id IS NULL THEN
    INSERT INTO categories (user_id, name, type, color, icon)
    VALUES (v_user_id, 'Compras', 'expense', '#F43F5E', '🛒')
    RETURNING id INTO v_cat_id;
  END IF;

  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Compras Online → Compras', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Amazon', 'Mercado Livre', 'Shopee', 'AliExpress', 'Magalu', 
    'Casas Bahia', 'KaBuM', 'Terabyte', 'Pichau', 'Shein',
    'Magazine Luiza', 'Americanas'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- ============================================================
  -- 9. EDUCAÇÃO
  -- ============================================================
  SELECT id INTO v_cat_id FROM categories 
    WHERE user_id = v_user_id AND LOWER(name) = 'educação' LIMIT 1;
  IF v_cat_id IS NULL THEN
    INSERT INTO categories (user_id, name, type, color, icon)
    VALUES (v_user_id, 'Educação', 'expense', '#14B8A6', '📚')
    RETURNING id INTO v_cat_id;
  END IF;

  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Educação → Educação', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Udemy', 'Alura', 'Coursera', 'Rocketseat', 'DIO', 
    'Estácio', 'Anhanguera', 'Cruzeiro do Sul', 'Unicesumar',
    'faculdade', 'curso', 'mensalidade escolar'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- ============================================================
  -- 10. INVESTIMENTOS
  -- ============================================================
  SELECT id INTO v_cat_id FROM categories 
    WHERE user_id = v_user_id AND LOWER(name) = 'investimentos' LIMIT 1;
  IF v_cat_id IS NULL THEN
    INSERT INTO categories (user_id, name, type, color, icon)
    VALUES (v_user_id, 'Investimentos', 'expense', '#059669', '📈')
    RETURNING id INTO v_cat_id;
  END IF;

  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Investimentos → Investimentos', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'XP', 'Rico', 'NuInvest', 'BTG', 'Clear', 'Toro', 'Warren',
    'investimento', 'aplicação', 'CDB', 'Tesouro Direto', 'ações'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- ============================================================
  -- 11. IMPOSTOS
  -- ============================================================
  SELECT id INTO v_cat_id FROM categories 
    WHERE user_id = v_user_id AND LOWER(name) = 'impostos' LIMIT 1;
  IF v_cat_id IS NULL THEN
    INSERT INTO categories (user_id, name, type, color, icon)
    VALUES (v_user_id, 'Impostos', 'expense', '#DC2626', '🏛️')
    RETURNING id INTO v_cat_id;
  END IF;

  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Impostos → Impostos', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'DARF', 'DAS', 'Receita Federal', 'IPVA', 'IPTU', 
    'imposto', 'tributo', 'taxa municipal', 'INSS', 'IR'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- ============================================================
  -- 12. SEGUROS
  -- ============================================================
  SELECT id INTO v_cat_id FROM categories 
    WHERE user_id = v_user_id AND LOWER(name) = 'seguros' LIMIT 1;
  IF v_cat_id IS NULL THEN
    INSERT INTO categories (user_id, name, type, color, icon)
    VALUES (v_user_id, 'Seguros', 'expense', '#EA580C', '🛡️')
    RETURNING id INTO v_cat_id;
  END IF;

  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Seguros → Seguros', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Porto Seguro', 'Azul Seguros', 'Tokio Marine', 'Bradesco Seguros', 
    'SulAmérica Seguros', 'seguro auto', 'seguro vida', 'seguro residencial'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- ============================================================
  -- 13. PETS
  -- ============================================================
  SELECT id INTO v_cat_id FROM categories 
    WHERE user_id = v_user_id AND LOWER(name) = 'pets' LIMIT 1;
  IF v_cat_id IS NULL THEN
    INSERT INTO categories (user_id, name, type, color, icon)
    VALUES (v_user_id, 'Pets', 'expense', '#D97706', '🐾')
    RETURNING id INTO v_cat_id;
  END IF;

  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Pets → Pets', 'contains', keyword, 'set_category', v_cat_id::text, 10, true
  FROM unnest(ARRAY[
    'Petz', 'Cobasi', 'Petlove', 'pet shop', 'veterinário', 'ração'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- ============================================================
  -- 14. RECEITAS (tipo income)
  -- ============================================================
  SELECT id INTO v_cat_id FROM categories 
    WHERE user_id = v_user_id AND LOWER(name) = 'salário' LIMIT 1;
  IF v_cat_id IS NULL THEN
    -- Tenta 'receitas'
    SELECT id INTO v_cat_id FROM categories 
      WHERE user_id = v_user_id AND LOWER(name) = 'receitas' AND type = 'income' LIMIT 1;
    IF v_cat_id IS NULL THEN
      INSERT INTO categories (user_id, name, type, color, icon)
      VALUES (v_user_id, 'Salário', 'income', '#10B981', '💰')
      RETURNING id INTO v_cat_id;
    END IF;
  END IF;

  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Receita → Salário', 'contains', keyword, 'set_category', v_cat_id::text, 8, true
  FROM unnest(ARRAY[
    'Salário', 'Folha', 'Pagamento', 'Holerite', 'Provento', 
    'salario', 'folha pgto', 'pgto folha', 'remuneração'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- ============================================================
  -- 15. TRANSFERÊNCIAS
  -- ============================================================
  SELECT id INTO v_cat_id FROM categories 
    WHERE user_id = v_user_id AND LOWER(name) = 'transferências' LIMIT 1;
  IF v_cat_id IS NULL THEN
    INSERT INTO categories (user_id, name, type, color, icon)
    VALUES (v_user_id, 'Transferências', 'expense', '#64748B', '🔄')
    RETURNING id INTO v_cat_id;
  END IF;

  INSERT INTO automation_rules (user_id, name, condition_type, condition_value, action_type, action_value, priority, enabled)
  SELECT v_user_id, 'Transferência → Transferências', 'contains', keyword, 'set_category', v_cat_id::text, 5, true
  FROM unnest(ARRAY[
    'PIX', 'TED', 'DOC', 'Transferência', 'transferencia'
  ]) AS keyword
  WHERE NOT EXISTS (
    SELECT 1 FROM automation_rules 
    WHERE user_id = v_user_id AND condition_value = keyword AND action_type = 'set_category'
  );

  -- ============================================================
  -- RESUMO
  -- ============================================================
  RAISE NOTICE '✅ Regras de automação criadas com sucesso!';
  RAISE NOTICE 'Categorias: Contas Fixas, Transporte, Combustível, Alimentação, Saúde, Assinaturas, Lazer, Compras, Educação, Investimentos, Impostos, Seguros, Pets, Salário, Transferências';
  
END $$;

-- Contar quantas regras existem agora
SELECT 
  'Total de regras de automação' AS info,
  COUNT(*) AS total
FROM automation_rules
WHERE user_id = (SELECT id FROM auth.users LIMIT 1);
