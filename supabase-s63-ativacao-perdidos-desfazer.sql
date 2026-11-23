-- ============================================================================
-- S63 (desfazer) · Tira do banco a tabela dos clientes marcados como "Perdido" na página Ativação
-- Pode rodar mais de uma vez. Desfaz por inteiro o supabase-s63-ativacao-perdidos.sql.
--
-- Lucas, 23/11/2026: "Trabalhe numa branch separada. Migration reversível."
--
-- O que este script faz:
--   1. Apaga a tabela ativacao_perdidos (o índice e as permissões saem junto com ela).
--
-- ATENÇÃO: as marcas de Perdido se perdem. Quem estava marcado volta para a lista "Para chamar" (se ainda
-- não operou) e para a Fila. Nada mais muda: a S63 não mexeu em nenhuma outra tabela, função ou regra.
-- Para guardar as marcas antes, rode primeiro a linha abaixo e salve o resultado (Export, no SQL Editor):
--   SELECT * FROM public.ativacao_perdidos ORDER BY corretora, marcado_em;
-- Depois deste script o aplicativo continua funcionando: no lugar do botão "Perdido" e da aba Perdidos
-- volta o aviso de que a S63 ainda não rodou.
-- ============================================================================

-- 1. A tabela ----------------------------------------------------------------------------------------
DROP TABLE IF EXISTS public.ativacao_perdidos;

NOTIFY pgrst, 'reload schema';

-- Conferência: a tabela não existe mais (a coluna vem vazia)
SELECT to_regclass('public.ativacao_perdidos') AS tabela;
