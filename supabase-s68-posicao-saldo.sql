-- ============================================================================
-- S68 · Posição e saldo em conta por dia (BTG): Importar › "Posição e saldo do BTG", Clientes › Carteira e
-- a aba Carteira da ficha
-- Pode rodar mais de uma vez. Roda em segundos. Rodar DEPOIS da S65 (ela libera o tipo de importação 'carteira').
-- Não depende da S66 nem da S67.
--
-- Lucas, 27/11/2026, sobre as planilhas que o BTG manda (Base BTG, PL Total e Saldo em CC (D 0)): "vamos procurar
-- oportunidades para quem está com o saldo na corretora, e queremos ver essa evolução diaria se o saldo está
-- aumentando ou diminuindo da nossa base." Plano aprovado em 27/11/2026 ("pode fazer"): cada envio vira a foto
-- do dia escolhido; subir o mesmo dia de novo troca a foto daquele dia; só conta e valores vão para o banco (o
-- nome que vem nas planilhas não é gravado). Regras da especificação: "Carteira é dado sensível: mesmas
-- permissões da ficha"; entra no Histórico e dá para desfazer.
--
-- O que este script faz:
--   1. Trava: para logo no começo se a S65 ainda não rodou.
--   2. carteira_valores: um valor por corretora, dia, conta e classe. Classes:
--      - saldo: o saldo em conta do dia (Saldo em CC D0; o arquivo só lista quem tem saldo, então quem não está
--        nele tem saldo zero naquele dia);
--      - pl: o patrimônio total da conta (PL Total, da Base BTG ou do arquivo PL Total);
--      - conta_corrente, fundos, renda_fixa, renda_variavel, previdencia, derivativos, transito e cripto: o
--        patrimônio por classe (Base BTG). O que o PL tiver além da soma das classes aparece como "Outros" na tela.
--      A conta fica só com os dígitos e sem os zeros à esquerda (o cadastro guarda das duas formas).
--      Cada valor aponta para a importação que o trouxe: o Desfazer apaga a importação e os valores saem junto.
--   3. carteira_conta_cliente: a conta de cada cliente, comparada sem os zeros à esquerda (como no passo 2b de
--      vincular_lotes). A ligação com o cliente é feita na hora da leitura: conta cadastrada depois já aparece.
--   4. importar_carteira: grava a foto de um dia. Apaga antes o que havia naquele dia para as classes que os
--      arquivos trazem (o mesmo dia subido de novo troca a foto, sem duplicar) e tira do Histórico as importações
--      de posição daquele dia que ficaram sem nenhum valor.
--   5. Leituras para as telas: carteira_por_dia (a base inteira, dia a dia), carteira_clientes (por cliente, o
--      último dia e o anterior de cada classe), carteira_do_cliente (a ficha) e carteira_sem_cliente (contas das
--      planilhas que não estão no cadastro, para vincular).
--   6. Permissões: a tabela e as funções só são lidas e gravadas pelo servidor do aplicativo (service_role); a
--      tela confere quem pode ver a corretora, como na ficha.
--
-- O que NÃO muda: nenhuma tabela ou função de hoje (lotes, receita, status, Ativação, comissões, Painel).
-- Sem este script o aplicativo continua funcionando: a importação da posição avisa que falta a S68 e as telas
-- ficam como hoje.
-- Para desfazer este script: supabase-s68-posicao-saldo-desfazer.sql.
-- ============================================================================

-- 1. Trava: a S65 tem de estar aplicada (o CHECK de importacoes.tipo com 'carteira') ------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.importacoes'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%carteira%'
  ) THEN
    RAISE EXCEPTION 'Rode antes a S65 (supabase-s65-bovespa-consorcio-seguro.sql): é ela que libera o tipo de importação "carteira"';
  END IF;
END $$;

-- 2. Valores por dia, conta e classe ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.carteira_valores (
  corretora text NOT NULL,
  data date NOT NULL,                    -- dia da posição (os arquivos não trazem: quem importa escolhe)
  conta text NOT NULL,                   -- só dígitos, sem os zeros à esquerda
  classe text NOT NULL CHECK (classe IN ('saldo', 'pl', 'conta_corrente', 'fundos', 'renda_fixa', 'renda_variavel',
                                         'previdencia', 'derivativos', 'transito', 'cripto')),
  valor numeric(16,2) NOT NULL,          -- em R$; pode ser negativo (conta devedora)
  importacao_id uuid NOT NULL REFERENCES public.importacoes (id) ON DELETE CASCADE,
  PRIMARY KEY (corretora, data, conta, classe)
);
CREATE INDEX IF NOT EXISTS carteira_valores_classe_dia_idx ON public.carteira_valores (corretora, classe, data);
CREATE INDEX IF NOT EXISTS carteira_valores_conta_idx ON public.carteira_valores (corretora, conta, classe, data);
CREATE INDEX IF NOT EXISTS carteira_valores_importacao_idx ON public.carteira_valores (importacao_id);
ALTER TABLE public.carteira_valores ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.carteira_valores TO service_role;
REVOKE ALL ON public.carteira_valores FROM anon, authenticated;

