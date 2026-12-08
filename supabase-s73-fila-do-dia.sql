-- ============================================================================
-- S73 · Ativação: fila do dia e o resultado "Respondeu"
-- Pode rodar mais de uma vez. Roda em segundos. Rodar depois da S63 (Perdido) e da S69 (resultado do
-- contato). NÃO depende das S65 a S68 nem da S72 e não mexe em nada delas.
-- Depois desta, NÃO rode de novo a S69: ela devolve a lista de resultados aos sete códigos de antes e o
-- botão "Respondeu" passa a dar erro. Se isso acontecer, rodar esta S73 inteira de novo conserta.
--
-- Pedido de 07/12/2026, aprovado em 08/12 ("Pode aplicar"): "A fila do dia tem sempre 10 clientes, nem
-- mais nem menos (se não tiver 10 elegíveis, mostra os que tiver). A lista do dia fica fixa depois de
-- montada: não muda ao longo do dia nem quando ela marca um resultado." E, em cada cliente, os botões
-- "Chamou e não respondeu", "Respondeu" e "Sem interesse / número errado".
--
-- O que este script faz:
--   1. ativacao_fila_dia e ativacao_fila_itens: a fila de cada pessoa, em cada corretora e em cada dia (até
--      10 clientes, na ordem). O aplicativo monta a fila na primeira vez que a página abre no dia; depois
--      disso ela não muda mais naquele dia.
--   2. montar_fila_do_dia: devolve a fila de hoje da pessoa. Se ela ainda não existe, grava a que o
--      aplicativo mandou: os 10 primeiros, tirando quem já está na fila de outra pessoa hoje na mesma
--      corretora. Duas aberturas ao mesmo tempo dão a mesma fila (a segunda espera a primeira e recebe a
--      fila gravada). Lista vazia não grava nada: a fila é montada quando houver alguém para chamar.
--   3. O resultado do contato ganha o código "respondeu" (Respondeu), além dos sete da S69: a regra da lista
--      e as duas funções de contato (registrar_contato_cliente e definir_resultado_contato) aceitam o código
--      novo. O corpo das duas funções é o da S69, sem tirar nem pôr; só a lista ganhou um código.
--
-- O que NÃO muda: os contatos já registrados, o retorno combinado (S59), o Perdido (S63), as etapas (S70),
-- os primeiros giros (S71), comissões, receita e risco. Nenhum contato é apagado nem alterado.
-- Sem este script o aplicativo continua funcionando como antes: a página Ativação abre em Para chamar, sem
-- as abas Fila do dia e Retornos agendados, e mostra o aviso de que a S73 ainda não rodou.
-- Para desfazer: supabase-s73-fila-do-dia-desfazer.sql.
-- ============================================================================

-- 1. A fila do dia ------------------------------------------------------------------------------------
-- Uma linha por pessoa, corretora e dia ...
CREATE TABLE IF NOT EXISTS public.ativacao_fila_dia (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  corretora text NOT NULL,
  dia date NOT NULL,                     -- o dia (de Brasília) da fila
  pessoa text NOT NULL,                  -- o nome do campo Ativação sem acento, caixa nem espaço sobrando (a comparação do filtro da página)
  nome text,                             -- o nome como aparece no seletor da página
  montada_em timestamptz NOT NULL DEFAULT now(),
  montada_por uuid,                      -- quem abriu a página quando a fila foi montada
  montada_por_nome text,
  UNIQUE (corretora, dia, pessoa)
);
-- ... e os clientes de cada fila, na ordem. Um cliente fica numa fila só por dia em cada corretora.
CREATE TABLE IF NOT EXISTS public.ativacao_fila_itens (
  fila_id uuid NOT NULL REFERENCES public.ativacao_fila_dia (id) ON DELETE CASCADE,
  posicao smallint NOT NULL CHECK (posicao BETWEEN 1 AND 10),
  cliente_id uuid NOT NULL REFERENCES public.clientes (id) ON DELETE CASCADE,
  corretora text NOT NULL,               -- a mesma da fila (repetida para a regra de um cliente por fila)
  dia date NOT NULL,                     -- o mesmo da fila
  motivo text NOT NULL CHECK (motivo IN ('retorno', 'novo')),   -- retorno vencido (hoje ou atrasado) ou cliente ainda sem contato
  tentativa smallint NOT NULL DEFAULT 1 CHECK (tentativa >= 1), -- a tentativa da cadência quando a fila foi montada
  chamar_em date,                        -- o dia em que ele devia ser chamado (vazio = ainda sem contato)
  PRIMARY KEY (fila_id, posicao),
  UNIQUE (corretora, dia, cliente_id)
);
CREATE INDEX IF NOT EXISTS ativacao_fila_itens_cliente_idx ON public.ativacao_fila_itens (cliente_id);

