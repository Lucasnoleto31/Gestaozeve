-- ============================================================================
-- S75 · Contas que não contam na comissão de uma pessoa da equipe
-- Pode rodar mais de uma vez. Roda em segundos. Só cria uma tabela nova: nenhuma tabela, função ou regra que já
-- existe muda. O motor de comissões fica como está (comissao_base da S54, comissao_eventos e comissao_itens da
-- S66, comissao_mensal da S49).
--
-- Lucas, 22/12/2026, sobre três contas abertas pela Milena em dez/26: são de amigas dela e não contam, nem como
-- conta aberta nem como ativação.
--
-- O que este script faz:
--   1. comissao_nao_conta: a marca de um cliente para uma pessoa (o nome dela em Parâmetros › Responsáveis), com o
--      motivo, o mês a partir do qual a conta não conta, quem marcou e quando. Quem marca é o admin que não está na remuneração por níveis, pelo botão do
--      Extrato da pessoa em Comissões. "Volta a contar" não apaga a linha: grava quem desfez (o usuário) e quando.
--      Marcar de novo cria outra linha, e a desfeita fica como histórico. Só uma marca vale por vez para o mesmo
--      cliente e a mesma pessoa.
--   2. Permissões: como ativacao_perdidos (S63) e corretagem_bloqueios (S74), a tabela só é lida e gravada pelo
--      servidor do aplicativo.
--
-- Onde a regra vale: no aplicativo, que lê a tabela e tira os eventos da pessoa nesses clientes antes da conta.
-- Saem a abertura, a ativação, a reativação, os pontos e o cliente da base ativa dela (bônus), do mês escolhido em
-- diante (desde; nunca antes da entrada dela no modelo de níveis) e nas duas corretoras: Comissões (Visão geral, Resumo, Extrato e
-- Carteira), Meus pontos, o custo da equipe no Painel e a coluna Comissão de Ativação › Ativados. As contagens do escritório não mudam (contas novas, ativados, Funil,
-- Calendário, metas), nem a participação dos parceiros na receita.
-- Sem este script o aplicativo continua como hoje: sem a tabela, nenhuma conta fica de fora e o botão avisa para
-- rodar a S75. Esta tabela sozinha não muda número nenhum.
-- Limites conhecidos:
--   · a marca vale para a pessoa, não para o cliente: se outra pessoa da equipe tiver um movimento com ele, conta
--     para ela;
--   · os meses antes do escolhido ficam como foram pagos. Escolher um mês já pago muda o que a pessoa gerou nele (o
--     saldo a pagar desce e o próximo pagamento compensa). Antes do modelo de níveis da pessoa, a comissão por conta
--     fica sempre como foi paga;
--   · quem sai do modelo fica sem marcas (volta à comissão por conta); se voltar ao modelo, as marcas voltam a valer;
--   · quem marca é conferido pelo nome do usuário, como no resto do aplicativo; por isso cada marca e cada "Volta a
--     contar" gravam também o usuário, e a desfeita fica como histórico (as marcas só saem junto com o cadastro
--     do cliente, se ele for apagado);
--   · unificar dois cadastros leva as marcas do cadastro removido para o que fica, com as desfeitas como histórico
--     (o aplicativo lê antes de unificar e grava depois). A marca vale para o cliente inteiro: a de um cadastro só
--     passa a valer também para o que o outro tinha; com marca nos dois, vale a de mês mais antigo e a outra fica como
--     histórico. Isso pode mudar meses já pagos, e o aplicativo avisa a pessoa e o mês.
-- Para desfazer este script: supabase-s75-comissao-nao-conta-desfazer.sql.
-- ============================================================================

-- 1. As contas que não contam (cliente × pessoa) -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.comissao_nao_conta (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id uuid NOT NULL REFERENCES public.clientes (id) ON DELETE CASCADE,
  pessoa text NOT NULL,                                    -- o nome em Parâmetros › Responsáveis (conferido no aplicativo)
  motivo text NOT NULL,                                    -- por que não conta (só o admin vê)
  desde date NOT NULL DEFAULT (date_trunc('month', public.brasil_hoje()::timestamp))::date,  -- 1º dia do mês a partir do qual não conta
  marcado_em date NOT NULL DEFAULT public.brasil_hoje(),   -- dia (de Brasília) em que foi marcado
  marcado_por uuid,                                        -- usuário que marcou
  marcado_por_nome text,
  desfeito_em timestamptz,                                 -- "Volta a contar": quando (vazio = a marca vale)
  desfeito_por uuid,                                       -- usuário que desfez
  desfeito_por_nome text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT comissao_nao_conta_motivo CHECK (btrim(motivo) <> ''),
  CONSTRAINT comissao_nao_conta_desde CHECK (EXTRACT(DAY FROM desde) = 1)
);
-- uma marca em vigor por cliente e pessoa; as desfeitas ficam como histórico
CREATE UNIQUE INDEX IF NOT EXISTS comissao_nao_conta_vigente_uidx ON public.comissao_nao_conta (cliente_id, pessoa) WHERE desfeito_em IS NULL;
CREATE INDEX IF NOT EXISTS comissao_nao_conta_pessoa_idx ON public.comissao_nao_conta (pessoa);

-- 2. Permissões e recarga do esquema --------------------------------------------------------------------
-- Só o servidor do aplicativo (service_role) lê e grava. Quem está logado no navegador não tem nenhum direito direto
-- na tabela (nem o de esvaziar, que a segurança por linha sozinha não barra).
ALTER TABLE public.comissao_nao_conta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.comissao_nao_conta FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.comissao_nao_conta TO service_role;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só, que é o que o SQL Editor mostra): tem de vir colunas = 13, rls = true,
-- so_servidor = true e marcadas = 0 na primeira vez (depois, as que o admin marcou pelo botão)
SELECT
  (SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'comissao_nao_conta') AS colunas,
  (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'comissao_nao_conta') AS rls,
  (NOT has_table_privilege('anon', 'public.comissao_nao_conta', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.comissao_nao_conta', 'SELECT')) AS so_servidor,
  (SELECT COUNT(*) FROM public.comissao_nao_conta WHERE desfeito_em IS NULL) AS marcadas;