-- 3. A conta de cada cliente, sem os zeros à esquerda ----------------------------------------------------
-- Se a mesma conta estiver cadastrada com e sem os zeros, vale a que tem cliente (e a principal).
CREATE OR REPLACE FUNCTION public.carteira_conta_cliente(p_corretora text)
RETURNS TABLE(conta text, cliente_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT DISTINCT ON (k.conta) k.conta, k.cliente_id
  FROM (
    SELECT ltrim(regexp_replace(c.conta, '\D', '', 'g'), '0') AS conta, c.cliente_id, c.principal, c.id
    FROM public.contas c
    WHERE public.acesso_ok() AND c.corretora = p_corretora AND c.conta IS NOT NULL
  ) k
  WHERE k.conta <> ''
  ORDER BY k.conta, (k.cliente_id IS NULL), k.principal DESC NULLS LAST, k.id
$$;

-- 4. Gravar a foto de um dia ------------------------------------------------------------------------------
-- p_classes: as classes que os arquivos trazem (o Saldo D0 traz 'saldo'; a Base, o PL e as 8 classes). O que
-- havia naquele dia nessas classes sai antes, mesmo a conta que não veio desta vez (no Saldo D0, quem não está
-- no arquivo não tem saldo). Mesma conta duas vezes no envio: os valores somam.
CREATE OR REPLACE FUNCTION public.importar_carteira(p_corretora text, p_importacao_id uuid, p_data date, p_classes text[], p_linhas jsonb)
RETURNS TABLE(gravados integer, substituidos integer, contas integer, sem_cliente integer, importacoes_vazias integer)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE v_grav integer; v_subst integer; v_contas integer; v_sem integer; v_vazias integer;
BEGIN
  IF NOT public.acesso_ok() THEN RAISE EXCEPTION 'não autorizado'; END IF;
  IF p_data IS NULL THEN RAISE EXCEPTION 'falta o dia da posição'; END IF;
  IF p_classes IS NULL OR cardinality(p_classes) = 0
     OR NOT (p_classes <@ ARRAY['saldo', 'pl', 'conta_corrente', 'fundos', 'renda_fixa', 'renda_variavel', 'previdencia', 'derivativos', 'transito', 'cripto']::text[]) THEN
    RAISE EXCEPTION 'classe de posição desconhecida';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.importacoes i WHERE i.id = p_importacao_id AND i.corretora = p_corretora AND i.tipo = 'carteira') THEN
    RAISE EXCEPTION 'importação de posição não encontrada nesta corretora';
  END IF;
  -- duas gravações do mesmo dia ao mesmo tempo não se misturam
  PERFORM pg_advisory_xact_lock(hashtext('carteira:' || p_corretora || ':' || p_data::text));

  DELETE FROM public.carteira_valores v
   WHERE v.corretora = p_corretora AND v.data = p_data AND v.classe = ANY (p_classes);
  GET DIAGNOSTICS v_subst = ROW_COUNT;

  INSERT INTO public.carteira_valores (corretora, data, conta, classe, valor, importacao_id)
  SELECT p_corretora, p_data, x.conta, x.classe, ROUND(SUM(x.valor), 2), p_importacao_id
  FROM (
    SELECT ltrim(regexp_replace(COALESCE(r.conta, ''), '\D', '', 'g'), '0') AS conta, r.classe, r.valor
    FROM jsonb_to_recordset(p_linhas) AS r(conta text, classe text, valor numeric)
  ) x
  WHERE x.conta <> '' AND x.classe = ANY (p_classes) AND x.valor IS NOT NULL
  GROUP BY x.conta, x.classe;
  GET DIAGNOSTICS v_grav = ROW_COUNT;

  -- o mesmo dia subido de novo: a importação antiga daquele dia que ficou sem nenhum valor sai do Histórico
  DELETE FROM public.importacoes i
   WHERE i.corretora = p_corretora AND i.tipo = 'carteira' AND i.id <> p_importacao_id AND i.data_min = p_data
     AND NOT EXISTS (SELECT 1 FROM public.carteira_valores v WHERE v.importacao_id = i.id);
  GET DIAGNOSTICS v_vazias = ROW_COUNT;

  SELECT COUNT(DISTINCT v.conta)::integer, (COUNT(DISTINCT v.conta) FILTER (WHERE cc.cliente_id IS NULL))::integer
    INTO v_contas, v_sem
    FROM public.carteira_valores v
    LEFT JOIN public.carteira_conta_cliente(p_corretora) cc ON cc.conta = v.conta
   WHERE v.importacao_id = p_importacao_id;

  RETURN QUERY SELECT v_grav, v_subst, v_contas, v_sem, v_vazias;