-- 2. Montar (ou só ler) a fila de hoje ----------------------------------------------------------------
-- p_itens: os candidatos já na ordem da fila, como o aplicativo calculou, cada um com cliente_id, motivo,
-- tentativa e chamar_em. Se a fila de hoje já existe, p_itens é ignorado e a fila gravada volta como está.
-- Devolve { dia, nome, montada_em, montada_por_nome, itens: [{ posicao, cliente_id, motivo, tentativa,
-- chamar_em }] }; sem fila (lista vazia e nada gravado ainda), montada_em vem vazio e itens = [].
CREATE OR REPLACE FUNCTION public.montar_fila_do_dia(
  p_corretora text, p_pessoa text, p_nome text DEFAULT NULL, p_itens jsonb DEFAULT '[]'::jsonb,
  p_montada_por uuid DEFAULT NULL, p_montada_por_nome text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dia date := public.brasil_hoje();
  v_corretora text := NULLIF(trim(p_corretora), '');
  v_pessoa text := NULLIF(lower(trim(p_pessoa)), '');
  v_fila public.ativacao_fila_dia%ROWTYPE;
BEGIN
  IF NOT public.acesso_ok() THEN RAISE EXCEPTION 'não autorizado'; END IF;
  IF v_corretora IS NULL THEN RAISE EXCEPTION 'corretora não informada'; END IF;
  IF v_pessoa IS NULL THEN RAISE EXCEPTION 'pessoa não informada'; END IF;
  IF p_itens IS NOT NULL AND jsonb_typeof(p_itens) <> 'array' THEN RAISE EXCEPTION 'lista da fila inválida'; END IF;
  -- uma montagem por vez em cada corretora e dia: quem chega depois espera e lê a fila já gravada, e a
  -- regra "um cliente numa fila só" vale entre as pessoas
  PERFORM pg_advisory_xact_lock(hashtext('ativacao_fila_dia'), hashtext(v_corretora || '|' || v_dia::text));
  SELECT * INTO v_fila FROM public.ativacao_fila_dia WHERE corretora = v_corretora AND dia = v_dia AND pessoa = v_pessoa;
  IF NOT FOUND THEN
    IF COALESCE(jsonb_array_length(p_itens), 0) = 0 THEN
      RETURN jsonb_build_object('dia', v_dia, 'nome', NULLIF(trim(p_nome), ''), 'montada_em', NULL, 'montada_por_nome', NULL, 'itens', '[]'::jsonb);
    END IF;
    INSERT INTO public.ativacao_fila_dia (corretora, dia, pessoa, nome, montada_por, montada_por_nome)
    VALUES (v_corretora, v_dia, v_pessoa, NULLIF(trim(p_nome), ''), p_montada_por, NULLIF(trim(p_montada_por_nome), ''))
    RETURNING * INTO v_fila;
    INSERT INTO public.ativacao_fila_itens (fila_id, posicao, cliente_id, corretora, dia, motivo, tentativa, chamar_em)
    SELECT v_fila.id, (row_number() OVER (ORDER BY e.ord))::smallint, e.cliente_id, v_corretora, v_dia, e.motivo, e.tentativa, e.chamar_em
    FROM (
      -- o mesmo cliente duas vezes na lista vale uma vez, na primeira posição
      SELECT DISTINCT ON (x.cliente_id) x.*
      FROM (
        SELECT (t.item->>'cliente_id')::uuid AS cliente_id,
               CASE WHEN t.item->>'motivo' = 'retorno' THEN 'retorno' ELSE 'novo' END AS motivo,
               GREATEST(COALESCE((t.item->>'tentativa')::int, 1), 1)::smallint AS tentativa,
               NULLIF(t.item->>'chamar_em', '')::date AS chamar_em,
               t.ord
        FROM jsonb_array_elements(p_itens) WITH ORDINALITY AS t(item, ord)
      ) x
      WHERE x.cliente_id IS NOT NULL
      ORDER BY x.cliente_id, x.ord
    ) e
    WHERE EXISTS (SELECT 1 FROM public.clientes c WHERE c.id = e.cliente_id)
      AND NOT EXISTS (SELECT 1 FROM public.ativacao_fila_itens i WHERE i.corretora = v_corretora AND i.dia = v_dia AND i.cliente_id = e.cliente_id)
    ORDER BY e.ord
    LIMIT 10;
  END IF;
  RETURN jsonb_build_object(
    'dia', v_fila.dia, 'nome', v_fila.nome, 'montada_em', v_fila.montada_em, 'montada_por_nome', v_fila.montada_por_nome,
    'itens', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('posicao', i.posicao, 'cliente_id', i.cliente_id, 'motivo', i.motivo, 'tentativa', i.tentativa, 'chamar_em', i.chamar_em) ORDER BY i.posicao)
      FROM public.ativacao_fila_itens i WHERE i.fila_id = v_fila.id), '[]'::jsonb));
