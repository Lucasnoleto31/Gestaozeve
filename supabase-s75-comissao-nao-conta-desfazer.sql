-- ============================================================================
-- S75 (desfazer) · Tira do banco a lista de contas que não contam na comissão
-- Pode rodar mais de uma vez. Desfaz por inteiro o supabase-s75-comissao-nao-conta.sql.
--
-- O que este script faz, nesta ordem:
--   1. Guarda as marcas (as que valem e as desfeitas) numa tabela de cópia (comissao_nao_conta_s75), para não se
--      perderem. Se a cópia já existir, acrescenta as novas e atualiza as que já estão nela.
--   2. Apaga a tabela comissao_nao_conta (o índice, a regra do motivo, as chaves e as permissões saem junto).
--
-- O que NÃO muda: a S75 não mexeu em nenhuma outra tabela, função ou regra.
-- ATENÇÃO: depois deste script os clientes marcados voltam a contar para a pessoa (abertura, ativação, reativação,
-- base ativa e pontos), em todos os meses. O aplicativo continua funcionando: sem a tabela, nenhuma conta fica de
-- fora. A cópia fica no banco até alguém apagar:
--   DROP TABLE public.comissao_nao_conta_s75;
-- Rodar a S75 de novo depois recria a tabela vazia; o que está na cópia não volta sozinho.
-- ============================================================================

-- 1. A cópia ------------------------------------------------------------------------------------------------
-- Segurança por linha ligada e acesso só pelo servidor do aplicativo, como na S63. Sem chave estrangeira: a cópia
-- fica mesmo que o cliente seja apagado depois.
CREATE TABLE IF NOT EXISTS public.comissao_nao_conta_s75 (
  id uuid PRIMARY KEY,
  cliente_id uuid NOT NULL,
  pessoa text NOT NULL,
  motivo text,
  desde date,
  marcado_em date,
  marcado_por uuid,
  marcado_por_nome text,
  desfeito_em timestamptz,
  desfeito_por uuid,
  desfeito_por_nome text,
  created_at timestamptz,
  updated_at timestamptz,
  guardado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.comissao_nao_conta_s75 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.comissao_nao_conta_s75 FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.comissao_nao_conta_s75 TO service_role;

-- Só há o que guardar enquanto a tabela existe (na segunda vez que este script roda, já saiu). O comando vai em
-- texto para só ser lido nesse caso.
DO $$
BEGIN
  IF to_regclass('public.comissao_nao_conta') IS NOT NULL THEN
    EXECUTE 'INSERT INTO public.comissao_nao_conta_s75 (id, cliente_id, pessoa, motivo, desde, marcado_em, marcado_por,
               marcado_por_nome, desfeito_em, desfeito_por, desfeito_por_nome, created_at, updated_at)
             SELECT id, cliente_id, pessoa, motivo, desde, marcado_em, marcado_por, marcado_por_nome, desfeito_em,
               desfeito_por, desfeito_por_nome, created_at, updated_at
             FROM public.comissao_nao_conta
             ON CONFLICT (id) DO UPDATE SET motivo = EXCLUDED.motivo, desde = EXCLUDED.desde, desfeito_em = EXCLUDED.desfeito_em,
               desfeito_por = EXCLUDED.desfeito_por, desfeito_por_nome = EXCLUDED.desfeito_por_nome,
               updated_at = EXCLUDED.updated_at, guardado_em = now()';
  END IF;
END $$;

-- 2. A tabela -----------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS public.comissao_nao_conta;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só). Tem de vir tabela vazia (não existe mais); guardadas = quantas linhas estão na cópia.
SELECT
  to_regclass('public.comissao_nao_conta') AS tabela,
  (SELECT COUNT(*) FROM public.comissao_nao_conta_s75) AS guardadas;
