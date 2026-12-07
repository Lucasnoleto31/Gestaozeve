-- ============================================================================
-- S72 (desfazer) · Tira do banco os custos e os fechamentos dos parceiros
-- Pode rodar mais de uma vez. Desfaz por inteiro o supabase-s72-custos-parceiros.sql.
--
-- O que este script faz:
--   1. Apaga as tabelas parceiro_fechamentos, parceiro_custos_pct e parceiro_custos_mes (com o que tiverem).
--
-- Antes de rodar, guarde o que foi lançado depois da S72 (plataforma de cada mês, fechamentos novos), se quiser
-- refazer: a conferência no fim da S72 mostra o conteúdo. O que NÃO muda: as regras de participação na receita,
-- os pagamentos e o BTG. Depois deste script o aplicativo continua funcionando: Comissões volta a mostrar a parte
-- dos parceiros pela receita bruta (50 % da corretagem, da zeragem e do incentivo), sem custos e sem fechamento.
-- ============================================================================

DROP TABLE IF EXISTS public.parceiro_fechamentos;
DROP TABLE IF EXISTS public.parceiro_custos_pct;
DROP TABLE IF EXISTS public.parceiro_custos_mes;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só): as três colunas vêm vazias (as tabelas não existem mais)
SELECT to_regclass('public.parceiro_fechamentos') AS fechamentos, to_regclass('public.parceiro_custos_pct') AS custos_pct, to_regclass('public.parceiro_custos_mes') AS custos_mes;