END;
$$;

-- 3. O código "respondeu" na lista de resultados ------------------------------------------------------
-- Os mesmos códigos de src/lib/gestao/origens.ts. Os contatos que já existem continuam valendo (a lista só cresce).
ALTER TABLE public.cliente_contatos DROP CONSTRAINT IF EXISTS cliente_contatos_resultado_lista;
ALTER TABLE public.cliente_contatos ADD CONSTRAINT cliente_contatos_resultado_lista
  CHECK (resultado IS NULL OR resultado IN ('sem_resposta', 'respondeu', 'vai_operar', 'duvida', 'sem_margem', 'prejuizo', 'nao_quer', 'numero_incorreto'));

-- O texto da S69, com "respondeu" na lista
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
  IF v_resultado IS NOT NULL AND v_resultado NOT IN ('sem_resposta', 'respondeu', 'vai_operar', 'duvida', 'sem_margem', 'prejuizo', 'nao_quer', 'numero_incorreto') THEN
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
  IF v_resultado IS NOT NULL AND v_resultado NOT IN ('sem_resposta', 'respondeu', 'vai_operar', 'duvida', 'sem_margem', 'prejuizo', 'nao_quer', 'numero_incorreto') THEN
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
-- As duas tabelas novas e a função da fila: só o servidor do aplicativo (como ativacao_perdidos, S63).
-- As duas funções de contato: as mesmas da S69.
ALTER TABLE public.ativacao_fila_dia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ativacao_fila_itens ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ativacao_fila_dia TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ativacao_fila_itens TO service_role;
REVOKE ALL ON public.ativacao_fila_dia FROM anon, authenticated;
REVOKE ALL ON public.ativacao_fila_itens FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.montar_fila_do_dia(text, text, text, jsonb, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.montar_fila_do_dia(text, text, text, jsonb, uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.registrar_contato_cliente(uuid, text, date, text, uuid, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_contato_cliente(uuid, text, date, text, uuid, text, date, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.definir_resultado_contato(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.definir_resultado_contato(uuid, uuid, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só, que é o que o SQL Editor mostra). Tem de vir tabelas = 2, rls = 2, montar = 1,
-- registrar = 1 com parametros = 8, definir = 1 e respondeu = true. Na primeira vez, filas = 0.
SELECT
  (SELECT COUNT(*) FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN ('ativacao_fila_dia', 'ativacao_fila_itens')) AS tabelas,
  (SELECT COUNT(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname IN ('ativacao_fila_dia', 'ativacao_fila_itens') AND c.relrowsecurity) AS rls,
  (SELECT COUNT(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'montar_fila_do_dia') AS montar,
  (SELECT COUNT(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'registrar_contato_cliente') AS registrar,
  (SELECT MAX(p.pronargs) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'registrar_contato_cliente') AS parametros,
  (SELECT COUNT(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'definir_resultado_contato') AS definir,
  (SELECT pg_get_constraintdef(oid) LIKE '%respondeu%' FROM pg_constraint
    WHERE conrelid = 'public.cliente_contatos'::regclass AND conname = 'cliente_contatos_resultado_lista') AS respondeu,
  (SELECT COUNT(*) FROM public.ativacao_fila_dia) AS filas;
