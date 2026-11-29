-- ============================================================================
-- S69 (desfazer) · Tira do banco o resultado do contato com o cliente
-- Pode rodar mais de uma vez. Desfaz por inteiro o supabase-s69-resultado-do-contato.sql.
--
-- Lucas, 29/11/2026: "Branch separada, migration reversível, sem merge na main sem meu ok."
--
-- O que este script faz, nesta ordem:
--   1. Guarda os resultados já informados numa tabela de cópia (cliente_contatos_resultado_s69), para
--      não se perderem: id do contato, resultado e o dia em que foi informado. Se a tabela já existir,
--      acrescenta só o que ainda não está nela.
--   2. Apaga definir_resultado_contato e devolve registrar_contato_cliente ao texto da S59 (7 parâmetros,
--      sem resultado), com as mesmas permissões.
--   3. Apaga as duas colunas (resultado e resultado_em) de cliente_contatos. As regras da lista saem junto.
--
-- O que NÃO muda: nenhum contato é apagado; a data, a nota e quem registrou ficam como estão. O retorno
-- combinado (S59), as comissões, a receita e o risco não são tocados.
-- ATENÇÃO: depois deste script a lista de Ativação volta à regra de antes (a espera de 3 e 5 dias úteis e o
-- Para decidir só pela contagem) e o campo Resultado some das telas. O aplicativo continua funcionando:
-- registrar contato sem resultado segue igual (ele só manda o resultado quando alguém escolhe um).
-- A cópia dos resultados fica no banco até alguém apagar:
--   DROP TABLE public.cliente_contatos_resultado_s69;
-- Rodar a S69 de novo depois recria as colunas vazias; os resultados guardados na cópia não voltam sozinhos.
-- ============================================================================

-- 1. Cópia dos resultados -----------------------------------------------------------------------------
-- Tabela nova: segurança por linha ligada e acesso só pelo servidor do aplicativo, como na S63.
CREATE TABLE IF NOT EXISTS public.cliente_contatos_resultado_s69 (
  id uuid PRIMARY KEY,                   -- o id do contato (cliente_contatos.id)
  resultado text NOT NULL,
  resultado_em date,
  guardado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cliente_contatos_resultado_s69 ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cliente_contatos_resultado_s69 TO service_role;
REVOKE ALL ON public.cliente_contatos_resultado_s69 FROM anon, authenticated;

-- Só há o que guardar enquanto as colunas existem (na segunda vez que este script roda, já saíram). O
-- comando vai em texto para só ser lido nesse caso.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'cliente_contatos' AND column_name = 'resultado') THEN
    EXECUTE 'INSERT INTO public.cliente_contatos_resultado_s69 (id, resultado, resultado_em)
             SELECT id, resultado, resultado_em FROM public.cliente_contatos WHERE resultado IS NOT NULL
             ON CONFLICT (id) DO NOTHING';
  END IF;
END $$;

-- 2. As funções ---------------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.definir_resultado_contato(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.registrar_contato_cliente(uuid, text, date, text, uuid, text, date, text);
-- o texto da S59, sem tirar nem pôr
CREATE OR REPLACE FUNCTION public.registrar_contato_cliente(
  p_cliente_id uuid, p_corretora text, p_data date DEFAULT NULL, p_nota text DEFAULT NULL,
  p_criado_por uuid DEFAULT NULL, p_criado_por_nome text DEFAULT NULL, p_proximo date DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE v_data date := COALESCE(p_data, public.brasil_hoje()); n integer;
BEGIN
  IF NOT public.acesso_ok() THEN RAISE EXCEPTION 'não autorizado'; END IF;
  IF NULLIF(trim(p_corretora), '') IS NULL THEN RAISE EXCEPTION 'corretora não informada'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.clientes WHERE id = p_cliente_id) THEN RAISE EXCEPTION 'cliente não encontrado'; END IF;
  IF v_data > public.brasil_hoje() THEN RAISE EXCEPTION 'a data do contato não pode ser futura'; END IF;
  IF p_proximo IS NOT NULL AND p_proximo <= v_data THEN RAISE EXCEPTION 'o próximo contato tem de ser depois deste'; END IF;
  INSERT INTO public.cliente_contatos (cliente_id, corretora, data, nota, criado_por, criado_por_nome)
  VALUES (p_cliente_id, p_corretora, v_data, NULLIF(trim(p_nota), ''), p_criado_por, NULLIF(trim(p_criado_por_nome), ''));
  IF p_proximo IS NOT NULL THEN
    -- a ficha manual da corretora pode não existir ainda (cliente só com conta): cria só com o retorno
    INSERT INTO public.cliente_corretora (cliente_id, corretora, proximo_contato, updated_at)
    VALUES (p_cliente_id, p_corretora, p_proximo, now())
    ON CONFLICT (cliente_id, corretora) DO UPDATE SET proximo_contato = EXCLUDED.proximo_contato, updated_at = now();
  ELSE
    UPDATE public.cliente_corretora SET proximo_contato = NULL, updated_at = now()
    WHERE cliente_id = p_cliente_id AND corretora = p_corretora AND proximo_contato IS NOT NULL AND proximo_contato <= v_data;
  END IF;
  SELECT COUNT(*)::integer INTO n FROM public.cliente_contatos WHERE cliente_id = p_cliente_id AND corretora = p_corretora;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.registrar_contato_cliente(uuid, text, date, text, uuid, text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_contato_cliente(uuid, text, date, text, uuid, text, date) TO authenticated, service_role;

-- 3. As colunas (as duas regras da lista saem junto com elas) -----------------------------------------
ALTER TABLE public.cliente_contatos DROP CONSTRAINT IF EXISTS cliente_contatos_resultado_data;
ALTER TABLE public.cliente_contatos DROP CONSTRAINT IF EXISTS cliente_contatos_resultado_lista;
ALTER TABLE public.cliente_contatos DROP COLUMN IF EXISTS resultado_em;
ALTER TABLE public.cliente_contatos DROP COLUMN IF EXISTS resultado;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só). Tem de vir colunas = 0, registrar = 1 com parametros = 7 e definir = 0;
-- guardados = quantos resultados estão na cópia.
SELECT
  (SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'cliente_contatos' AND column_name IN ('resultado', 'resultado_em')) AS colunas,
  (SELECT COUNT(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'registrar_contato_cliente') AS registrar,
  (SELECT MAX(p.pronargs) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'registrar_contato_cliente') AS parametros,
  (SELECT COUNT(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'definir_resultado_contato') AS definir,
  (SELECT COUNT(*) FROM public.cliente_contatos_resultado_s69) AS guardados;
