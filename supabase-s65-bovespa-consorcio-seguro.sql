-- ============================================================================
-- S65 · Bovespa, consórcio e seguro, e a regra de futuro dos lotes
-- Pode rodar mais de uma vez. Roda em segundos.
--
-- Lucas, 27/11/2026 (pedido "Bovespa no sistema e aba Carteira na ficha do cliente"):
--   "Ação é volume financeiro em R$, não é lote. Guarde em tabela própria e nunca some em lotes [...]"
--   "Mesmo comportamento das outras importações: entra no Histórico, dá pra desfazer, subir o mesmo arquivo
--   de novo não duplica, e conta sem cliente vai pra lista de vincular."
--   "Consórcio e seguro não vêm de corretora: cadastro manual na própria aba (tipo, administradora ou
--   seguradora, valor da carta ou capital segurado, parcela ou prêmio, início e fim), com editar e excluir."
--   Consórcio e seguro aparecem nas fichas das duas corretoras; a regra da comissão é a de quem vendeu.
--   Sobre a regra de futuro: corrigir "para FII e BDR nunca virarem lote" ("sim").
--
-- O que este script faz:
--   1. eh_futuro(ativo, data): futuro = 3 letras + mês de vencimento + ano com 2 dígitos (com ou sem o "F"
--      do BTG: WINFZ26), e o ano tem de ser de vencimento: do ano do negócio − 1 até + 4. Pela forma,
--      MXRF11, HGLG11, KLBN11, BITH11 e BERK34 passavam como futuro; pelo ano, não passam mais até 2029
--      (em 2030 a janela alcança o final 34 dos BDRs: antes disso a regra precisa da lista de raízes de futuro).
--   2. recalcular_lotes: o texto da S60 com uma troca só, a regra de futuro pela eh_futuro. Hoje isso não
--      muda nenhuma linha (conferência no fim): no BTG os FIIs com esse formato entraram como posição, e a
--      Genial não separa ações (lotes_apenas_futuros = NAO).
--   3. importacoes.tipo passa a aceitar 'bovespa' e 'carteira'.
--   4. bovespa_negocios: os negócios em ações (Bovespa) por dia, conta e ativo, em R$, ligados à importação
--      (o Desfazer apaga junto). Nenhuma função de lotes, status, Ativação ou comissão lê esta tabela.
--      Com o código do assessor (assessor_norm, normalizado como lotes.assessor_norm), o ID do assessor e o
--      modo de cada negócio (30/11/2026, com os arquivos da Genial): a divisão com parceiros é pelo código do
--      assessor, como nos lotes da BMF, e o modo diz a leitura do dia (DMA ou MESA/ZERAGEM).
--   5. importar_bovespa, vincular_bovespa e bovespa_nao_cadastrados: gravar um bloco de linhas, ligar as
--      linhas ao cliente pela conta, pela conta com dígito, sem os zeros à esquerda, pelo ID_CLIENTE ou pelo
--      CPF (sem criar conta nova no cadastro), e a lista de contas sem cliente.
--   6. cliente_consorcios e cliente_seguros: o cadastro manual da aba Carteira da ficha.
--   7. unificar_clientes: o texto da S61 com um bloco a mais, para levar consórcios, seguros e negócios em
--      ações do cadastro removido para o mantido.
--   8. Permissões: as tabelas novas só são lidas e gravadas pelo servidor do aplicativo; as funções novas
--      só pelo servidor (service_role).
--
-- Sem este script o aplicativo continua funcionando como hoje: a importação de Bovespa e o cadastro de
-- consórcio e seguro avisam que a S65 ainda não rodou.
-- Para desfazer este script: supabase-s65-bovespa-consorcio-seguro-desfazer.sql.
-- ============================================================================

-- 1. Regra de futuro --------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.eh_futuro(p_ativo text, p_data date)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN x.m IS NULL THEN false
    WHEN p_data IS NULL THEN true
    ELSE (x.m[1])::int BETWEEN (EXTRACT(YEAR FROM p_data)::int % 100) - 1 AND (EXTRACT(YEAR FROM p_data)::int % 100) + 4
  END
  FROM (SELECT regexp_match(upper(trim(COALESCE(p_ativo, ''))), '^[A-Z]{3}F?[FGHJKMNQUVXZ]([0-9]{2})$') AS m) x
