-- ============================================================================
-- S73 (desfazer) · Tira do banco a fila do dia e o resultado "Respondeu"
-- Pode rodar mais de uma vez. Desfaz por inteiro o supabase-s73-fila-do-dia.sql.
--
-- O que este script faz, nesta ordem:
--   1. Guarda os contatos com resultado "respondeu" numa tabela de cópia (cliente_contatos_respondeu_s73):
--      id do contato e o dia em que o resultado foi informado. Depois tira o resultado desses contatos (eles
--      ficam como "não informado"), porque a lista de antes não tem esse código. Se a cópia já existir,
--      acrescenta só o que ainda não está nela.
--   2. Devolve a lista de resultados e as duas funções de contato (registrar_contato_cliente e
--      definir_resultado_contato) ao texto da S69: os sete códigos de antes, com as mesmas permissões.
--   3. Apaga a função montar_fila_do_dia e as duas tabelas da fila (ativacao_fila_itens e
--      ativacao_fila_dia). O histórico de quem esteve na fila de cada dia se perde; os contatos e os
--      resultados registrados pelos botões da fila ficam em cliente_contatos.
--
-- O que NÃO muda: nenhum contato é apagado; a data, a hora, a nota, quem registrou e os outros resultados
-- ficam como estão. O retorno combinado (S59), o Perdido (S63), as etapas (S70), as comissões, a receita e
-- o risco não são tocados.
-- Depois deste script a página Ativação volta a abrir em Para chamar, sem as abas Fila do dia e Retornos
-- agendados, e mostra o aviso de que a S73 não rodou. A cópia fica no banco até alguém apagar:
--   DROP TABLE public.cliente_contatos_respondeu_s73;
-- Rodar a S73 de novo depois recria a fila vazia; os "respondeu" guardados na cópia não voltam sozinhos.
-- ============================================================================

-- 1. Cópia dos "respondeu" ----------------------------------------------------------------------------
-- Tabela nova: segurança por linha ligada e acesso só pelo servidor do aplicativo, como na S63.
CREATE TABLE IF NOT EXISTS public.cliente_contatos_respondeu_s73 (
  id uuid PRIMARY KEY,                   -- o id do contato (cliente_contatos.id)
  resultado_em date,
  guardado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cliente_contatos_respondeu_s73 ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cliente_contatos_respondeu_s73 TO service_role;
REVOKE ALL ON public.cliente_contatos_respondeu_s73 FROM anon, authenticated;

INSERT INTO public.cliente_contatos_respondeu_s73 (id, resultado_em)
SELECT id, resultado_em FROM public.cliente_contatos WHERE resultado = 'respondeu'
ON CONFLICT (id) DO NOTHING;
UPDATE public.cliente_contatos SET resultado = NULL, resultado_em = NULL WHERE resultado = 'respondeu';

-- 2. A lista e as funções de contato como na S69 ------------------------------------------------------
ALTER TABLE public.cliente_contatos DROP CONSTRAINT IF EXISTS cliente_contatos_resultado_lista;
ALTER TABLE public.cliente_contatos ADD CONSTRAINT cliente_contatos_resultado_lista
  CHECK (resultado IS NULL OR resultado IN ('sem_resposta', 'vai_operar', 'duvida', 'sem_margem', 'prejuizo', 'nao_quer', 'numero_incorreto'));

-- o texto da S69, sem tirar nem pôr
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

REVOKE ALL ON FUNCTION public.registrar_contato_cliente(uuid, text, date, text, uuid, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_contato_cliente(uuid, text, date, text, uuid, text, date, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.definir_resultado_contato(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.definir_resultado_contato(uuid, uuid, text, text) TO service_role;

-- 3. A fila do dia ------------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.montar_fila_do_dia(text, text, text, jsonb, uuid, text);
DROP TABLE IF EXISTS public.ativacao_fila_itens;
DROP TABLE IF EXISTS public.ativacao_fila_dia;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só). Tem de vir tabelas = 0, montar = 0, registrar = 1 com parametros = 8 e
-- respondeu = false; guardados = quantos "respondeu" estão na cópia.
SELECT
  (SELECT COUNT(*) FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN ('ativacao_fila_dia', 'ativacao_fila_itens')) AS tabelas,
  (SELECT COUNT(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'montar_fila_do_dia') AS montar,
  (SELECT COUNT(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'registrar_contato_cliente') AS registrar,
  (SELECT MAX(p.pronargs) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'registrar_contato_cliente') AS parametros,
  (SELECT pg_get_constraintdef(oid) LIKE '%respondeu%' FROM pg_constraint
    WHERE conrelid = 'public.cliente_contatos'::regclass AND conname = 'cliente_contatos_resultado_lista') AS respondeu,
  (SELECT COUNT(*) FROM public.cliente_contatos_respondeu_s73) AS guardados;
