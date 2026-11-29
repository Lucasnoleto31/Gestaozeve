-- ============================================================================
-- S69 · Ativação: resultado do contato com o cliente
-- Pode rodar mais de uma vez. Roda em segundos. Rodar depois da S52 (cliente_contatos) e da S59 (retorno
-- combinado). NÃO depende das S65 a S68 e não mexe em nada delas.
-- Depois desta, NÃO rode de novo a S52 nem a S59: elas recriam a função de registrar contato sem o
-- resultado (a S52, com 6 parâmetros; a S59, com 7) e a API ficaria com duas funções do mesmo nome. Se
-- isso acontecer, o aplicativo avisa ao registrar um contato; rodar esta S69 inteira de novo conserta.
--
-- Lucas, 29/11/2026: "Ao registrar contato, um campo opcional 'Resultado' com lista fechada: Sem resposta ·
-- Respondeu, vai operar · Dúvida ou problema na plataforma ou no robô · Sem margem agora · Parou por
-- prejuízo · Não quer operar · Número incorreto. Começa em 'não informado'; o registro com um clique
-- continua funcionando."
--
-- O que este script faz:
--   1. cliente_contatos ganha duas colunas: resultado (um código curto da lista acima, ou vazio = não
--      informado) e resultado_em (o dia em que o resultado foi informado). Os contatos que já existem
--      ficam como estão: sem resultado.
--   2. registrar_contato_cliente ganha p_resultado no fim. Sem ele, registra exatamente como antes. As
--      assinaturas antigas (6 e 7 parâmetros) saem, para a API não ficar com duas candidatas. As permissões
--      são as mesmas da S59 (quem está logado e o servidor).
--   3. definir_resultado_contato: informa, muda ou tira o resultado de um contato já registrado (a resposta
--      do cliente costuma chegar horas depois do registro). Só o servidor do aplicativo chama, e só altera o
--      contato se ele for do cliente e da corretora informados.
--
-- O que NÃO muda: contatos de lead (lead_contatos, registrar_contato_lead), a contagem de contatos da
-- rodada, o retorno combinado (S59), comissões, receita e risco. Nenhum contato é apagado nem alterado.
-- Sem este script o aplicativo continua funcionando: o campo Resultado não aparece e os contatos são
-- registrados como antes.
-- Para desfazer: supabase-s69-resultado-do-contato-desfazer.sql.
-- ============================================================================

-- 1. Colunas ------------------------------------------------------------------------------------------
ALTER TABLE public.cliente_contatos ADD COLUMN IF NOT EXISTS resultado text;
ALTER TABLE public.cliente_contatos ADD COLUMN IF NOT EXISTS resultado_em date;