END;
$$;

-- 5a. A base inteira, dia a dia: total, contas, contas no positivo e no negativo, e o que é de conta sem cliente
CREATE OR REPLACE FUNCTION public.carteira_por_dia(p_corretora text, p_inicio date DEFAULT NULL, p_fim date DEFAULT NULL)
RETURNS TABLE(data date, classe text, valor numeric, contas integer, positivos integer, valor_positivo numeric,
              negativos integer, sem_cliente integer, valor_sem_cliente numeric)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH cc AS MATERIALIZED (SELECT * FROM public.carteira_conta_cliente(p_corretora))
  SELECT v.data, v.classe, ROUND(SUM(v.valor), 2), COUNT(*)::integer,
         (COUNT(*) FILTER (WHERE v.valor > 0))::integer, ROUND(COALESCE(SUM(v.valor) FILTER (WHERE v.valor > 0), 0), 2),
         (COUNT(*) FILTER (WHERE v.valor < 0))::integer,
         (COUNT(*) FILTER (WHERE cc.cliente_id IS NULL))::integer, ROUND(COALESCE(SUM(v.valor) FILTER (WHERE cc.cliente_id IS NULL), 0), 2)
  FROM public.carteira_valores v
  LEFT JOIN cc ON cc.conta = v.conta
  WHERE public.acesso_ok() AND v.corretora = p_corretora
    AND (p_inicio IS NULL OR v.data >= p_inicio) AND (p_fim IS NULL OR v.data <= p_fim)
  GROUP BY v.data, v.classe
  ORDER BY v.data, v.classe
$$;

-- 5b. Por cliente: em cada classe, o último dia com dado até p_ate e o dia anterior a ele (quem não está no dia
-- tem zero: no Saldo D0, sem saldo). Só clientes com alguma conta nos dois dias.
CREATE OR REPLACE FUNCTION public.carteira_clientes(p_corretora text, p_ate date DEFAULT NULL)
RETURNS TABLE(cliente_id uuid, classe text, data date, valor numeric, data_anterior date, valor_anterior numeric)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH dias AS MATERIALIZED (
    SELECT d.classe, d.data, d.ordem
    FROM (
      SELECT x.classe, x.data, row_number() OVER (PARTITION BY x.classe ORDER BY x.data DESC) AS ordem
      FROM (SELECT DISTINCT v.classe, v.data FROM public.carteira_valores v
            WHERE v.corretora = p_corretora AND (p_ate IS NULL OR v.data <= p_ate)) x
    ) d
    WHERE d.ordem <= 2 AND public.acesso_ok()
  ),
  cc AS MATERIALIZED (SELECT * FROM public.carteira_conta_cliente(p_corretora) WHERE cliente_id IS NOT NULL),
  x AS (
    SELECT cc.cliente_id, v.classe, d.ordem, SUM(v.valor) AS valor
    FROM public.carteira_valores v
    JOIN dias d ON d.classe = v.classe AND d.data = v.data
    JOIN cc ON cc.conta = v.conta
    WHERE v.corretora = p_corretora
    GROUP BY 1, 2, 3
  )
  SELECT x.cliente_id, x.classe, d1.data,
         ROUND(COALESCE(SUM(x.valor) FILTER (WHERE x.ordem = 1), 0), 2),
         d2.data,
         CASE WHEN d2.data IS NULL THEN NULL ELSE ROUND(COALESCE(SUM(x.valor) FILTER (WHERE x.ordem = 2), 0), 2) END
  FROM x
  JOIN dias d1 ON d1.classe = x.classe AND d1.ordem = 1
  LEFT JOIN dias d2 ON d2.classe = x.classe AND d2.ordem = 2
  GROUP BY x.cliente_id, x.classe, d1.data, d2.data
  ORDER BY 1, 2
$$;

