-- ============================================================================
-- S68 (desfazer) · Tira do banco a posição e o saldo em conta por dia
-- Pode rodar mais de uma vez. Desfaz por inteiro o supabase-s68-posicao-saldo.sql.
--
-- Lucas, 27/11/2026: "Branch separada, migration reversível, sem merge na main sem meu ok."
--
-- O que este script faz:
--   1. Apaga as importações de posição (tipo 'carteira'): os valores gravados saem junto.
--   2. Apaga as funções e a tabela da S68.
--
-- ATENÇÃO: a posição e os saldos importados se perdem. Para guardar antes, rode a linha abaixo e salve o
-- resultado (Export, no SQL Editor):
--   SELECT corretora, data, conta, classe, valor FROM public.carteira_valores ORDER BY corretora, data, conta, classe;
-- Lotes, receita, status, Ativação, comissões e Painel não mudam. Depois deste script o aplicativo continua
-- funcionando: a importação da posição volta a avisar que falta a S68, e a visão Carteira de Clientes e a
-- posição da ficha somem.
-- ORDEM: este script vem antes do desfazer da S65 (o desfazer da S65 para com um aviso enquanto a S68 estiver
-- aplicada).
-- ============================================================================

-- 1. Importações de posição (os valores saem junto, pela chave da importação) ------------------------
DO $$
BEGIN
  IF to_regclass('public.importacoes') IS NOT NULL THEN
    DELETE FROM public.importacoes WHERE tipo = 'carteira';
  END IF;
END $$;

-- 2. Funções e tabela -----------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.importar_carteira(text, uuid, date, text[], jsonb);
DROP FUNCTION IF EXISTS public.carteira_por_dia(text, date, date);
DROP FUNCTION IF EXISTS public.carteira_clientes(text, date);
DROP FUNCTION IF EXISTS public.carteira_do_cliente(text, uuid);
DROP FUNCTION IF EXISTS public.carteira_sem_cliente(text);
DROP FUNCTION IF EXISTS public.carteira_conta_cliente(text);
DROP TABLE IF EXISTS public.carteira_valores;

NOTIFY pgrst, 'reload schema';

-- Conferência: tem de vir tabela = 0, funcoes = 0 e importacoes_de_posicao = 0
SELECT
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'carteira_valores') AS tabela,
  (SELECT COUNT(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN ('carteira_conta_cliente', 'importar_carteira', 'carteira_por_dia', 'carteira_clientes',
                                                  'carteira_do_cliente', 'carteira_sem_cliente')) AS funcoes,
  (SELECT COUNT(*) FROM public.importacoes WHERE tipo = 'carteira') AS importacoes_de_posicao;
