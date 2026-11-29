-- ============================================================================
-- S70 · Ativação: etapas de entrada do cliente novo
-- Pode rodar mais de uma vez. Roda em segundos. Só cria duas tabelas novas: nenhuma tabela, função ou regra que
-- já existe muda. NÃO depende das S65 a S69 e não mexe em nada delas.
--
-- Lucas, 29/11/2026 (resumo do pedido): etapas de entrada do cliente novo. Conta aberta, Vínculo confirmado e
-- Primeiro giro são automáticas (o sistema já sabe); Termo de ciência, Plataforma liberada, Robô configurado e
-- Simulador feito são manuais, as duas últimas com "não se aplica". As manuais são configuradas em Parâmetros
-- "como os Status de lead". Coluna "Etapa" em Para chamar só para quem nunca operou; as mesmas etapas na aba
-- Cadastro da ficha.
--
-- O que este script faz:
--   1. ativacao_etapas: as etapas manuais (nome, nome curto, ordem, se aceita "não se aplica", se está ativa e,
--      opcional, a corretora; vazia = vale para todas). O nome curto é o que aparece na coluna Etapa e no endereço
--      da Ativação, por isso não se repete. Na primeira vez (tabela vazia) entram as quatro do pedido, nesta
--      ordem; depois quem manda é Parâmetros › Etapas de entrada (rodar de novo não as recria).
--   2. cliente_etapas: uma marca por cliente, corretora e etapa: cumprida (com o dia em que foi cumprida) ou
--      "não se aplica" (sem dia), com quem marcou e quando. Desmarcar apaga a linha.
--   3. Permissões: como ativacao_perdidos (S63), as duas tabelas só são lidas e gravadas pelo servidor do
--      aplicativo.
--
-- O que NÃO muda: as automáticas não são gravadas (saem de como a conta e os lotes estão), e a etapa é só
-- informação ao lado: quem está na lista para chamar, a ordem e os grupos dela, os contatos, o Perdido, o status
-- da conta, comissões, receita e risco continuam iguais.
-- Sem este script o aplicativo continua funcionando: a coluna Etapa, o filtro por etapa, as etapas da ficha e o
-- quadro "Onde estão parados" não aparecem, e o cartão de Parâmetros mostra o aviso para rodar a S70.
-- Limites conhecidos:
--   · etapa com marca não pode ser apagada (a chave das marcas trava: ON DELETE RESTRICT); Parâmetros não apaga,
--     só desativa, e as marcas ficam guardadas;
--   · unificar dois cadastros (unificar_clientes) leva embora as marcas do cadastro removido (ON DELETE CASCADE,
--     como o Perdido da S63); as do cadastro mantido ficam.
-- Para desfazer este script: supabase-s70-etapas-de-entrada-desfazer.sql.
-- ============================================================================

-- 1. As etapas manuais -----------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ativacao_etapas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,                      -- "Termo de ciência": a ficha, a janela e Parâmetros
  nome_curto text NOT NULL,                -- "Termo": a coluna Etapa e o endereço (?etapa=)
  ordem integer NOT NULL DEFAULT 0,
  aceita_nao_se_aplica boolean NOT NULL DEFAULT false,
  ativo boolean NOT NULL DEFAULT true,
  corretora text,                          -- vazia = vale para todas as corretoras
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- o nome curto não se repete (sem diferença de maiúsculas; o aplicativo confere também sem acento)
CREATE UNIQUE INDEX IF NOT EXISTS ativacao_etapas_nome_curto_idx ON public.ativacao_etapas (lower(btrim(nome_curto)));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ativacao_etapas_nomes' AND conrelid = 'public.ativacao_etapas'::regclass) THEN
    ALTER TABLE public.ativacao_etapas ADD CONSTRAINT ativacao_etapas_nomes CHECK (btrim(nome) <> '' AND btrim(nome_curto) <> '');
  END IF;
END $$;

-- As quatro do pedido, só com a tabela vazia (depois, quem cria, renomeia e ordena é Parâmetros)
INSERT INTO public.ativacao_etapas (nome, nome_curto, ordem, aceita_nao_se_aplica)
SELECT v.nome, v.nome_curto, v.ordem, v.aceita
FROM (VALUES
  ('Termo de ciência', 'Termo', 1, false),
  ('Plataforma liberada', 'Plataforma', 2, false),
  ('Robô configurado', 'Robô', 3, true),
  ('Simulador feito', 'Simulador', 4, true)
) AS v(nome, nome_curto, ordem, aceita)
WHERE NOT EXISTS (SELECT 1 FROM public.ativacao_etapas);

-- 2. As marcas de cada cliente (cliente × corretora × etapa) -----------------------------------------------
CREATE TABLE IF NOT EXISTS public.cliente_etapas (
  cliente_id uuid NOT NULL REFERENCES public.clientes (id) ON DELETE CASCADE,
  corretora text NOT NULL,
  etapa_id uuid NOT NULL REFERENCES public.ativacao_etapas (id) ON DELETE RESTRICT,
  estado text NOT NULL,                    -- cumprida · nao_se_aplica
  data date,                               -- o dia em que a etapa foi cumprida (vazio em "não se aplica")
  marcado_por uuid,                        -- usuário que marcou
  marcado_por_nome text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cliente_id, corretora, etapa_id)
);
CREATE INDEX IF NOT EXISTS cliente_etapas_corretora_idx ON public.cliente_etapas (corretora);
CREATE INDEX IF NOT EXISTS cliente_etapas_etapa_idx ON public.cliente_etapas (etapa_id);

-- cumprida tem o dia; "não se aplica" não tem
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cliente_etapas_estado' AND conrelid = 'public.cliente_etapas'::regclass) THEN
    ALTER TABLE public.cliente_etapas ADD CONSTRAINT cliente_etapas_estado
      CHECK ((estado = 'cumprida' AND data IS NOT NULL) OR (estado = 'nao_se_aplica' AND data IS NULL));
  END IF;
END $$;

-- 3. Permissões (as mesmas de ativacao_perdidos, S63) e recarga do esquema da API ------------------------
-- Só o servidor do aplicativo (service_role) lê e grava. Quem está logado no navegador não tem nenhum direito
-- direto nas tabelas (nem o de esvaziar, que a segurança por linha sozinha não barra).
ALTER TABLE public.ativacao_etapas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cliente_etapas ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ativacao_etapas TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cliente_etapas TO service_role;
REVOKE ALL ON public.ativacao_etapas FROM anon, authenticated;
REVOKE ALL ON public.cliente_etapas FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só, que é o que o SQL Editor mostra): tem de vir colunas_etapas = 9, colunas_marcas = 8,
-- rls = true e regras = 2; na primeira vez, etapas_ativas = 4 e marcas = 0.
SELECT
  (SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ativacao_etapas') AS colunas_etapas,
  (SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'cliente_etapas') AS colunas_marcas,
  (SELECT bool_and(c.relrowsecurity) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname IN ('ativacao_etapas', 'cliente_etapas')) AS rls,
  (SELECT COUNT(*) FROM pg_constraint
    WHERE conname IN ('ativacao_etapas_nomes', 'cliente_etapas_estado')) AS regras,
  (SELECT COUNT(*) FROM public.ativacao_etapas WHERE ativo) AS etapas_ativas,
  (SELECT COUNT(*) FROM public.cliente_etapas) AS marcas;
