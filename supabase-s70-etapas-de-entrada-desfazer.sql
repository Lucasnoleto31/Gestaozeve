-- ============================================================================
-- S70 (desfazer) · Tira do banco as etapas de entrada do cliente novo
-- Pode rodar mais de uma vez. Desfaz por inteiro o supabase-s70-etapas-de-entrada.sql.
--
-- Lucas, 29/11/2026: "Branch separada, migration reversível, sem merge na main sem meu ok."
--
-- O que este script faz, nesta ordem:
--   1. Guarda as etapas e as marcas dos clientes em duas tabelas de cópia (ativacao_etapas_s70 e
--      cliente_etapas_s70), para não se perderem. Se as cópias já existirem, acrescenta só o que ainda não está
--      nelas.
--   2. Apaga a tabela das marcas (cliente_etapas) e depois a das etapas (ativacao_etapas); os índices, as regras
--      e as permissões saem junto com elas.
--
-- O que NÃO muda: a S70 não mexeu em nenhuma outra tabela, função ou regra. A lista de Ativação, os contatos, o
-- Perdido, o status da conta, comissões, receita e risco ficam como estão.
-- ATENÇÃO: depois deste script a coluna Etapa, o filtro por etapa, as etapas da ficha e o quadro "Onde estão
-- parados" somem, e o cartão de Parâmetros volta ao aviso da S70. O aplicativo continua funcionando.
-- As cópias ficam no banco até alguém apagar:
--   DROP TABLE public.cliente_etapas_s70; DROP TABLE public.ativacao_etapas_s70;
-- Rodar a S70 de novo depois recria as quatro etapas do pedido, sem marcas; o que está nas cópias não volta sozinho.
-- ============================================================================

-- 1. As cópias ----------------------------------------------------------------------------------------------
-- Tabelas novas: segurança por linha ligada e acesso só pelo servidor do aplicativo, como na S63. Sem chave
-- estrangeira: a cópia fica mesmo que o cliente seja apagado depois.
CREATE TABLE IF NOT EXISTS public.ativacao_etapas_s70 (
  id uuid PRIMARY KEY,
  nome text,
  nome_curto text,
  ordem integer,
  aceita_nao_se_aplica boolean,
  ativo boolean,
  corretora text,
  created_at timestamptz,
  updated_at timestamptz,
  guardado_em timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.cliente_etapas_s70 (
  cliente_id uuid NOT NULL,
  corretora text NOT NULL,
  etapa_id uuid NOT NULL,                  -- o id da etapa em ativacao_etapas_s70
  estado text,
  data date,
  marcado_por uuid,
  marcado_por_nome text,
  created_at timestamptz,
  guardado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cliente_id, corretora, etapa_id)
);
ALTER TABLE public.ativacao_etapas_s70 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cliente_etapas_s70 ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ativacao_etapas_s70 TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cliente_etapas_s70 TO service_role;
REVOKE ALL ON public.ativacao_etapas_s70 FROM anon, authenticated;
REVOKE ALL ON public.cliente_etapas_s70 FROM anon, authenticated;

-- Só há o que guardar enquanto as tabelas existem (na segunda vez que este script roda, já saíram). Os comandos
-- vão em texto para só serem lidos nesse caso.
DO $$
BEGIN
  IF to_regclass('public.ativacao_etapas') IS NOT NULL THEN
    EXECUTE 'INSERT INTO public.ativacao_etapas_s70 (id, nome, nome_curto, ordem, aceita_nao_se_aplica, ativo, corretora, created_at, updated_at)
             SELECT id, nome, nome_curto, ordem, aceita_nao_se_aplica, ativo, corretora, created_at, updated_at FROM public.ativacao_etapas
             ON CONFLICT (id) DO NOTHING';
  END IF;
  IF to_regclass('public.cliente_etapas') IS NOT NULL THEN
    EXECUTE 'INSERT INTO public.cliente_etapas_s70 (cliente_id, corretora, etapa_id, estado, data, marcado_por, marcado_por_nome, created_at)
             SELECT cliente_id, corretora, etapa_id, estado, data, marcado_por, marcado_por_nome, created_at FROM public.cliente_etapas
             ON CONFLICT (cliente_id, corretora, etapa_id) DO NOTHING';
  END IF;
END $$;

-- 2. As tabelas (primeiro as marcas, que apontam para as etapas) --------------------------------------------
DROP TABLE IF EXISTS public.cliente_etapas;
DROP TABLE IF EXISTS public.ativacao_etapas;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só). Tem de vir etapas e marcas vazias (as tabelas não existem mais); etapas_guardadas
-- e marcas_guardadas = quantas linhas estão nas cópias.
SELECT
  to_regclass('public.ativacao_etapas') AS etapas,
  to_regclass('public.cliente_etapas') AS marcas,
  (SELECT COUNT(*) FROM public.ativacao_etapas_s70) AS etapas_guardadas,
  (SELECT COUNT(*) FROM public.cliente_etapas_s70) AS marcas_guardadas;