$$;
REVOKE ALL ON FUNCTION public.eh_futuro(text, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.eh_futuro(text, date) FROM anon;
GRANT EXECUTE ON FUNCTION public.eh_futuro(text, date) TO authenticated, service_role;

-- 2. recalcular_lotes (S60 + a regra de futuro nova, na linha marcada com S65) -------------------------
CREATE OR REPLACE FUNCTION public.recalcular_lotes(p_corretora text, p_importacao_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE n integer; v_modo text; v_modo_dt text; v_zeragem_padrao numeric; v_desde date; v_tem_faixas boolean;
        v_desde_migracao boolean; v_apenas_futuros boolean; v_tarifa_acoes numeric;
BEGIN
  IF NOT public.acesso_ok() THEN RAISE EXCEPTION 'não autorizado'; END IF;
  v_modo := upper(COALESCE(NULLIF(public.param(p_corretora, 'modo_zeragem'), ''), 'ZERAGEM'));
  v_modo_dt := upper(COALESCE(public.param(p_corretora, 'modo_daytrade'), ''));
  v_zeragem_padrao := COALESCE(NULLIF(public.param(p_corretora, 'zeragem_padrao'), '')::numeric, 0);
  v_tem_faixas := EXISTS (SELECT 1 FROM public.zeragem_faixas(p_corretora));
  v_desde := NULLIF(public.param(p_corretora, 'zeragem_faixas_desde'), '')::date;
  v_desde_migracao := upper(COALESCE(public.param(p_corretora, 'receita_desde_migracao'), 'NAO')) = 'SIM';
  v_apenas_futuros := upper(COALESCE(public.param(p_corretora, 'lotes_apenas_futuros'), 'NAO')) = 'SIM';
  v_tarifa_acoes := COALESCE(replace(NULLIF(public.param(p_corretora, 'tarifa_acoes_daytrade'), ''), ',', '.')::numeric, 0);
  -- a tabela regressiva depende do volume do mês inteiro (e do anterior): com ela ativa,
  -- uma importação parcial recalcula a corretora toda
  IF v_tem_faixas THEN p_importacao_id := NULL; END IF;

  WITH faixas AS MATERIALIZED (
    SELECT f.minimo, f.valor FROM public.zeragem_faixas(p_corretora) f
  ),
  migra AS MATERIALIZED (
    SELECT vc.cliente_id, vc.data_migracao FROM public.v_cliente_corretora vc WHERE vc.corretora = p_corretora
  ),
  -- classificação de cada linha: zeragem (MODO tem modo_zeragem), posição (não é day trade),
  -- ações (day trade fora de futuros), e se conta para a receita (a partir da migração)
  base AS MATERIALIZED (
    SELECT l2.id, l2.qtd, l2.data, l2.cliente_id, l2.conta, l2.nome_cliente,
           z.zer AS zeragem, z.pos AS posicao,
           -- S65: futuro pela eh_futuro (o ano do vencimento tira FII e BDR, como MXRF11 e BERK34)
           (NOT z.zer AND NOT z.pos AND v_apenas_futuros AND NOT public.eh_futuro(l2.ativo, l2.data)) AS acoes,
           NOT (v_desde_migracao AND mg.data_migracao IS NOT NULL AND l2.data < mg.data_migracao) AS conta_receita
    FROM public.lotes l2
    CROSS JOIN LATERAL (
      SELECT (position(v_modo IN upper(COALESCE(l2.modo, ''))) > 0) AS zer,
             (position(v_modo IN upper(COALESCE(l2.modo, ''))) = 0
              AND v_modo_dt <> '' AND position(v_modo_dt IN upper(COALESCE(l2.modo, ''))) = 0) AS pos
    ) z
    LEFT JOIN migra mg ON mg.cliente_id = l2.cliente_id
    WHERE l2.corretora = p_corretora AND (p_importacao_id IS NULL OR l2.importacao_id = p_importacao_id)
  ),
  -- volume mensal por cliente para a tabela regressiva (com faixas ativas, base cobre a corretora toda)
  vol AS MATERIALIZED (
    SELECT COALESCE(b.cliente_id::text, 'CONTA:' || b.conta, 'NOME:' || b.nome_cliente, '?') AS chave,
           date_trunc('month', b.data::timestamp)::date AS mes,
           SUM(CASE WHEN b.zeragem OR b.posicao OR b.acoes THEN 0 ELSE b.qtd END) AS operados
    FROM base b
    WHERE b.conta_receita
    GROUP BY 1, 2
  )
  UPDATE public.lotes l SET
    zeragem = b.zeragem,
    posicao = b.posicao,
    acoes = b.acoes,
    produto = public.produto_de(l.ativo),
    -- corretagem ajustada à mão vale sobre o cadastro; ações: corretagem fixa por operação;
    -- posição: nada, salvo ajuste manual
    tarifa = COALESCE(l2.tarifa_manual, CASE
      WHEN b.acoes THEN v_tarifa_acoes
      WHEN b.posicao THEN 0
      ELSE COALESCE(
        (SELECT t.corretagem FROM public.tarifas_cliente t
          WHERE t.corretora = l.corretora AND t.cliente_id = l.cliente_id AND t.vigencia <= l.data
          ORDER BY t.vigencia DESC LIMIT 1),
        a.corretagem, 0)
    END),
    -- S60: zeragem com ajuste manual usa o R$/contrato informado (0 = não paga)
    zeragem_rs = CASE
      WHEN b.zeragem AND l2.tarifa_manual IS NOT NULL THEN l2.tarifa_manual
      WHEN a.tipo_zeragem = 'FIXA' THEN a.zeragem_fixa
      WHEN v_tem_faixas AND (v_desde IS NULL OR l2.data >= v_desde) THEN COALESCE(fz.valor, v_zeragem_padrao)
      ELSE v_zeragem_padrao
    END,
    multiplicador = COALESCE(m.pontos, 0),
    chave_incentivo = CASE
      WHEN cons.nome_norm IS NOT NULL THEN 'NOME:' || cons.nome_norm
      WHEN c.documento IS NOT NULL THEN 'DOC:' || c.documento
      WHEN l.conta IS NOT NULL THEN 'CONTA:' || l.conta
      ELSE 'NOME:' || COALESCE(c.nome_norm, public.norm_texto(l.nome_cliente), '?')
    END,
    conta_para_receita = b.conta_receita
  FROM public.lotes l2
  JOIN base b ON b.id = l2.id
  LEFT JOIN public.clientes c ON c.id = l2.cliente_id
  LEFT JOIN public.assessores a ON a.corretora = l2.corretora AND a.nome_norm = l2.assessor_norm
  LEFT JOIN public.multiplicadores m ON m.corretora = l2.corretora AND m.produto = public.produto_de(l2.ativo)
  LEFT JOIN LATERAL (
    SELECT x.nome_norm FROM public.consolidados x
    WHERE x.corretora = l2.corretora AND x.nome_norm IN (c.nome_norm, public.norm_texto(l2.nome_cliente))
    LIMIT 1
  ) cons ON true
  LEFT JOIN vol va ON va.chave = COALESCE(l2.cliente_id::text, 'CONTA:' || l2.conta, 'NOME:' || l2.nome_cliente, '?')
                  AND va.mes = date_trunc('month', l2.data::timestamp)::date
  LEFT JOIN vol vb ON vb.chave = COALESCE(l2.cliente_id::text, 'CONTA:' || l2.conta, 'NOME:' || l2.nome_cliente, '?')
                  AND vb.mes = (date_trunc('month', l2.data::timestamp) - INTERVAL '1 month')::date
  LEFT JOIN LATERAL (
    SELECT f.valor FROM faixas f
    WHERE f.minimo <= GREATEST(COALESCE(va.operados, 0), COALESCE(vb.operados, 0), 1)
    ORDER BY f.minimo DESC LIMIT 1
  ) fz ON true
  WHERE l.id = l2.id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

-- 3. Tipos de importação: remove o CHECK de tipo que existir (seja qual for o nome) e recria com os novos --
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.importacoes'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%tipo%'
  LOOP
    EXECUTE format('ALTER TABLE public.importacoes DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE public.importacoes
  ADD CONSTRAINT importacoes_tipo_check CHECK (tipo IN ('clientes', 'lotes', 'leads', 'bovespa', 'carteira'));
CREATE INDEX IF NOT EXISTS importacoes_tipo_dia_idx ON public.importacoes (corretora, tipo, data_min);

-- 4. Negócios em ações (Bovespa) ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bovespa_negocios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  corretora text NOT NULL,
  importacao_id uuid NOT NULL REFERENCES public.importacoes (id) ON DELETE CASCADE,
  data date NOT NULL,                    -- dia do negócio
  conta text,                            -- conta sem dígito (como o cadastro guarda)
  conta_digito text,                     -- conta com dígito, como veio
  id_cliente text,                       -- ID_CLIENTE da corretora
  documento text,                        -- CPF/CNPJ só dígitos, quando o arquivo traz
  nome_cliente text,                     -- como veio, quando o arquivo traz
  ativo text NOT NULL,
  classe_anbima text,                    -- como veio (CLASSIFICACAO_ANBIMA)
  lado text,                             -- 'C' compra · 'V' venda, quando o arquivo traz
  quantidade numeric(18,4),
  volume numeric(16,2) NOT NULL DEFAULT 0,  -- financeiro em R$
  assessor_norm text,                    -- NOME_ASSESSOR_HISTORICO como lotes.assessor_norm (norm_texto): "ZEVE INVESTIMENTOS 5"
  id_assessor text,                      -- ID_ASSESSOR_HISTORICO, como veio
  modo text,                             -- MODO em maiúsculas, como nos lotes: DMA, MESA/ZERAGEM
  cliente_id uuid REFERENCES public.clientes (id) ON DELETE SET NULL,
  conta_id uuid REFERENCES public.contas (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- as três colunas de 30/11/2026 também numa tabela criada antes delas (o script pode rodar de novo)
ALTER TABLE public.bovespa_negocios ADD COLUMN IF NOT EXISTS assessor_norm text;
ALTER TABLE public.bovespa_negocios ADD COLUMN IF NOT EXISTS id_assessor text;
ALTER TABLE public.bovespa_negocios ADD COLUMN IF NOT EXISTS modo text;
CREATE INDEX IF NOT EXISTS bovespa_negocios_dia_idx ON public.bovespa_negocios (corretora, data);
CREATE INDEX IF NOT EXISTS bovespa_negocios_cliente_idx ON public.bovespa_negocios (corretora, cliente_id, data);
CREATE INDEX IF NOT EXISTS bovespa_negocios_conta_idx ON public.bovespa_negocios (corretora, conta);
CREATE INDEX IF NOT EXISTS bovespa_negocios_importacao_idx ON public.bovespa_negocios (importacao_id);
ALTER TABLE public.bovespa_negocios ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bovespa_negocios TO service_role;
REVOKE ALL ON public.bovespa_negocios FROM anon, authenticated;

-- 5. Ligar ao cliente, gravar um bloco e a lista de contas sem cliente ---------------------------------
-- Os mesmos passos de vincular_lotes (S36), sem criar conta nova e sem casar pelo nome: conta, conta com
-- dígito, conta sem os zeros à esquerda, ID_CLIENTE (esses dão também a conta) e, por último, o CPF.
CREATE OR REPLACE FUNCTION public.vincular_bovespa(p_corretora text, p_importacao_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE n integer := 0; k integer;
BEGIN
  IF NOT public.acesso_ok() THEN RAISE EXCEPTION 'não autorizado'; END IF;

  -- 1. conta sem dígito (refaz também quem mudou de cliente)
  UPDATE public.bovespa_negocios b
     SET cliente_id = ct.cliente_id, conta_id = ct.id
    FROM public.contas ct
   WHERE b.corretora = p_corretora AND (p_importacao_id IS NULL OR b.importacao_id = p_importacao_id)
     AND ct.corretora = b.corretora AND b.conta IS NOT NULL AND ct.conta = b.conta
     AND (b.conta_id IS DISTINCT FROM ct.id OR b.cliente_id IS DISTINCT FROM ct.cliente_id);
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;

  -- 2. conta com dígito
  UPDATE public.bovespa_negocios b
     SET cliente_id = ct.cliente_id, conta_id = ct.id
    FROM public.contas ct
   WHERE b.corretora = p_corretora AND (p_importacao_id IS NULL OR b.importacao_id = p_importacao_id)
     AND b.conta_id IS NULL AND b.conta_digito IS NOT NULL
     AND ct.corretora = b.corretora AND ct.conta_digito = b.conta_digito;
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;

  -- 2b. mesma conta com zeros à esquerda diferentes
  UPDATE public.bovespa_negocios b
     SET cliente_id = ct.cliente_id, conta_id = ct.id
    FROM public.contas ct
   WHERE b.corretora = p_corretora AND (p_importacao_id IS NULL OR b.importacao_id = p_importacao_id)
     AND b.conta_id IS NULL AND b.conta IS NOT NULL
     AND ct.corretora = b.corretora AND ltrim(ct.conta, '0') = ltrim(b.conta, '0');
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;

  -- 3. ID_CLIENTE da corretora (a conta principal do cliente, se houver mais de uma)
  UPDATE public.bovespa_negocios b
     SET cliente_id = ct.cliente_id, conta_id = ct.id
    FROM (
      SELECT DISTINCT ON (id_cliente) id, cliente_id, id_cliente
      FROM public.contas
      WHERE corretora = p_corretora AND id_cliente IS NOT NULL
      ORDER BY id_cliente, principal DESC, data_habilitacao NULLS LAST
    ) ct
   WHERE b.corretora = p_corretora AND (p_importacao_id IS NULL OR b.importacao_id = p_importacao_id)
     AND b.conta_id IS NULL AND b.id_cliente IS NOT NULL AND ct.id_cliente = b.id_cliente;
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;

  -- 4. CPF/CNPJ: liga ao cliente, sem criar conta
  UPDATE public.bovespa_negocios b
     SET cliente_id = c.id
    FROM public.clientes c
   WHERE b.corretora = p_corretora AND (p_importacao_id IS NULL OR b.importacao_id = p_importacao_id)
     AND b.conta_id IS NULL AND b.documento IS NOT NULL AND c.documento = b.documento
     AND b.cliente_id IS DISTINCT FROM c.id;
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;

  RETURN n;
END;
$$;

-- Grava um bloco de linhas de uma importação de Bovespa já criada (o aplicativo manda em blocos) e liga ao
-- cliente. Linha sem dia ou sem ativo não entra. O assessor chega como veio no arquivo e é normalizado aqui,
-- pela mesma norm_texto de lotes.assessor_norm (importar_lotes); o modo, em maiúsculas, como nos lotes.
CREATE OR REPLACE FUNCTION public.importar_bovespa(p_corretora text, p_importacao_id uuid, p_linhas jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE n integer;
BEGIN
  IF NOT public.acesso_ok() THEN RAISE EXCEPTION 'não autorizado'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.importacoes i WHERE i.id = p_importacao_id AND i.corretora = p_corretora AND i.tipo = 'bovespa') THEN
    RAISE EXCEPTION 'importação de Bovespa não encontrada nesta corretora';
  END IF;
  INSERT INTO public.bovespa_negocios (corretora, importacao_id, data, conta, conta_digito, id_cliente, documento, nome_cliente,
                                       ativo, classe_anbima, lado, quantidade, volume, assessor_norm, id_assessor, modo)
  SELECT p_corretora, p_importacao_id, x.data,
         NULLIF(trim(x.conta), ''), NULLIF(trim(x.conta_digito), ''), NULLIF(trim(x.id_cliente), ''),
         NULLIF(regexp_replace(COALESCE(x.documento, ''), '\D', '', 'g'), ''), NULLIF(trim(x.nome_cliente), ''),
         upper(trim(x.ativo)), NULLIF(trim(x.classe_anbima), ''), NULLIF(upper(trim(x.lado)), ''), x.quantidade, COALESCE(x.volume, 0),
         public.norm_texto(x.assessor), NULLIF(trim(x.id_assessor), ''), NULLIF(upper(trim(x.modo)), '')
  FROM jsonb_to_recordset(p_linhas) AS x(data date, conta text, conta_digito text, id_cliente text, documento text, nome_cliente text,
                                          ativo text, classe_anbima text, lado text, quantidade numeric, volume numeric,
                                          assessor text, id_assessor text, modo text)
  WHERE x.data IS NOT NULL AND COALESCE(trim(x.ativo), '') <> '';
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM public.vincular_bovespa(p_corretora, p_importacao_id);
  RETURN n;
END;
$$;

-- Contas com negócios em ações e sem cliente: a lista de vincular da importação de Bovespa
CREATE OR REPLACE FUNCTION public.bovespa_nao_cadastrados(p_corretora text)
RETURNS TABLE(conta text, conta_digito text, id_cliente text, documento text, nome_cliente text,
              dias integer, negocios integer, volume numeric, primeiro date, ultimo date)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(b.conta, b.conta_digito, 'ID:' || b.id_cliente, '?'), MAX(b.conta_digito), MAX(b.id_cliente), MAX(b.documento),
         MAX(b.nome_cliente), COUNT(DISTINCT b.data)::integer, COUNT(*)::integer, ROUND(SUM(b.volume), 2), MIN(b.data), MAX(b.data)
  FROM public.bovespa_negocios b
  WHERE public.acesso_ok() AND b.corretora = p_corretora AND b.cliente_id IS NULL
  GROUP BY 1
  ORDER BY SUM(b.volume) DESC
$$;

-- 6. Consórcio e seguro (cadastro manual na aba Carteira da ficha) -----------------------------------
-- São do cliente (aparecem nas fichas das duas corretoras); vendido_por diz por qual corretora foi vendido,
-- e a comissão segue a regra dela.
CREATE TABLE IF NOT EXISTS public.cliente_consorcios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id uuid NOT NULL REFERENCES public.clientes (id) ON DELETE CASCADE,
  vendido_por text NOT NULL CHECK (vendido_por IN ('GENIAL', 'XP', 'BTG')),
  administradora text,
  valor_carta numeric(16,2) NOT NULL CHECK (valor_carta >= 0),
  parcela numeric(16,2) CHECK (parcela IS NULL OR parcela >= 0),
  inicio date NOT NULL,
  fim date,
  observacao text,
  criado_por uuid,
  criado_por_nome text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cliente_consorcios_cliente_idx ON public.cliente_consorcios (cliente_id);
CREATE INDEX IF NOT EXISTS cliente_consorcios_vendido_idx ON public.cliente_consorcios (vendido_por, inicio);
ALTER TABLE public.cliente_consorcios ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cliente_consorcios TO service_role;
REVOKE ALL ON public.cliente_consorcios FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.cliente_seguros (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id uuid NOT NULL REFERENCES public.clientes (id) ON DELETE CASCADE,
  vendido_por text NOT NULL CHECK (vendido_por IN ('GENIAL', 'XP', 'BTG')),
  tipo text,                             -- vida, residencial, auto…
  seguradora text,
  capital_segurado numeric(16,2) CHECK (capital_segurado IS NULL OR capital_segurado >= 0),
  premio_mensal numeric(16,2) NOT NULL CHECK (premio_mensal >= 0),
  inicio date NOT NULL,
  fim date,
  observacao text,
  criado_por uuid,
  criado_por_nome text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cliente_seguros_cliente_idx ON public.cliente_seguros (cliente_id);
CREATE INDEX IF NOT EXISTS cliente_seguros_vendido_idx ON public.cliente_seguros (vendido_por, inicio);
ALTER TABLE public.cliente_seguros ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cliente_seguros TO service_role;
REVOKE ALL ON public.cliente_seguros FROM anon, authenticated;

-- 7. Unificar cadastros leva consórcios, seguros e negócios em ações -----------------------------------
-- O texto é o da S61 com um bloco a mais (marcado com S65), antes de apagar o cadastro removido.
CREATE OR REPLACE FUNCTION public.unificar_clientes(p_manter uuid, p_remover uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE r public.clientes%ROWTYPE; v_contas integer; v_lotes integer; v_leads integer; c text;
BEGIN
  IF NOT public.acesso_ok() THEN RAISE EXCEPTION 'não autorizado'; END IF;
  IF p_manter = p_remover THEN RAISE EXCEPTION 'os dois cadastros são o mesmo cliente'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.clientes WHERE id = p_manter) THEN RAISE EXCEPTION 'cadastro a manter não encontrado'; END IF;
  SELECT * INTO r FROM public.clientes WHERE id = p_remover;
  IF NOT FOUND THEN RAISE EXCEPTION 'cadastro a remover não encontrado'; END IF;

  UPDATE public.contas SET cliente_id = p_manter, principal = false, updated_at = now() WHERE cliente_id = p_remover;
  GET DIAGNOSTICS v_contas = ROW_COUNT;
  UPDATE public.lotes SET cliente_id = p_manter WHERE cliente_id = p_remover;
  GET DIAGNOSTICS v_lotes = ROW_COUNT;
  UPDATE public.leads SET cliente_id = p_manter, updated_at = now() WHERE cliente_id = p_remover;
  GET DIAGNOSTICS v_leads = ROW_COUNT;

  -- campos por corretora: o mantido prevalece; o que ele não tem vem do removido
  UPDATE public.cliente_corretora m SET
    data_entrada = COALESCE(m.data_entrada, x.data_entrada), parceiro = COALESCE(m.parceiro, x.parceiro),
    observacoes = COALESCE(m.observacoes, x.observacoes), motivo_recusa = COALESCE(m.motivo_recusa, x.motivo_recusa),
    status = COALESCE(m.status, x.status), responsavel = COALESCE(m.responsavel, x.responsavel),
    data_migracao = COALESCE(m.data_migracao, x.data_migracao), assessor = COALESCE(m.assessor, x.assessor), updated_at = now()
  FROM public.cliente_corretora x
  WHERE m.cliente_id = p_manter AND x.cliente_id = p_remover AND x.corretora = m.corretora;
  UPDATE public.cliente_corretora x SET cliente_id = p_manter, updated_at = now()
  WHERE x.cliente_id = p_remover
    AND NOT EXISTS (SELECT 1 FROM public.cliente_corretora m WHERE m.cliente_id = p_manter AND m.corretora = x.corretora);
  DELETE FROM public.cliente_corretora WHERE cliente_id = p_remover;

  -- tarifas: as do removido valem onde o mantido não tem tarifa com a mesma vigência
  UPDATE public.tarifas_cliente t SET cliente_id = p_manter
  WHERE t.cliente_id = p_remover
    AND NOT EXISTS (SELECT 1 FROM public.tarifas_cliente m WHERE m.cliente_id = p_manter AND m.corretora = t.corretora AND m.vigencia = t.vigencia);
  DELETE FROM public.tarifas_cliente WHERE cliente_id = p_remover;

  -- cadastro: libera o documento do removido e completa o que estava vazio no mantido
  UPDATE public.clientes SET documento = NULL WHERE id = p_remover;
  UPDATE public.clientes m SET
    documento = COALESCE(m.documento, r.documento), tipo_pessoa = COALESCE(m.tipo_pessoa, r.tipo_pessoa), sexo = COALESCE(m.sexo, r.sexo),
    estado_civil = COALESCE(m.estado_civil, r.estado_civil), uf = COALESCE(m.uf, r.uf), profissao = COALESCE(m.profissao, r.profissao),
    rendimentos = COALESCE(m.rendimentos, r.rendimentos), patrimonio = COALESCE(m.patrimonio, r.patrimonio), email = COALESCE(m.email, r.email),
    telefone = COALESCE(m.telefone, r.telefone), telefone_digits = COALESCE(m.telefone_digits, r.telefone_digits),
    perfil = COALESCE(m.perfil, r.perfil), perfil_suitability = COALESCE(m.perfil_suitability, r.perfil_suitability),
    dt_nascimento = COALESCE(m.dt_nascimento, r.dt_nascimento), updated_at = now()
  WHERE m.id = p_manter;
  -- S61 · parceiros do cliente: a lista do mantido prevalece; na corretora em que ele não tem lista, vem a do removido
  -- (o que sobrar no removido sai junto com o cadastro)
  UPDATE public.cliente_parceiros x SET cliente_id = p_manter, updated_at = now()
  WHERE x.cliente_id = p_remover
    AND NOT EXISTS (SELECT 1 FROM public.cliente_parceiros m WHERE m.cliente_id = p_manter AND m.corretora = x.corretora);
  -- S65 · consórcios, seguros e negócios em ações do removido passam todos para o mantido
  UPDATE public.cliente_consorcios SET cliente_id = p_manter, updated_at = now() WHERE cliente_id = p_remover;
  UPDATE public.cliente_seguros SET cliente_id = p_manter, updated_at = now() WHERE cliente_id = p_remover;
  UPDATE public.bovespa_negocios SET cliente_id = p_manter WHERE cliente_id = p_remover;
  DELETE FROM public.clientes WHERE id = p_remover;

  -- conta principal, vínculos e tarifas dos lotes nas corretoras envolvidas (lotes_mes acompanha pelo gatilho)
  FOR c IN
    SELECT ct.corretora FROM public.contas ct WHERE ct.cliente_id = p_manter
    UNION SELECT l.corretora FROM public.lotes l WHERE l.cliente_id = p_manter
    UNION SELECT m.corretora FROM public.cliente_corretora m WHERE m.cliente_id = p_manter
  LOOP
    PERFORM public.marcar_contas_principais(c);
    PERFORM public.vincular_lotes(c, NULL);
    PERFORM public.recalcular_lotes(c, NULL);
  END LOOP;
  PERFORM public.vincular_leads();

  RETURN jsonb_build_object('contas', v_contas, 'lotes', v_lotes, 'leads', v_leads);
END;
$$;

REVOKE ALL ON FUNCTION public.unificar_clientes(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.unificar_clientes(uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.unificar_clientes(uuid, uuid) TO authenticated, service_role;

-- 8. Permissões das funções novas: só o servidor do aplicativo --------------------------------------
REVOKE ALL ON FUNCTION public.vincular_bovespa(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.vincular_bovespa(text, uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vincular_bovespa(text, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.importar_bovespa(text, uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.importar_bovespa(text, uuid, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.importar_bovespa(text, uuid, jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.bovespa_nao_cadastrados(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bovespa_nao_cadastrados(text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bovespa_nao_cadastrados(text) TO service_role;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só, que é o que o SQL Editor mostra). Tem de vir:
--   viram_acoes = 0 e viram_lote = 0 (nenhum lote do BTG muda com a regra de futuro nova; na Genial a regra
--   não separa ações), tabelas = 3, tipos_ok = true, colunas_assessor_modo = 3 (assessor_norm, id_assessor e
--   modo em bovespa_negocios) e, na primeira vez, negocios = consorcios = seguros = 0
SELECT
  (SELECT COUNT(*) FROM public.lotes l
    WHERE upper(COALESCE(public.param(l.corretora, 'lotes_apenas_futuros'), 'NAO')) = 'SIM'
      AND NOT l.zeragem AND NOT l.posicao AND NOT l.acoes AND NOT public.eh_futuro(l.ativo, l.data)) AS viram_acoes,
  (SELECT COUNT(*) FROM public.lotes l
    WHERE upper(COALESCE(public.param(l.corretora, 'lotes_apenas_futuros'), 'NAO')) = 'SIM'
      AND l.acoes AND public.eh_futuro(l.ativo, l.data)) AS viram_lote,
  (SELECT COUNT(*) FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN ('bovespa_negocios', 'cliente_consorcios', 'cliente_seguros')) AS tabelas,
  (SELECT pg_get_constraintdef(oid) ILIKE '%bovespa%' FROM pg_constraint WHERE conname = 'importacoes_tipo_check') AS tipos_ok,
  (SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'bovespa_negocios' AND column_name IN ('assessor_norm', 'id_assessor', 'modo')) AS colunas_assessor_modo,
  (SELECT COUNT(*) FROM public.bovespa_negocios) AS negocios,
  (SELECT COUNT(*) FROM public.cliente_consorcios) AS consorcios,
  (SELECT COUNT(*) FROM public.cliente_seguros) AS seguros;
