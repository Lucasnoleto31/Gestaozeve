-- ============================================================================
-- S71 (desfazer) · Tira do banco a função dos primeiros giros (dias até o giro e safra de migração em Ativados)
-- Pode rodar mais de uma vez. Desfaz por inteiro o supabase-s71-primeiros-giros.sql.
--
-- O que este script faz:
--   1. Apaga a função ativacao_primeiros_giros (as permissões saem junto com ela).
--
-- Nada se perde, por isso não há cópia a guardar antes: a S71 não grava nada (a função só lê lotes e contas).
-- O que NÃO muda: a S71 não mexeu em nenhuma tabela, função ou regra que já existia, nem nas S65 a S70.
-- Depois deste script o aplicativo continua funcionando: o bloco "Por safra de migração" e a comparação com o mês
-- anterior na frase somem da aba Ativados e o aviso da S71 volta para o administrador; a coluna "Dias até o giro" e
-- a mediana por responsável continuam, sem a conferência do lote de antes da migração que não conta para a receita.
-- ============================================================================

-- 1. A função --------------------------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.ativacao_primeiros_giros(text);

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só): a coluna vem vazia (a função não existe mais)
SELECT to_regprocedure('public.ativacao_primeiros_giros(text)') AS funcao;