-- A lista fechada (os mesmos códigos de src/lib/gestao/origens.ts) e a regra "a data só existe com o resultado"
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cliente_contatos_resultado_lista' AND conrelid = 'public.cliente_contatos'::regclass) THEN
    ALTER TABLE public.cliente_contatos ADD CONSTRAINT cliente_contatos_resultado_lista
      CHECK (resultado IS NULL OR resultado IN ('sem_resposta', 'vai_operar', 'duvida', 'sem_margem', 'prejuizo', 'nao_quer', 'numero_incorreto'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cliente_contatos_resultado_data' AND conrelid = 'public.cliente_contatos'::regclass) THEN
    ALTER TABLE public.cliente_contatos ADD CONSTRAINT cliente_contatos_resultado_data
      CHECK ((resultado IS NULL) = (resultado_em IS NULL));
  END IF;
END $$;

-- 2. Registrar contato com o resultado ----------------------------------------------------------------
-- O corpo é o da S59 (data, nota, retorno combinado) com o resultado a mais. Registrado junto com o
-- contato, o resultado vale no dia do contato; informado depois (função 3), no dia em que foi informado.
DROP FUNCTION IF EXISTS public.registrar_contato_cliente(uuid, text, date, text, uuid, text);
DROP FUNCTION IF EXISTS public.registrar_contato_cliente(uuid, text, date, text, uuid, text, date);
CREATE OR REPLACE FUNCTION public.registrar_contato_cliente(
  p_cliente_id uuid, p_corretora text, p_data date DEFAULT NULL, p_nota text DEFAULT NULL,
  p_criado_por uuid DEFAULT NULL, p_criado_por_nome text DEFAULT NULL, p_proximo date DEFAULT NULL, p_resultado text DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_data date := COALESCE(p_data, public.brasil_hoje());
  v_resultado text := NULLIF(trim(p_resultado), '');
  n integer;
BEGIN
  IF NOT public.acesso_ok() THEN RAISE EXCEPTION 'não autorizado'; END IF;
  IF NULLIF(trim(p_corretora), '') IS NULL THEN RAISE EXCEPTION 'corretora não informada'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.clientes WHERE id = p_cliente_id) THEN RAISE EXCEPTION 'cliente não encontrado'; END IF;
  IF v_data > public.brasil_hoje() THEN RAISE EXCEPTION 'a data do contato não pode ser futura'; END IF;
  IF p_proximo IS NOT NULL AND p_proximo <= v_data THEN RAISE EXCEPTION 'o próximo contato tem de ser depois deste'; END IF;
  IF v_resultado IS NOT NULL AND v_resultado NOT IN ('sem_resposta', 'vai_operar', 'duvida', 'sem_margem', 'prejuizo', 'nao_quer', 'numero_incorreto') THEN
    RAISE EXCEPTION 'resultado do contato desconhecido';
  END IF;
  INSERT INTO public.cliente_contatos (cliente_id, corretora, data, nota, criado_por, criado_por_nome, resultado, resultado_em)
  VALUES (p_cliente_id, p_corretora, v_data, NULLIF(trim(p_nota), ''), p_criado_por, NULLIF(trim(p_criado_por_nome), ''),
          v_resultado, CASE WHEN v_resultado IS NOT NULL THEN v_data END);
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

-- 3. Informar o resultado depois ----------------------------------------------------------------------
-- p_resultado vazio tira o resultado (volta a "não informado"). Só altera o contato que é do cliente e da
-- corretora informados: quem tem acesso a uma corretora não mexe em contato da outra pelo id. Informar de
-- novo o mesmo resultado não muda nada: o dia em que ele foi informado continua sendo o da primeira vez.
CREATE OR REPLACE FUNCTION public.definir_resultado_contato(p_id uuid, p_cliente_id uuid, p_corretora text, p_resultado text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_resultado text := NULLIF(trim(p_resultado), '');
  v_atual text;
BEGIN
  IF NOT public.acesso_ok() THEN RAISE EXCEPTION 'não autorizado'; END IF;
  IF v_resultado IS NOT NULL AND v_resultado NOT IN ('sem_resposta', 'vai_operar', 'duvida', 'sem_margem', 'prejuizo', 'nao_quer', 'numero_incorreto') THEN
    RAISE EXCEPTION 'resultado do contato desconhecido';
  END IF;
  SELECT c.resultado INTO v_atual
  FROM public.cliente_contatos c
  WHERE c.id = p_id AND c.cliente_id = p_cliente_id AND c.corretora = p_corretora
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'contato não encontrado neste cliente e nesta corretora'; END IF;
  IF v_atual IS NOT DISTINCT FROM v_resultado THEN RETURN; END IF;
  UPDATE public.cliente_contatos
  SET resultado = v_resultado, resultado_em = CASE WHEN v_resultado IS NOT NULL THEN public.brasil_hoje() END
  WHERE id = p_id;
END;
$$;

-- 4. Permissões e recarga do esquema da API -----------------------------------------------------------
-- registrar_contato_cliente: as da S59 (quem está logado e o servidor). definir_resultado_contato: só o
-- servidor do aplicativo.
REVOKE ALL ON FUNCTION public.registrar_contato_cliente(uuid, text, date, text, uuid, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_contato_cliente(uuid, text, date, text, uuid, text, date, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.definir_resultado_contato(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.definir_resultado_contato(uuid, uuid, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só, que é o que o SQL Editor mostra). Tem de vir colunas = 2, regras = 2,
-- registrar = 1 (uma função só com esse nome) com parametros = 8, e definir = 1. Na primeira vez,
-- com_resultado = 0.
SELECT
  (SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'cliente_contatos' AND column_name IN ('resultado', 'resultado_em')) AS colunas,
  (SELECT COUNT(*) FROM pg_constraint
    WHERE conrelid = 'public.cliente_contatos'::regclass AND conname IN ('cliente_contatos_resultado_lista', 'cliente_contatos_resultado_data')) AS regras,
  (SELECT COUNT(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'registrar_contato_cliente') AS registrar,
  (SELECT MAX(p.pronargs) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'registrar_contato_cliente') AS parametros,
  (SELECT COUNT(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'definir_resultado_contato') AS definir,
  (SELECT COUNT(*) FROM public.cliente_contatos WHERE resultado IS NOT NULL) AS com_resultado;
