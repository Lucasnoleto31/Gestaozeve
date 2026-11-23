-- ============================================================================
-- S64 (desfazer) · Tira do banco o histórico de quem era o responsável pela ativação
-- Pode rodar mais de uma vez. Desfaz por inteiro o supabase-s64-ativacao-historico.sql.
--
-- Lucas, 23/11/2026: "Trabalhe numa branch separada. Migration reversível."
--
-- O que este script faz, nesta ordem:
--   1. Apaga o gatilho de cliente_corretora (as gravações no campo deixam de ser anotadas).
--   2. Apaga a função do gatilho.
--   3. Apaga a tabela ativador_historico (o índice e as permissões saem junto com ela).
--
-- ATENÇÃO: o histórico das trocas se perde. A aba Ativados volta a mostrar quem está no campo hoje (ou
-- "não registrado" quando a pessoa entrou depois do giro), como antes da S64. Nada mais muda: a S64 não
-- mexeu em cliente_corretora, no motor de comissões nem em nenhuma outra regra. Rodar a S64 de novo depois
-- recomeça o histórico a partir de quem está no campo naquele dia.
-- Para guardar o histórico antes, rode primeiro a linha abaixo e salve o resultado (Export, no SQL Editor):
--   SELECT * FROM public.ativador_historico ORDER BY corretora, cliente_id, id;
-- ============================================================================

-- 1. O gatilho ---------------------------------------------------------------------------------------
DROP TRIGGER IF EXISTS ativador_historico_gatilho ON public.cliente_corretora;

-- 2. A função do gatilho -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.ativador_historico_gatilho();

-- 3. A tabela ----------------------------------------------------------------------------------------
DROP TABLE IF EXISTS public.ativador_historico;

NOTIFY pgrst, 'reload schema';

-- Conferência: nenhuma linha na primeira consulta (o gatilho saiu) e as duas colunas vazias na segunda
-- (a tabela e a função não existem mais)
SELECT t.tgname AS gatilho
FROM pg_trigger t
WHERE t.tgrelid = 'public.cliente_corretora'::regclass AND NOT t.tgisinternal AND t.tgname = 'ativador_historico_gatilho';
SELECT to_regclass('public.ativador_historico') AS tabela,
       to_regprocedure('public.ativador_historico_gatilho()') AS funcao;