-- 5c. A ficha: os valores do cliente dia a dia. Saldo e PL vêm em todos os dias em que a corretora tem o dado
-- (zero quando o cliente não está no arquivo daquele dia); as outras classes, só onde há valor.
CREATE OR REPLACE FUNCTION public.carteira_do_cliente(p_corretora text, p_cliente_id uuid)
RETURNS TABLE(data date, classe text, valor numeric)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH minhas AS MATERIALIZED (
    SELECT cc.conta FROM public.carteira_conta_cliente(p_corretora) cc WHERE cc.cliente_id = p_cliente_id
  ),
  x AS MATERIALIZED (
    SELECT v.classe, v.data, SUM(v.valor) AS valor
    FROM public.carteira_valores v
    JOIN minhas m ON m.conta = v.conta
    WHERE v.corretora = p_corretora
    GROUP BY 1, 2
  ),
  dias AS (
    SELECT DISTINCT v.classe, v.data FROM public.carteira_valores v
    WHERE v.corretora = p_corretora AND v.classe IN ('saldo', 'pl')
  )
  SELECT y.data, y.classe, y.valor
  FROM (
    SELECT d.data, d.classe, ROUND(COALESCE(x.valor, 0), 2) AS valor
    FROM dias d LEFT JOIN x ON x.classe = d.classe AND x.data = d.data
    UNION ALL
    SELECT x.data, x.classe, ROUND(x.valor, 2) FROM x WHERE x.classe NOT IN ('saldo', 'pl')
  ) y
  WHERE public.acesso_ok() AND EXISTS (SELECT 1 FROM minhas)
  ORDER BY 1, 2
$$;

-- 5d. Contas das planilhas sem cliente no cadastro (no último dia de saldo e no último dia de PL), para vincular
CREATE OR REPLACE FUNCTION public.carteira_sem_cliente(p_corretora text)
RETURNS TABLE(conta text, saldo numeric, data_saldo date, pl numeric, data_pl date)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH ult AS MATERIALIZED (
    SELECT v.classe, MAX(v.data) AS data FROM public.carteira_valores v
    WHERE v.corretora = p_corretora AND v.classe IN ('saldo', 'pl')
    GROUP BY 1
  ),
  cc AS MATERIALIZED (SELECT * FROM public.carteira_conta_cliente(p_corretora))
  SELECT v.conta,
         MAX(v.valor) FILTER (WHERE v.classe = 'saldo'), MAX(v.data) FILTER (WHERE v.classe = 'saldo'),
         MAX(v.valor) FILTER (WHERE v.classe = 'pl'), MAX(v.data) FILTER (WHERE v.classe = 'pl')
  FROM public.carteira_valores v
  JOIN ult u ON u.classe = v.classe AND u.data = v.data
  LEFT JOIN cc ON cc.conta = v.conta
  WHERE public.acesso_ok() AND v.corretora = p_corretora AND cc.cliente_id IS NULL
  GROUP BY v.conta
  ORDER BY COALESCE(MAX(v.valor) FILTER (WHERE v.classe = 'saldo'), 0) DESC, COALESCE(MAX(v.valor) FILTER (WHERE v.classe = 'pl'), 0) DESC, v.conta
$$;

-- 6. Permissões: só o servidor do aplicativo ---------------------------------------------------------------
REVOKE ALL ON FUNCTION public.carteira_conta_cliente(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.carteira_conta_cliente(text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.carteira_conta_cliente(text) TO service_role;
REVOKE ALL ON FUNCTION public.importar_carteira(text, uuid, date, text[], jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.importar_carteira(text, uuid, date, text[], jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.importar_carteira(text, uuid, date, text[], jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.carteira_por_dia(text, date, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.carteira_por_dia(text, date, date) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.carteira_por_dia(text, date, date) TO service_role;
REVOKE ALL ON FUNCTION public.carteira_clientes(text, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.carteira_clientes(text, date) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.carteira_clientes(text, date) TO service_role;
REVOKE ALL ON FUNCTION public.carteira_do_cliente(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.carteira_do_cliente(text, uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.carteira_do_cliente(text, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.carteira_sem_cliente(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.carteira_sem_cliente(text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.carteira_sem_cliente(text) TO service_role;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só, que é o que o SQL Editor mostra). Tem de vir tabela = 1 e funcoes = 6; na primeira
-- vez, valores = 0 e importacoes_de_posicao = 0. contas_btg_ligadas = contas do cadastro do BTG com cliente.
SELECT
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'carteira_valores') AS tabela,
  (SELECT COUNT(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN ('carteira_conta_cliente', 'importar_carteira', 'carteira_por_dia', 'carteira_clientes',
                                                  'carteira_do_cliente', 'carteira_sem_cliente')) AS funcoes,
  (SELECT COUNT(*) FROM public.carteira_valores) AS valores,
  (SELECT COUNT(*) FROM public.importacoes WHERE tipo = 'carteira') AS importacoes_de_posicao,
  (SELECT COUNT(*) FROM public.carteira_conta_cliente('BTG') WHERE cliente_id IS NOT NULL) AS contas_btg_ligadas;
