-- ============================================================================
-- S66 · Negócio em ações conta como giro em tudo (status, Ativação, comissão, Funil, Painel), desde nov/26
-- Pode rodar mais de uma vez. Roda em segundos. Rodar DEPOIS da S65 (usa bovespa_negocios e eh_futuro).
--
-- Lucas, 27/11/2026: "quem só opera ações conta como ativação" e, perguntado se valia só na comissão ou em
-- tudo, inclusive no status "Operando": "Em tudo". Vale desde novembro/26 (a mesma data da receita de
-- Bovespa da Genial: "Conte novembro também").
--
-- O que este script faz:
--   1. eh_bolsa(ativo, data): ação, unit, FII, ETF, BDR e opção de ação (PETR4, B3SA3, MXRF11, BERK34,
--      ITUBL350), sem ser futuro (a regra eh_futuro da S65); DI1F27 e cripto à vista (XRPBRL) ficam de fora.
--   2. giro_acoes(corretora): os dias com negócio em ações de cada cliente, desde giro_acoes_desde
--      (Parâmetros, "AAAA-MM"; sem nada, 2026-11): no BTG as linhas de ação e de posição em papel de bolsa
--      do relatório de lotes (as que contam para a receita); na Genial o arquivo BOVESPA (bovespa_negocios).
--      giro_acoes_dias(corretora, início, fim) é a mesma lista num período, para as telas.
--   3 a 12. As contas que decidem se o cliente "operou" passam a somar esses dias aos lotes de futuro:
--      clientes_lista (último giro, meses sem giro, situação Ativo/Inativo/Nunca girou, "parou"),
--      comissao_eventos e comissao_itens (ativação e reativação da comissão e dos pontos),
--      funil_ativacoes_por_atendente e funil_resultado (ativados e reativados do mês),
--      funil_safra e funil_safra_por ("operaram" dos leads), painel_mensal (clientes ativos de cada mês),
--      painel_resumo (cartão "Ativos no mês" e ativos por assessor e responsável do Painel) e painel_kpis
--      (clientes ativos do Início).
--
-- O que NÃO muda: lotes, receita, zeragem, incentivo, a média de lotes dos 3 meses, o "em queda", o nível, os
-- meses com operação e o primeiro mês de giro (as contas de valor do cliente): tudo continua só dos lotes. E
-- nada de antes de novembro/26. As funções mantêm o nome, os parâmetros e as colunas de hoje (nenhuma tela ou
-- rotina precisa mudar por causa delas).
-- Conferência no fim: quantos clientes têm negócio em ações em cada corretora.
-- Para desfazer este script: supabase-s66-giro-acoes-desfazer.sql (volta as dez funções ao texto atual).
-- Para desfazer também a S65, rode o desfazer da S66 ANTES do da S65 (o da S65 para com um aviso se a S66 estiver aplicada).
-- ============================================================================

-- 1. O que é bolsa -----------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.eh_bolsa(p_ativo text, p_data date)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT x.a <> ''
     AND NOT public.eh_futuro(x.a, p_data)
     AND x.a !~ '^[A-Z]{2}[0-9][FGHJKMNQUVXZ][0-9]{2}$'           -- futuro com dígito na raiz (DI1F27)
     AND (x.a ~ '^[A-Z][A-Z0-9]{3}[0-9]{1,2}F?$'                  -- ação, unit, FII, ETF, BDR (F = fracionário)
          OR x.a ~ '^[A-Z]{4}[A-X][0-9]{2,3}E?$')                 -- opção de ação
  FROM (SELECT upper(trim(COALESCE(p_ativo, ''))) AS a) x
$$;
REVOKE ALL ON FUNCTION public.eh_bolsa(text, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.eh_bolsa(text, date) FROM anon;
GRANT EXECUTE ON FUNCTION public.eh_bolsa(text, date) TO authenticated, service_role;

-- 2. Dias com negócio em ações de cada cliente -------------------------------------------------------
-- Desde giro_acoes_desde (Parâmetros da corretora, "AAAA-MM"; sem nada, novembro/26). No BTG, onde a receita
-- conta só depois da migração, o negócio do arquivo de Bovespa antes da migração também fica de fora (as
-- linhas dos lotes já trazem conta_para_receita).
CREATE OR REPLACE FUNCTION public.giro_acoes(p_corretora text DEFAULT NULL)
RETURNS TABLE(corretora text, cliente_id uuid, data date)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH cfg AS MATERIALIZED (
    SELECT c.corretora,
           CASE WHEN public.param(c.corretora, 'giro_acoes_desde') ~ '^[0-9]{4}-[0-9]{2}$'
                THEN (public.param(c.corretora, 'giro_acoes_desde') || '-01')::date ELSE DATE '2026-11-01' END AS desde,
           upper(COALESCE(public.param(c.corretora, 'receita_desde_migracao'), 'NAO')) = 'SIM' AS desde_migracao
    FROM (VALUES ('GENIAL'), ('XP'), ('BTG')) AS c(corretora)
    WHERE public.acesso_ok() AND (p_corretora IS NULL OR c.corretora = p_corretora)
  ),
  -- migração de cada cliente nas corretoras em que a receita conta só depois dela (a mais recente, se houver duas)
  mig AS MATERIALIZED (
    SELECT vc.cliente_id, vc.corretora, MAX(vc.data_migracao) AS data_migracao
    FROM public.v_cliente_corretora vc JOIN cfg ON cfg.corretora = vc.corretora AND cfg.desde_migracao
    WHERE vc.data_migracao IS NOT NULL
    GROUP BY 1, 2
  )
  SELECT l.corretora, l.cliente_id, l.data
  FROM public.lotes l JOIN cfg ON cfg.corretora = l.corretora
  WHERE l.cliente_id IS NOT NULL AND l.conta_para_receita AND (l.acoes OR l.posicao)
    AND l.data >= cfg.desde AND public.eh_bolsa(l.ativo, l.data)
  UNION
  SELECT b.corretora, b.cliente_id, b.data
  FROM public.bovespa_negocios b JOIN cfg ON cfg.corretora = b.corretora
  LEFT JOIN mig m ON m.cliente_id = b.cliente_id AND m.corretora = b.corretora
  WHERE b.cliente_id IS NOT NULL AND b.data >= cfg.desde
    AND (m.data_migracao IS NULL OR b.data >= m.data_migracao)
$$;

-- A mesma lista num período (as telas Ativação e Calendário acham o dia de cada giro)
CREATE OR REPLACE FUNCTION public.giro_acoes_dias(p_corretora text, p_inicio date, p_fim date)
RETURNS TABLE(cliente_id uuid, data date)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT g.cliente_id, g.data FROM public.giro_acoes(p_corretora) g
  WHERE g.data BETWEEN p_inicio AND p_fim
  ORDER BY g.data, g.cliente_id
$$;
REVOKE ALL ON FUNCTION public.giro_acoes(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.giro_acoes(text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.giro_acoes(text) TO service_role;
REVOKE ALL ON FUNCTION public.giro_acoes_dias(text, date, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.giro_acoes_dias(text, date, date) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.giro_acoes_dias(text, date, date) TO service_role;

-- 3. clientes_lista: o texto da S52 com as trocas marcadas com S66 --------------------------------------------------------
CREATE OR REPLACE FUNCTION public.clientes_lista(p_corretora text, p_mes_ref date DEFAULT NULL, p_cliente_id uuid DEFAULT NULL)
RETURNS TABLE(
  cliente_id uuid, nome text, documento text, telefone text, email text, uf text, perfil text, tipo_pessoa text,
  n_contas integer, conta_principal text, status text, situacao_conta text,
  assessor_nome text, responsavel text, tarifa numeric,
  data_migracao date, data_entrada date, dias_ate_migrar integer,
  lotes_total numeric, lotes_mes numeric, zerados_mes numeric, receita_mes numeric, receita_corretagem_mes numeric, receita_zeragem_mes numeric,
  lotes_12m numeric, receita_12m numeric, ultimo_giro date, ultimo_mes_giro date, meses_sem_giro integer,
  situacao text, alertas text[], parceiro text, observacoes text, motivo_recusa text,
  grupo_corretagem text,
  receita_total numeric, primeiro_mes_giro date, meses_ativos integer,
  lotes_mes_anterior numeric, lotes_media_3m numeric, dias_sem_giro integer, risco text,
  nivel text,
  ativador text
)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  WITH cfg AS MATERIALIZED (
    SELECT m.mes_ref,
           (m.mes_ref - INTERVAL '12 months')::date AS mes_ini,
           (m.mes_ref - INTERVAL '1 month')::date  AS mes_ant,
           (m.mes_ref - INTERVAL '3 months')::date AS mes_3m_ini,
           (m.mes_ref + INTERVAL '1 month')::date  AS mes_seg,
           COALESCE(NULLIF(public.param(p_corretora, 'meses_inativo'), '')::integer, 1) AS meses_inativo,
           COALESCE(NULLIF(public.param(p_corretora, 'risco_dias_parado'), '')::numeric, 10) AS risco_dias,
           COALESCE(NULLIF(public.param(p_corretora, 'risco_queda_pct'), '')::numeric, 50) AS risco_pct,
           COALESCE(NULLIF(public.param(p_corretora, 'risco_minimo_lotes'), '')::numeric, 20) AS risco_min,
           COALESCE(NULLIF(public.param(p_corretora, 'nivel_alto_lotes'), '')::numeric, 1000) AS nivel_alto,
           COALESCE(NULLIF(public.param(p_corretora, 'nivel_medio_lotes'), '')::numeric, 100) AS nivel_medio,
           public.brasil_hoje() AS hoje,
           -- último dia lançado até o fim do mês de referência (o giro do cliente é medido contra ele)
           (SELECT MAX(l.data) FROM public.lotes l WHERE l.corretora = p_corretora AND l.data < (m.mes_ref + INTERVAL '1 month')::date) AS ultima_data,
           -- há lotes num mês posterior: o mês de referência está fechado
           EXISTS (SELECT 1 FROM public.lotes l WHERE l.corretora = p_corretora AND l.data >= (m.mes_ref + INTERVAL '1 month')::date) AS mes_fechado
    FROM (SELECT COALESCE(p_mes_ref, public.mes_referencia(p_corretora)) AS mes_ref) m
  ),
  cfg2 AS MATERIALIZED (
    -- fração do mês já lançada (dias úteis): 1 em mês fechado; 0 quando o mês de referência ainda
    -- não tem lançamento nenhum (mês escolhido à frente do último lançado: ninguém entra em queda)
    SELECT cfg.*,
           CASE WHEN cfg.mes_fechado THEN 1::numeric
                WHEN cfg.ultima_data IS NULL OR cfg.ultima_data < cfg.mes_ref THEN 0::numeric
                ELSE public.dias_uteis(cfg.mes_ref, cfg.ultima_data)::numeric
                     / GREATEST(public.dias_uteis(cfg.mes_ref, (cfg.mes_seg - INTERVAL '1 day')::date), 1) END AS fator
    FROM cfg
  ),
  -- S66 · dias com negócio em ações (giro_acoes, desde giro_acoes_desde): contam como giro no status
  ga AS MATERIALIZED (
    SELECT a.cliente_id,
           MAX(a.data) FILTER (WHERE a.data < cfg.mes_seg) AS ultimo_dia,
           bool_or(a.data >= cfg.mes_3m_ini AND a.data < cfg.mes_seg) AS recente
    FROM public.giro_acoes(p_corretora) a CROSS JOIN cfg
    WHERE p_cliente_id IS NULL OR a.cliente_id = p_cliente_id
    GROUP BY a.cliente_id
  ),
  base AS MATERIALIZED (
    SELECT * FROM public.v_cliente_corretora vc
    WHERE vc.corretora = p_corretora AND (p_cliente_id IS NULL OR vc.cliente_id = p_cliente_id)
  ),
  q AS (
    SELECT
      c.id AS cliente_id, c.nome, c.documento, c.telefone, c.email, c.uf, c.perfil, c.tipo_pessoa,
      b.n_contas, b.conta_principal, b.status, b.situacao_conta,
      b.assessor_nome, COALESCE(b.responsavel, a.responsavel) AS responsavel,
      COALESCE(tv.corretagem, a.corretagem, 0) AS tarifa,
      b.data_migracao, b.data_entrada,
      CASE WHEN b.data_migracao IS NOT NULL AND b.data_entrada IS NOT NULL THEN (b.data_migracao - b.data_entrada) END AS dias_ate_migrar,
      COALESCE(g.lotes_total, 0) AS lotes_total, COALESCE(g.lotes_mes, 0) AS lotes_mes, COALESCE(g.zerados_mes, 0) AS zerados_mes, ROUND(COALESCE(g.receita_mes, 0), 2) AS receita_mes,
      ROUND(COALESCE(g.rc_mes, 0), 2) AS receita_corretagem_mes, ROUND(COALESCE(g.rz_mes, 0), 2) AS receita_zeragem_mes,
      COALESCE(g.lotes_12m, 0) AS lotes_12m, ROUND(COALESCE(g.receita_12m, 0), 2) AS receita_12m,
      u.ultimo_giro, u.ultimo_mes_giro,
      CASE WHEN u.ultimo_mes_giro IS NULL THEN NULL
           ELSE ((EXTRACT(YEAR FROM cfg.mes_ref) - EXTRACT(YEAR FROM u.ultimo_mes_giro)) * 12
                + EXTRACT(MONTH FROM cfg.mes_ref) - EXTRACT(MONTH FROM u.ultimo_mes_giro))::integer END AS meses_sem_giro,
      CASE
        WHEN b.status = 'Recusou' THEN 'Recusou'
        WHEN b.status <> 'Migrado' THEN 'Em processamento'
        WHEN u.ultimo_mes_giro IS NULL THEN 'Nunca girou'
        WHEN ((EXTRACT(YEAR FROM cfg.mes_ref) - EXTRACT(YEAR FROM u.ultimo_mes_giro)) * 12
              + EXTRACT(MONTH FROM cfg.mes_ref) - EXTRACT(MONTH FROM u.ultimo_mes_giro)) >= cfg.meses_inativo
          THEN 'Inativo'
        ELSE 'Ativo'
      END AS situacao,
      ARRAY_REMOVE(ARRAY[
        CASE WHEN c.documento IS NULL THEN 'sem CPF/CNPJ' END,
        CASE WHEN c.telefone_digits IS NULL THEN 'sem telefone' END,
        CASE WHEN b.status = 'Migrado' AND b.data_migracao IS NULL THEN 'migrado sem data' END,
        CASE WHEN b.data_entrada IS NULL THEN 'sem data de entrada' END,
        CASE WHEN b.n_contas > 1 THEN b.n_contas || ' contas' END,
        CASE WHEN b.status = 'Migrado' AND u.ultimo_mes_giro IS NULL THEN 'migrado sem giro' END,
        CASE WHEN b.n_contas = 0 AND b.status = 'Migrado' THEN 'sem conta' END,
        CASE WHEN b.n_contas > 0 AND b.conta_principal IS NULL THEN 'sem conta principal' END,
        CASE WHEN b.assessor_norm IS NOT NULL AND a.id IS NULL THEN 'assessor não cadastrado' END,
        CASE WHEN b.status = 'Migrado' AND COALESCE(tv.corretagem, a.corretagem, 0) = 0
              AND COALESCE(a.tipo_zeragem, 'PADRAO') <> 'FIXA' THEN 'tarifa zero' END,
        CASE WHEN b.status = 'Migrado' AND b.grupo_corretagem = 'Não vinculado' THEN 'fora do grupo de corretagem' END,
        CASE WHEN b.status = 'Migrado' AND b.grupo_corretagem = 'Bloqueado' THEN 'grupo de corretagem bloqueado' END
      ], NULL) AS alertas,
      b.parceiro, b.observacoes, b.motivo_recusa,
      b.grupo_corretagem,
      ROUND(COALESCE(g.receita_total, 0), 2) AS receita_total,
      g.primeiro_mes_giro,
      COALESCE(g.meses_ativos, 0)::integer AS meses_ativos,
      COALESCE(g.lotes_mes_anterior, 0) AS lotes_mes_anterior,
      -- média dos 3 meses anteriores; cliente com menos de 3 meses de giro divide pelos meses que tem
      CASE WHEN g.primeiro_mes_giro IS NULL OR g.primeiro_mes_giro > cfg.mes_ant THEN 0
           ELSE ROUND(COALESCE(g.lotes_3m, 0) / LEAST(3, ((EXTRACT(YEAR FROM cfg.mes_ant) - EXTRACT(YEAR FROM g.primeiro_mes_giro)) * 12
                + EXTRACT(MONTH FROM cfg.mes_ant) - EXTRACT(MONTH FROM g.primeiro_mes_giro)) + 1), 1) END AS lotes_media_3m,
      CASE WHEN u.ultimo_giro IS NULL OR cfg.ultima_data IS NULL THEN NULL ELSE (GREATEST(cfg.ultima_data, u.ultimo_giro) - u.ultimo_giro)::integer END AS dias_sem_giro
    FROM base b
    JOIN public.clientes c ON c.id = b.cliente_id
    CROSS JOIN cfg2 cfg
    LEFT JOIN LATERAL (
      SELECT SUM(lm.operados) AS lotes_total,
             SUM(lm.receita)  AS receita_total,
             SUM(lm.operados) FILTER (WHERE lm.mes_ref = cfg.mes_ref) AS lotes_mes,
             SUM(lm.zerados)  FILTER (WHERE lm.mes_ref = cfg.mes_ref) AS zerados_mes,
             SUM(lm.receita)  FILTER (WHERE lm.mes_ref = cfg.mes_ref) AS receita_mes,
             SUM(lm.receita_corretagem) FILTER (WHERE lm.mes_ref = cfg.mes_ref) AS rc_mes,
             SUM(lm.receita_zeragem)    FILTER (WHERE lm.mes_ref = cfg.mes_ref) AS rz_mes,
             SUM(lm.operados) FILTER (WHERE lm.mes_ref > cfg.mes_ini AND lm.mes_ref <= cfg.mes_ref) AS lotes_12m,
             SUM(lm.receita)  FILTER (WHERE lm.mes_ref > cfg.mes_ini AND lm.mes_ref <= cfg.mes_ref) AS receita_12m,
             SUM(lm.operados) FILTER (WHERE lm.mes_ref = cfg.mes_ant) AS lotes_mes_anterior,
             SUM(lm.operados) FILTER (WHERE lm.mes_ref >= cfg.mes_3m_ini AND lm.mes_ref <= cfg.mes_ant) AS lotes_3m,
             MAX(lm.ultimo_giro) FILTER (WHERE lm.mes_ref <= cfg.mes_ref) AS ultimo_giro,
             MAX(lm.mes_ref) FILTER (WHERE lm.operados > 0 AND lm.mes_ref <= cfg.mes_ref) AS ultimo_mes_giro,
             MIN(lm.mes_ref) FILTER (WHERE lm.operados > 0) AS primeiro_mes_giro,
             COUNT(DISTINCT lm.mes_ref) FILTER (WHERE lm.operados > 0) AS meses_ativos
      FROM public.lotes_mes lm
      WHERE lm.corretora = p_corretora AND lm.cliente_id = c.id
    ) g ON true
    -- S66 · o último giro do cliente junta lotes de futuro e negócios em ações (desde giro_acoes_desde); lotes,
    -- receita, média, queda, nível, meses com operação e primeiro mês de giro (valor do cliente) continuam só dos lotes
    LEFT JOIN ga ON ga.cliente_id = c.id
    CROSS JOIN LATERAL (
      SELECT GREATEST(g.ultimo_giro, ga.ultimo_dia) AS ultimo_giro,
             GREATEST(g.ultimo_mes_giro, date_trunc('month', ga.ultimo_dia)::date) AS ultimo_mes_giro
    ) u
    LEFT JOIN public.assessores a ON a.corretora = p_corretora AND a.nome_norm = b.assessor_norm
    LEFT JOIN LATERAL (
      SELECT t.corretagem FROM public.tarifas_cliente t
      WHERE t.corretora = p_corretora AND t.cliente_id = c.id AND t.vigencia <= cfg.hoje
      ORDER BY t.vigencia DESC LIMIT 1
    ) tv ON true
    WHERE public.acesso_ok()
  )
  SELECT q.*,
    -- risco: todo cliente migrado que girou nos 3 meses anteriores ou neste mês (antes só quem já tinha
    -- girado no mês de referência: quem parou no fim do mês anterior aparecia como Inativo e ficava de fora)
    CASE
      WHEN q.status <> 'Migrado' OR (q.lotes_media_3m <= 0 AND q.lotes_mes <= 0 AND NOT COALESCE(gr.recente, false)) THEN NULL
      WHEN q.dias_sem_giro >= cfg.risco_dias THEN 'parou'
      WHEN q.lotes_media_3m >= cfg.risco_min AND cfg.fator >= 0.25
           AND q.lotes_mes <= q.lotes_media_3m * cfg.fator * (1 - cfg.risco_pct / 100.0) THEN 'em queda'
    END AS risco,
    -- nível pela média de lotes dos 3 meses anteriores ao de referência
    CASE
      WHEN q.lotes_media_3m <= 0 THEN NULL
      WHEN q.lotes_media_3m >= cfg.nivel_alto THEN 'Alto'
      WHEN q.lotes_media_3m >= cfg.nivel_medio THEN 'Médio'
      WHEN q.lotes_media_3m > 0 THEN 'Baixo'
    END AS nivel,
    -- atendente da campanha de ativação (S52): fora do responsável e da comissão
    NULLIF(trim(cc.ativador), '') AS ativador
  FROM q CROSS JOIN cfg2 cfg
  LEFT JOIN public.cliente_corretora cc ON cc.cliente_id = q.cliente_id AND cc.corretora = p_corretora
  -- S66 · quem operou ações nos 3 meses anteriores ou neste mês também é avaliado para "parou"
  LEFT JOIN ga gr ON gr.cliente_id = q.cliente_id
  ORDER BY q.lotes_12m DESC, q.nome;
$$;

-- 4. comissao_eventos: o texto da S54 com as trocas marcadas com S66 ------------------------------------------------------
CREATE OR REPLACE FUNCTION public.comissao_eventos(p_parceiro text, p_corretora text DEFAULT NULL)
RETURNS TABLE(cliente_id uuid, nome text, corretora text, origem text, assessor_nome text, tipo text, data date, mes_ref date, valor numeric)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  WITH b AS (
    -- contas migradas do parceiro; a conta anterior ao lead e a da campanha entram sem abertura
    SELECT * FROM public.comissao_base(p_parceiro, p_corretora) WHERE status = 'Migrado' AND data_migracao IS NOT NULL
  ),
  -- S66 · dias com negócio em ações (desde giro_acoes_desde) também são dia com operação (uma linha por
  -- cliente, com os dias numa lista, para a busca por conta não varrer todos os dias de todo mundo)
  ac AS MATERIALIZED (
    SELECT a.corretora, a.cliente_id, array_agg(a.data) AS dias FROM public.giro_acoes(p_corretora) a GROUP BY 1, 2
  ),
  dias AS (
    -- dias com operação (toda a história da conta), com o dia anterior para medir o intervalo
    SELECT b.cliente_id, b.corretora, d.data,
           LAG(d.data) OVER (PARTITION BY b.cliente_id, b.corretora ORDER BY d.data) AS dia_anterior
    FROM b
    JOIN LATERAL (
      SELECT DISTINCT v.data FROM public.v_lotes v
      WHERE v.cliente_id = b.cliente_id AND v.corretora = b.corretora AND v.lotes_operados > 0
      UNION
      SELECT unnest(a.dias) FROM ac a WHERE a.cliente_id = b.cliente_id AND a.corretora = b.corretora
    ) d ON true
  ),
  primeiro AS (
    -- primeira operação da conta em toda a história
    SELECT d.cliente_id, d.corretora, MIN(d.data) AS data FROM dias d GROUP BY 1, 2
  ),
  ativ AS (
    -- ativação: 1ª operação depois da abertura dentro do prazo (regra normal) OU, para a conta na campanha,
    -- 1ª operação da conta ocorrida depois da atribuição (sem prazo)
    SELECT b.cliente_id, b.corretora, p.data
    FROM b JOIN primeiro p ON p.cliente_id = b.cliente_id AND p.corretora = b.corretora
    WHERE (b.data_abertura IS NOT NULL AND p.data >= b.data_abertura AND p.data <= b.data_abertura + b.prazo_dias)
       OR (b.ativador_desde IS NOT NULL AND p.data >= b.ativador_desde)
  ),
  eventos AS (
    SELECT b.cliente_id, b.corretora, 'abertura'::text AS tipo, b.data_abertura AS data FROM b WHERE b.data_abertura IS NOT NULL
    UNION ALL
    SELECT a.cliente_id, a.corretora, 'ativacao', a.data FROM ativ a
    UNION ALL
    -- reativação: voltou a girar N meses (de calendário) depois do último giro, ou da migração se nunca girou.
    -- Não conta no dia da ativação; na conta da campanha, só depois da atribuição.
    SELECT b.cliente_id, b.corretora, 'reativacao', d.data
    FROM b
    JOIN dias d ON d.cliente_id = b.cliente_id AND d.corretora = b.corretora
    LEFT JOIN ativ a ON a.cliente_id = b.cliente_id AND a.corretora = b.corretora
    WHERE d.data > b.data_migracao
      AND (b.data_abertura IS NOT NULL OR b.data_lead IS NULL OR d.data >= b.data_lead)   -- conta anterior ao lead: só depois do lead
      AND (b.origem <> 'campanha' OR d.data >= b.ativador_desde)                           -- campanha: só depois da atribuição
      AND date_trunc('month', d.data) >= date_trunc('month', COALESCE(d.dia_anterior, b.data_migracao)) + make_interval(months => b.reativacao_meses)
      AND (a.data IS NULL OR d.data <> a.data)
  ),
  com_mes AS (
    SELECT e.*, date_trunc('month', e.data)::date AS mes_ref FROM eventos e
  ),
  cont AS (
    -- quantos no mês: a faixa alcançada vale para todos os eventos daquele mês
    SELECT m.*,
           COUNT(*) FILTER (WHERE m.tipo = 'abertura') OVER (PARTITION BY m.corretora, m.mes_ref) AS n_abertura,
           COUNT(*) FILTER (WHERE m.tipo <> 'abertura') OVER (PARTITION BY m.corretora, m.mes_ref) AS n_ativacao
    FROM com_mes m
  ),
  regras AS (
    SELECT x.* FROM public.comissao_regras x WHERE public.norm_texto(x.parceiro) = public.norm_texto(p_parceiro)
  )
  SELECT c.cliente_id, b.nome, c.corretora, b.origem, b.assessor_nome, c.tipo, c.data, c.mes_ref,
         CASE WHEN c.tipo = 'abertura' THEN public.comissao_faixa(r.metas_abertura, c.n_abertura::integer)
              ELSE public.comissao_faixa(r.metas_ativacao, c.n_ativacao::integer) END
  FROM cont c
  JOIN b ON b.cliente_id = c.cliente_id AND b.corretora = c.corretora
  LEFT JOIN LATERAL (
    -- a regra vigente na data do evento (reativação de conta antiga usa a regra de hoje)
    SELECT x.metas_abertura, x.metas_ativacao FROM regras x
    WHERE x.corretora = c.corretora AND x.vigencia <= c.data
    ORDER BY x.vigencia DESC LIMIT 1
  ) r ON true
  WHERE public.acesso_ok()
  ORDER BY c.data DESC, b.nome;
$$;

-- 5. comissao_itens: o texto da S54 com as trocas marcadas com S66 --------------------------------------------------------
CREATE OR REPLACE FUNCTION public.comissao_itens(p_parceiro text, p_corretora text DEFAULT NULL)
RETURNS TABLE(
  cliente_id uuid, nome text, corretora text, origem text, data_lead date, status text,
  data_abertura date, data_ativacao date, prazo_dias integer, limite_ativacao date, ativou_no_prazo boolean,
  mes_abertura date, mes_ativacao date, valor_abertura numeric, valor_ativacao numeric, situacao text,
  assessor_nome text, reativacoes integer, ultima_reativacao date
)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  WITH b AS (SELECT * FROM public.comissao_base(p_parceiro, p_corretora)),
  -- S66 · dias com negócio em ações (desde giro_acoes_desde) também são operação (uma linha por cliente)
  ac AS MATERIALIZED (SELECT a.corretora, a.cliente_id, array_agg(a.data) AS dias FROM public.giro_acoes(p_corretora) a GROUP BY 1, 2),
  ev AS (
    SELECT e.cliente_id, e.corretora,
           SUM(e.valor) FILTER (WHERE e.tipo = 'abertura') AS valor_abertura,
           SUM(e.valor) FILTER (WHERE e.tipo <> 'abertura') AS valor_ativacao,
           MIN(e.data) FILTER (WHERE e.tipo = 'ativacao') AS data_ativacao_prazo,
           COUNT(*) FILTER (WHERE e.tipo = 'reativacao')::integer AS reativacoes,
           MAX(e.data) FILTER (WHERE e.tipo = 'reativacao') AS ultima_reativacao
    FROM public.comissao_eventos(p_parceiro, p_corretora) e
    GROUP BY 1, 2
  ),
  prim AS (
    -- primeira operação depois da abertura (ou, na campanha, depois da atribuição)
    SELECT b.cliente_id, b.corretora,
           (SELECT MIN(x.data) FROM (
              SELECT v.data FROM public.v_lotes v
               WHERE v.cliente_id = b.cliente_id AND v.corretora = b.corretora AND v.lotes_operados > 0
              UNION ALL
              SELECT unnest(a.dias) FROM ac a WHERE a.cliente_id = b.cliente_id AND a.corretora = b.corretora
            ) x WHERE x.data >= COALESCE(b.data_abertura, b.ativador_desde)) AS data_ativacao
    FROM b WHERE b.data_abertura IS NOT NULL OR b.ativador_desde IS NOT NULL
  )
  SELECT b.cliente_id, b.nome, b.corretora, b.origem, b.data_lead, b.status,
         b.data_abertura, p.data_ativacao, b.prazo_dias, b.data_abertura + b.prazo_dias, (ev.data_ativacao_prazo IS NOT NULL),
         date_trunc('month', b.data_abertura)::date, date_trunc('month', ev.data_ativacao_prazo)::date,
         COALESCE(ev.valor_abertura, 0), COALESCE(ev.valor_ativacao, 0),
         CASE WHEN ev.data_ativacao_prazo IS NOT NULL THEN 'Ativado'
              WHEN COALESCE(ev.reativacoes, 0) > 0 THEN 'Reativado'
              WHEN b.origem = 'campanha' THEN 'Na campanha'
              WHEN b.data_abertura IS NULL THEN (CASE WHEN b.status = 'Migrado' THEN 'Conta anterior ao lead' ELSE b.status END)
              WHEN p.data_ativacao IS NOT NULL THEN 'Operou fora do prazo'
              WHEN public.brasil_hoje() <= b.data_abertura + b.prazo_dias THEN 'Aberto, no prazo'
              ELSE 'Prazo vencido' END,
         b.assessor_nome, COALESCE(ev.reativacoes, 0), ev.ultima_reativacao
  FROM b
  LEFT JOIN ev ON ev.cliente_id = b.cliente_id AND ev.corretora = b.corretora
  LEFT JOIN prim p ON p.cliente_id = b.cliente_id AND p.corretora = b.corretora
  WHERE public.acesso_ok()
  ORDER BY b.data_abertura DESC NULLS LAST, b.nome;
$$;

-- 6. funil_ativacoes_por_atendente: o texto da S54 com as trocas marcadas com S66 -----------------------------------------
CREATE OR REPLACE FUNCTION public.funil_ativacoes_por_atendente(p_mes_ref date DEFAULT NULL, p_meses_inativo integer DEFAULT 4)
RETURNS TABLE(
  ativador text, contas integer, contatos integer, contas_contatadas integer,
  operaram integer, ativados integer, reativados integer, lotes numeric, receita numeric
)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  WITH cfg AS MATERIALIZED (
    SELECT COALESCE(p_mes_ref, date_trunc('month', public.brasil_hoje())::date) AS mes_ref,
           GREATEST(COALESCE(p_meses_inativo, 4), 1) AS n_inativo
  ),
  camp AS MATERIALIZED (
    SELECT m.cliente_id, m.corretora, trim(m.ativador) AS ativador, date_trunc('month', m.ativador_desde)::date AS mes_desde
    FROM public.cliente_corretora m
    WHERE NULLIF(trim(m.ativador), '') IS NOT NULL
  ),
  -- S66 · o mês conta como giro com lote de futuro ou com negócio em ações (desde giro_acoes_desde); lotes e
  -- receita continuam só os dos lotes
  lm AS MATERIALIZED (
    SELECT k.cliente_id, k.corretora, k.mes_ref, SUM(k.operados) AS operados, SUM(k.receita) AS receita, bool_or(k.acoes) AS acoes
    FROM (
      SELECT x.cliente_id, x.corretora, x.mes_ref, x.operados, x.receita, false AS acoes
      FROM public.lotes_mes x
      JOIN camp c ON c.cliente_id = x.cliente_id AND c.corretora = x.corretora
      UNION ALL
      SELECT a.cliente_id, a.corretora, date_trunc('month', a.data)::date, 0, 0, true
      FROM public.giro_acoes(NULL) a
      JOIN camp c ON c.cliente_id = a.cliente_id AND c.corretora = a.corretora
    ) k
    GROUP BY 1, 2, 3
  ),
  hist AS MATERIALIZED (
    SELECT h.*,
           MAX(h.mes_ref) FILTER (WHERE h.operados > 0 OR h.acoes)
             OVER (PARTITION BY h.cliente_id, h.corretora ORDER BY h.mes_ref ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS giro_anterior
    FROM lm h
  ),
  vc AS MATERIALIZED (
    SELECT v.cliente_id, v.corretora, date_trunc('month', v.data_migracao)::date AS mes_migracao
    FROM public.v_cliente_corretora v
    JOIN camp c ON c.cliente_id = v.cliente_id AND c.corretora = v.corretora
  ),
  giro AS (
    SELECT h.cliente_id, h.corretora, h.operados, h.receita,
           CASE WHEN h.giro_anterior IS NOT NULL AND h.mes_ref >= (h.giro_anterior + make_interval(months => cfg.n_inativo))::date THEN 'reativado'
                WHEN h.giro_anterior IS NULL AND v.mes_migracao IS NOT NULL AND h.mes_ref >= (v.mes_migracao + make_interval(months => cfg.n_inativo))::date THEN 'reativado'
                WHEN h.giro_anterior IS NULL THEN 'ativado'
                ELSE 'carteira' END AS tipo
    FROM hist h CROSS JOIN cfg
    JOIN camp c ON c.cliente_id = h.cliente_id AND c.corretora = h.corretora
    LEFT JOIN vc v ON v.cliente_id = h.cliente_id AND v.corretora = h.corretora
    WHERE (h.operados > 0 OR h.acoes) AND h.mes_ref = cfg.mes_ref
      AND (c.mes_desde IS NULL OR h.mes_ref >= c.mes_desde)   -- só depois da atribuição
  ),
  ct AS (
    SELECT c.cliente_id, c.corretora, COUNT(*)::integer AS contatos
    FROM public.cliente_contatos c CROSS JOIN cfg
    WHERE c.data >= cfg.mes_ref AND c.data < (cfg.mes_ref + INTERVAL '1 month')::date
    GROUP BY 1, 2
  )
  SELECT c.ativador,
         COUNT(*)::integer AS contas,
         COALESCE(SUM(ct.contatos), 0)::integer AS contatos,
         COUNT(ct.cliente_id)::integer AS contas_contatadas,
         COUNT(g.cliente_id)::integer AS operaram,
         COUNT(*) FILTER (WHERE g.tipo = 'ativado')::integer AS ativados,
         COUNT(*) FILTER (WHERE g.tipo = 'reativado')::integer AS reativados,
         COALESCE(SUM(g.operados) FILTER (WHERE g.tipo IN ('ativado', 'reativado')), 0) AS lotes,
         ROUND(COALESCE(SUM(g.receita) FILTER (WHERE g.tipo IN ('ativado', 'reativado')), 0), 2) AS receita
  FROM camp c
  LEFT JOIN ct ON ct.cliente_id = c.cliente_id AND ct.corretora = c.corretora
  LEFT JOIN giro g ON g.cliente_id = c.cliente_id AND g.corretora = c.corretora
  WHERE public.acesso_ok()
  GROUP BY c.ativador
  ORDER BY (COUNT(*) FILTER (WHERE g.tipo IN ('ativado', 'reativado'))) DESC, 3 DESC, 1;
$$;

-- 7. funil_resultado: o texto da S56 com as trocas marcadas com S66 -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.funil_resultado(p_mes_ref date DEFAULT NULL, p_meses integer DEFAULT 12, p_meses_inativo integer DEFAULT 4, p_corretora text DEFAULT NULL)
RETURNS TABLE(
  mes_ref date, ganhos integer, perdidos integer,
  contas_novas integer, novos_operaram integer, ativados integer, reativados integer, carteira_operou integer,
  receita_total numeric, receita_novos numeric, receita_ativados numeric, receita_reativados numeric, receita_carteira numeric,
  lotes_total numeric, lotes_novos numeric, lotes_ativados numeric, lotes_reativados numeric, lotes_carteira numeric
)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  WITH cfg AS MATERIALIZED (
    SELECT COALESCE(p_mes_ref, date_trunc('month', public.brasil_hoje())::date) AS mes_ref,
           (COALESCE(p_mes_ref, date_trunc('month', public.brasil_hoje())::date) - ((GREATEST(p_meses, 1) - 1) || ' months')::interval)::date AS mes_ini,
           GREATEST(COALESCE(p_meses_inativo, 4), 1) AS n_inativo,
           NULLIF(upper(trim(p_corretora)), '') AS corretora
  ),
  meses AS MATERIALIZED (
    SELECT (cfg.mes_ref - (n || ' months')::interval)::date AS mes_ref
    FROM cfg, generate_series(0, GREATEST(p_meses, 1) - 1) AS n
  ),
  -- giro mensal por conta (cliente × corretora), todo o histórico; só a corretora pedida, quando há
  -- S66 · o mês conta como giro com lote de futuro ou com negócio em ações (desde giro_acoes_desde); lotes e
  -- receita continuam só os dos lotes
  lm AS MATERIALIZED (
    SELECT k.cliente_id, k.corretora, k.mes_ref, SUM(k.operados) AS operados, SUM(k.receita) AS receita, bool_or(k.acoes) AS acoes
    FROM (
      SELECT x.cliente_id, x.corretora, x.mes_ref, x.operados, x.receita, false AS acoes
      FROM public.lotes_mes x CROSS JOIN cfg
      WHERE x.cliente_id IS NOT NULL AND (cfg.corretora IS NULL OR x.corretora = cfg.corretora)
      UNION ALL
      SELECT a.cliente_id, a.corretora, date_trunc('month', a.data)::date, 0, 0, true
      FROM cfg CROSS JOIN LATERAL public.giro_acoes(cfg.corretora) a
    ) k
    GROUP BY 1, 2, 3
  ),
  hist AS MATERIALIZED (
    SELECT h.*,
           MAX(h.mes_ref) FILTER (WHERE h.operados > 0 OR h.acoes)
             OVER (PARTITION BY h.cliente_id, h.corretora ORDER BY h.mes_ref ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS giro_anterior
    FROM lm h
  ),
  vc AS MATERIALIZED (
    SELECT v.cliente_id, v.corretora, v.status, date_trunc('month', v.data_migracao)::date AS mes_migracao
    FROM public.v_cliente_corretora v CROSS JOIN cfg
    WHERE cfg.corretora IS NULL OR v.corretora = cfg.corretora
  ),
  giro AS MATERIALIZED (
    SELECT h.mes_ref, h.cliente_id, h.corretora, h.operados, h.receita,
           CASE WHEN v.mes_migracao = h.mes_ref AND h.giro_anterior IS NULL THEN 'novo'
                WHEN h.giro_anterior IS NOT NULL AND h.mes_ref >= (h.giro_anterior + make_interval(months => cfg.n_inativo))::date THEN 'reativado'
                WHEN h.giro_anterior IS NULL AND v.mes_migracao IS NOT NULL AND h.mes_ref >= (v.mes_migracao + make_interval(months => cfg.n_inativo))::date THEN 'reativado'
                WHEN h.giro_anterior IS NULL THEN 'ativado'
                ELSE 'carteira' END AS tipo
    FROM hist h CROSS JOIN cfg
    LEFT JOIN vc v ON v.cliente_id = h.cliente_id AND v.corretora = h.corretora
    WHERE (h.operados > 0 OR h.acoes) AND h.mes_ref BETWEEN cfg.mes_ini AND cfg.mes_ref
  ),
  novas AS (
    SELECT v.mes_migracao AS mes_ref, COUNT(*)::integer AS contas
    FROM vc v CROSS JOIN cfg
    WHERE v.status = 'Migrado' AND v.mes_migracao BETWEEN cfg.mes_ini AND cfg.mes_ref
    GROUP BY 1
  ),
  -- leads fechados no mês: total do escritório (um lead não tem corretora de destino)
  fech AS (
    SELECT date_trunc('month', l.data_fechamento)::date AS mes_ref,
           COUNT(*) FILTER (WHERE l.status = 'Ganho')::integer AS ganhos,
           COUNT(*) FILTER (WHERE l.status = 'Perdido')::integer AS perdidos
    FROM public.leads l CROSS JOIN cfg
    WHERE l.data_fechamento IS NOT NULL
      AND date_trunc('month', l.data_fechamento)::date BETWEEN cfg.mes_ini AND cfg.mes_ref
    GROUP BY 1
  ),
  agg AS (
    SELECT g.mes_ref,
           COUNT(*) FILTER (WHERE g.tipo = 'novo')::integer AS novos_operaram,
           COUNT(*) FILTER (WHERE g.tipo = 'ativado')::integer AS ativados,
           COUNT(*) FILTER (WHERE g.tipo = 'reativado')::integer AS reativados,
           COUNT(*) FILTER (WHERE g.tipo = 'carteira')::integer AS carteira_operou,
           SUM(g.receita) AS receita_total,
           SUM(g.receita) FILTER (WHERE g.tipo = 'novo') AS receita_novos,
           SUM(g.receita) FILTER (WHERE g.tipo = 'ativado') AS receita_ativados,
           SUM(g.receita) FILTER (WHERE g.tipo = 'reativado') AS receita_reativados,
           SUM(g.receita) FILTER (WHERE g.tipo = 'carteira') AS receita_carteira,
           SUM(g.operados) AS lotes_total,
           SUM(g.operados) FILTER (WHERE g.tipo = 'novo') AS lotes_novos,
           SUM(g.operados) FILTER (WHERE g.tipo = 'ativado') AS lotes_ativados,
           SUM(g.operados) FILTER (WHERE g.tipo = 'reativado') AS lotes_reativados,
           SUM(g.operados) FILTER (WHERE g.tipo = 'carteira') AS lotes_carteira
    FROM giro g
    GROUP BY 1
  )
  SELECT m.mes_ref,
         COALESCE(f.ganhos, 0), COALESCE(f.perdidos, 0),
         COALESCE(nv.contas, 0), COALESCE(a.novos_operaram, 0), COALESCE(a.ativados, 0), COALESCE(a.reativados, 0), COALESCE(a.carteira_operou, 0),
         ROUND(COALESCE(a.receita_total, 0), 2), ROUND(COALESCE(a.receita_novos, 0), 2), ROUND(COALESCE(a.receita_ativados, 0), 2),
         ROUND(COALESCE(a.receita_reativados, 0), 2), ROUND(COALESCE(a.receita_carteira, 0), 2),
         COALESCE(a.lotes_total, 0), COALESCE(a.lotes_novos, 0), COALESCE(a.lotes_ativados, 0), COALESCE(a.lotes_reativados, 0), COALESCE(a.lotes_carteira, 0)
  FROM meses m
  LEFT JOIN fech f ON f.mes_ref = m.mes_ref
  LEFT JOIN novas nv ON nv.mes_ref = m.mes_ref
  LEFT JOIN agg a ON a.mes_ref = m.mes_ref
  WHERE public.acesso_ok()
  ORDER BY m.mes_ref;
$$;

-- 8. funil_safra: o texto da S50 com as trocas marcadas com S66 -----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.funil_safra(p_mes_ref date DEFAULT NULL, p_meses integer DEFAULT 12)
RETURNS TABLE(
  mes_ref date, recebidos integer, contatados integer, perdidos integer, ganhos integer, em_aberto integer,
  ja_clientes integer, viraram_clientes integer, ativados integer, em_processamento integer, recusaram integer,
  com_giro integer, lotes numeric, receita numeric, contatos integer, contatos_ganhos integer, ganhos_contatados integer,
  em_contato integer, perdidos_funil integer, contas_abertas integer, contas_em_abertura integer
)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  WITH cfg AS MATERIALIZED (SELECT COALESCE(p_mes_ref, date_trunc('month', public.brasil_hoje())::date) AS mes_ref),
  meses AS MATERIALIZED (
    SELECT (cfg.mes_ref - (n || ' months')::interval)::date AS mes_ref
    FROM cfg, generate_series(0, GREATEST(p_meses, 1) - 1) AS n
  ),
  ct AS MATERIALIZED (
    SELECT c.lead_id, COUNT(*)::integer AS n FROM public.lead_contatos c GROUP BY c.lead_id
  ),
  lead AS MATERIALIZED (
    SELECT ld.id, ld.cliente_id, ld.status, COALESCE(sl.tipo, 'Aberto') AS tipo,
           (ld.ultimo_contato IS NOT NULL OR ld.status <> 'Novo') AS contatado,
           date_trunc('month', (ld.data_hora AT TIME ZONE 'America/Sao_Paulo'))::date AS mes_lead,
           (ld.data_hora AT TIME ZONE 'America/Sao_Paulo')::date AS dia_lead,
           COALESCE(ct.n, 0) AS contatos
    FROM public.leads ld
    LEFT JOIN public.status_lead sl ON sl.status = ld.status
    LEFT JOIN ct ON ct.lead_id = ld.id
  ),
  cli AS MATERIALIZED (
    SELECT DISTINCT ON (vc.cliente_id) vc.cliente_id, vc.status, vc.data_migracao
    FROM public.v_cliente_corretora vc
    WHERE vc.cliente_id IN (SELECT lead.cliente_id FROM lead WHERE lead.cliente_id IS NOT NULL)
    ORDER BY vc.cliente_id, (vc.status = 'Migrado') DESC, (vc.status = 'Em processamento') DESC, vc.data_migracao
  ),
  -- S66 · "operou" também com negócio em ações (desde giro_acoes_desde); lotes e receita continuam só dos lotes
  giro AS MATERIALIZED (
    SELECT k.cliente_id, SUM(k.lotes) AS lotes, SUM(k.receita) AS receita, bool_or(k.acoes) AS acoes
    FROM (
      SELECT lm.cliente_id, lm.operados AS lotes, lm.receita, false AS acoes
      FROM public.lotes_mes lm
      WHERE lm.cliente_id IN (SELECT cli.cliente_id FROM cli)
      UNION ALL
      SELECT a.cliente_id, 0, 0, true
      FROM public.giro_acoes(NULL) a
      WHERE a.cliente_id IN (SELECT cli.cliente_id FROM cli)
    ) k
    GROUP BY k.cliente_id
  ),
  l AS MATERIALIZED (
    SELECT x.*,
           CASE WHEN x.ja_cliente THEN 'reativada'
                WHEN x.status = 'Ganho' OR x.status_cliente IN ('Migrado', 'Em processamento') THEN 'aberta'
                WHEN x.status = 'Perdido' OR x.status_cliente = 'Recusou' THEN 'perdido'
                ELSE 'contato' END AS destino
    FROM (
      SELECT lead.*, c.status AS status_cliente,
             COALESCE(c.status = 'Migrado' AND c.data_migracao IS NOT NULL AND c.data_migracao < lead.dia_lead, false) AS ja_cliente,
             g.lotes, g.receita, COALESCE(g.acoes, false) AS acoes
      FROM lead
      LEFT JOIN cli c ON c.cliente_id = lead.cliente_id
      LEFT JOIN giro g ON g.cliente_id = lead.cliente_id
    ) x
  )
  SELECT m.mes_ref,
    COUNT(l.id)::integer,
    COUNT(*) FILTER (WHERE l.contatado)::integer,
    COUNT(*) FILTER (WHERE l.status = 'Perdido')::integer,
    COUNT(*) FILTER (WHERE l.status = 'Ganho')::integer,
    COUNT(*) FILTER (WHERE l.tipo = 'Aberto')::integer,
    COUNT(*) FILTER (WHERE l.ja_cliente)::integer,
    COUNT(*) FILTER (WHERE NOT l.ja_cliente AND (l.status = 'Ganho' OR l.status_cliente IS NOT NULL))::integer,
    COUNT(*) FILTER (WHERE NOT l.ja_cliente AND l.status_cliente = 'Migrado')::integer,
    COUNT(*) FILTER (WHERE NOT l.ja_cliente AND l.status_cliente = 'Em processamento')::integer,
    COUNT(*) FILTER (WHERE NOT l.ja_cliente AND l.status_cliente = 'Recusou')::integer,
    COUNT(*) FILTER (WHERE NOT l.ja_cliente AND l.status_cliente = 'Migrado' AND (COALESCE(l.lotes, 0) > 0 OR l.acoes))::integer,
    COALESCE(SUM(l.lotes) FILTER (WHERE NOT l.ja_cliente AND l.status_cliente = 'Migrado'), 0),
    ROUND(COALESCE(SUM(l.receita) FILTER (WHERE NOT l.ja_cliente AND l.status_cliente = 'Migrado'), 0), 2),
    COALESCE(SUM(l.contatos), 0)::integer,
    COALESCE(SUM(l.contatos) FILTER (WHERE l.status = 'Ganho'), 0)::integer,
    COUNT(*) FILTER (WHERE l.status = 'Ganho' AND l.contatos > 0)::integer,
    COUNT(*) FILTER (WHERE l.destino = 'contato')::integer,
    COUNT(*) FILTER (WHERE l.destino = 'perdido')::integer,
    COUNT(*) FILTER (WHERE l.destino = 'aberta')::integer,
    COUNT(*) FILTER (WHERE l.destino = 'aberta' AND l.status_cliente IS DISTINCT FROM 'Migrado')::integer
  FROM meses m
  LEFT JOIN l ON l.mes_lead = m.mes_ref
  WHERE public.acesso_ok()
  GROUP BY m.mes_ref
  ORDER BY m.mes_ref;
$$;

-- 9. funil_safra_por: o texto da S50 com as trocas marcadas com S66 -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.funil_safra_por(p_campo text, p_mes_ref date DEFAULT NULL, p_meses integer DEFAULT 12)
RETURNS TABLE(
  grupo text, recebidos integer, contatados integer, perdidos integer, ganhos integer, em_aberto integer,
  ja_clientes integer, viraram_clientes integer, ativados integer, em_processamento integer, recusaram integer,
  com_giro integer, lotes numeric, receita numeric, contatos integer, contatos_ganhos integer, ganhos_contatados integer,
  em_contato integer, perdidos_funil integer, contas_abertas integer, contas_em_abertura integer
)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  WITH cfg AS MATERIALIZED (
    SELECT COALESCE(p_mes_ref, date_trunc('month', public.brasil_hoje())::date) AS mes_ref,
           (COALESCE(p_mes_ref, date_trunc('month', public.brasil_hoje())::date) - ((GREATEST(p_meses, 1) - 1) || ' months')::interval)::date AS d_ini
  ),
  ct AS MATERIALIZED (
    SELECT c.lead_id, COUNT(*)::integer AS n FROM public.lead_contatos c GROUP BY c.lead_id
  ),
  lead AS MATERIALIZED (
    SELECT ld.id, ld.cliente_id, ld.status, COALESCE(sl.tipo, 'Aberto') AS tipo,
           (ld.ultimo_contato IS NOT NULL OR ld.status <> 'Novo') AS contatado,
           (ld.data_hora AT TIME ZONE 'America/Sao_Paulo')::date AS dia_lead,
           COALESCE(ct.n, 0) AS contatos,
           CASE WHEN p_campo = 'origem' THEN COALESCE(NULLIF(ld.origem, ''), 'Sem origem')
                WHEN p_campo = 'corretora' THEN COALESCE(NULLIF(ld.corretora, ''), 'Não informada')
                ELSE COALESCE(NULLIF(ld.responsavel, ''), 'Sem responsável') END AS grupo
    FROM public.leads ld CROSS JOIN cfg
    LEFT JOIN public.status_lead sl ON sl.status = ld.status
    LEFT JOIN ct ON ct.lead_id = ld.id
    WHERE date_trunc('month', (ld.data_hora AT TIME ZONE 'America/Sao_Paulo'))::date BETWEEN cfg.d_ini AND cfg.mes_ref
  ),
  cli AS MATERIALIZED (
    SELECT DISTINCT ON (vc.cliente_id) vc.cliente_id, vc.status, vc.data_migracao
    FROM public.v_cliente_corretora vc
    WHERE vc.cliente_id IN (SELECT lead.cliente_id FROM lead WHERE lead.cliente_id IS NOT NULL)
    ORDER BY vc.cliente_id, (vc.status = 'Migrado') DESC, (vc.status = 'Em processamento') DESC, vc.data_migracao
  ),
  -- S66 · "operou" também com negócio em ações (desde giro_acoes_desde); lotes e receita continuam só dos lotes
  giro AS MATERIALIZED (
    SELECT k.cliente_id, SUM(k.lotes) AS lotes, SUM(k.receita) AS receita, bool_or(k.acoes) AS acoes
    FROM (
      SELECT lm.cliente_id, lm.operados AS lotes, lm.receita, false AS acoes
      FROM public.lotes_mes lm
      WHERE lm.cliente_id IN (SELECT cli.cliente_id FROM cli)
      UNION ALL
      SELECT a.cliente_id, 0, 0, true
      FROM public.giro_acoes(NULL) a
      WHERE a.cliente_id IN (SELECT cli.cliente_id FROM cli)
    ) k
    GROUP BY k.cliente_id
  ),
  l AS MATERIALIZED (
    SELECT x.*,
           CASE WHEN x.ja_cliente THEN 'reativada'
                WHEN x.status = 'Ganho' OR x.status_cliente IN ('Migrado', 'Em processamento') THEN 'aberta'
                WHEN x.status = 'Perdido' OR x.status_cliente = 'Recusou' THEN 'perdido'
                ELSE 'contato' END AS destino
    FROM (
      SELECT lead.*, c.status AS status_cliente,
             COALESCE(c.status = 'Migrado' AND c.data_migracao IS NOT NULL AND c.data_migracao < lead.dia_lead, false) AS ja_cliente,
             g.lotes, g.receita, COALESCE(g.acoes, false) AS acoes
      FROM lead
      LEFT JOIN cli c ON c.cliente_id = lead.cliente_id
      LEFT JOIN giro g ON g.cliente_id = lead.cliente_id
    ) x
  )
  SELECT l.grupo,
    COUNT(*)::integer,
    COUNT(*) FILTER (WHERE l.contatado)::integer,
    COUNT(*) FILTER (WHERE l.status = 'Perdido')::integer,
    COUNT(*) FILTER (WHERE l.status = 'Ganho')::integer,
    COUNT(*) FILTER (WHERE l.tipo = 'Aberto')::integer,
    COUNT(*) FILTER (WHERE l.ja_cliente)::integer,
    COUNT(*) FILTER (WHERE NOT l.ja_cliente AND (l.status = 'Ganho' OR l.status_cliente IS NOT NULL))::integer,
    COUNT(*) FILTER (WHERE NOT l.ja_cliente AND l.status_cliente = 'Migrado')::integer,
    COUNT(*) FILTER (WHERE NOT l.ja_cliente AND l.status_cliente = 'Em processamento')::integer,
    COUNT(*) FILTER (WHERE NOT l.ja_cliente AND l.status_cliente = 'Recusou')::integer,
    COUNT(*) FILTER (WHERE NOT l.ja_cliente AND l.status_cliente = 'Migrado' AND (COALESCE(l.lotes, 0) > 0 OR l.acoes))::integer,
    COALESCE(SUM(l.lotes) FILTER (WHERE NOT l.ja_cliente AND l.status_cliente = 'Migrado'), 0),
    ROUND(COALESCE(SUM(l.receita) FILTER (WHERE NOT l.ja_cliente AND l.status_cliente = 'Migrado'), 0), 2),
    COALESCE(SUM(l.contatos), 0)::integer,
    COALESCE(SUM(l.contatos) FILTER (WHERE l.status = 'Ganho'), 0)::integer,
    COUNT(*) FILTER (WHERE l.status = 'Ganho' AND l.contatos > 0)::integer,
    COUNT(*) FILTER (WHERE l.destino = 'contato')::integer,
    COUNT(*) FILTER (WHERE l.destino = 'perdido')::integer,
    COUNT(*) FILTER (WHERE l.destino = 'aberta')::integer,
    COUNT(*) FILTER (WHERE l.destino = 'aberta' AND l.status_cliente IS DISTINCT FROM 'Migrado')::integer
  FROM l
  WHERE public.acesso_ok()
  GROUP BY l.grupo
  ORDER BY 2 DESC, 1;
$$;

-- 10. painel_mensal: o texto da S32 com as trocas marcadas com S66 ---------------------------------------------------------
CREATE OR REPLACE FUNCTION public.painel_mensal(p_corretora text, p_mes_ref date DEFAULT NULL, p_meses integer DEFAULT 12)
RETURNS TABLE(
  mes_ref date, migrados_acumulados integer, novas_migracoes integer, entradas integer, clientes_ativos integer,
  lotes numeric, zerados numeric, receita_corretagem numeric, receita_zeragem numeric, receita numeric,
  incentivo numeric, clientes_pontuando integer, clientes_com_faixa integer,
  posicao numeric, acoes_operacoes integer, receita_acoes numeric
)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  WITH cfg AS MATERIALIZED (SELECT COALESCE(p_mes_ref, public.mes_referencia(p_corretora)) AS mes_ref),
  meses AS MATERIALIZED (
    SELECT (cfg.mes_ref - (n || ' months')::interval)::date AS mes_ref
    FROM cfg, generate_series(0, GREATEST(p_meses, 1) - 1) AS n
  ),
  mig AS MATERIALIZED (
    SELECT vc.cliente_id, vc.data_migracao
    FROM public.v_cliente_corretora vc
    WHERE vc.corretora = p_corretora AND vc.status = 'Migrado' AND vc.data_migracao IS NOT NULL
  ),
  ent AS (
    SELECT date_trunc('month', m.data_entrada)::date AS mes_ref, COUNT(*)::integer AS n
    FROM public.cliente_corretora m WHERE m.corretora = p_corretora AND m.data_entrada IS NOT NULL
    GROUP BY 1
  ),
  giro AS (
    SELECT lm.mes_ref, COUNT(DISTINCT lm.cliente_id) FILTER (WHERE lm.operados > 0) AS ativos,
           SUM(lm.operados) AS lotes, SUM(lm.zerados) AS zerados,
           SUM(lm.receita_corretagem) AS rc, SUM(lm.receita_zeragem) AS rz,
           SUM(lm.posicao) AS posicao, SUM(lm.acoes_operacoes) AS acoes_op, SUM(lm.receita_acoes) AS r_ac
    FROM public.lotes_mes lm
    WHERE lm.corretora = p_corretora AND lm.mes_ref IN (SELECT m.mes_ref FROM meses m)
    GROUP BY lm.mes_ref
  ),
  -- S66 · cliente ativo no mês: com lote de futuro ou com negócio em ações (desde giro_acoes_desde)
  ativos AS (
    SELECT k.mes_ref, COUNT(DISTINCT k.cliente_id)::integer AS n
    FROM (
      SELECT lm.mes_ref, lm.cliente_id FROM public.lotes_mes lm
      WHERE lm.corretora = p_corretora AND lm.operados > 0 AND lm.mes_ref IN (SELECT m.mes_ref FROM meses m)
      UNION
      SELECT date_trunc('month', a.data)::date, a.cliente_id FROM public.giro_acoes(p_corretora) a
      WHERE date_trunc('month', a.data)::date IN (SELECT m.mes_ref FROM meses m)
    ) k
    GROUP BY 1
  ),
  inc AS (
    SELECT h.mes_ref, h.incentivo, h.clientes_pontuando, h.clientes_com_faixa
    FROM public.incentivo_historico(p_corretora, (SELECT mes_ref FROM cfg), p_meses) h
  )
  SELECT m.mes_ref,
    (SELECT COUNT(*) FROM mig WHERE mig.data_migracao < m.mes_ref + INTERVAL '1 month')::integer,
    (SELECT COUNT(*) FROM mig WHERE date_trunc('month', mig.data_migracao)::date = m.mes_ref)::integer,
    COALESCE(e.n, 0),
    COALESCE(av.n, 0)::integer,
    COALESCE(g.lotes, 0), COALESCE(g.zerados, 0),
    ROUND(COALESCE(g.rc, 0), 2), ROUND(COALESCE(g.rz, 0), 2), ROUND(COALESCE(g.rc, 0) + COALESCE(g.rz, 0) + COALESCE(g.r_ac, 0), 2),
    COALESCE(i.incentivo, 0), COALESCE(i.clientes_pontuando, 0), COALESCE(i.clientes_com_faixa, 0),
    COALESCE(g.posicao, 0), COALESCE(g.acoes_op, 0)::integer, ROUND(COALESCE(g.r_ac, 0), 2)
  FROM meses m
  LEFT JOIN giro g ON g.mes_ref = m.mes_ref
  LEFT JOIN inc i ON i.mes_ref = m.mes_ref
  LEFT JOIN ent e ON e.mes_ref = m.mes_ref
  LEFT JOIN ativos av ON av.mes_ref = m.mes_ref
  WHERE public.acesso_ok()
  ORDER BY m.mes_ref;
$$;

-- 11. painel_resumo: o texto da S46 com as trocas marcadas com S66 ---------------------------------------------------------
CREATE OR REPLACE FUNCTION public.painel_resumo(p_corretora text, p_mes_ref date DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  WITH cl AS MATERIALIZED (SELECT * FROM public.clientes_lista(p_corretora, p_mes_ref)),
  -- S66 · ativo no mês: girou nele, com lote de futuro ou com negócio em ações (desde giro_acoes_desde); para
  -- quem só tem lote é o mesmo que lotes_mes > 0
  tot AS (
    SELECT
      COUNT(*)::integer AS levados,
      COALESCE(SUM(n_contas), 0)::integer AS contas,
      COUNT(*) FILTER (WHERE status = 'Migrado')::integer AS migrados,
      COUNT(*) FILTER (WHERE status = 'Em processamento')::integer AS em_processamento,
      COUNT(*) FILTER (WHERE status = 'Recusou')::integer AS recusaram,
      COUNT(*) FILTER (WHERE lotes_mes > 0 OR meses_sem_giro = 0)::integer AS ativos,
      COALESCE(SUM(lotes_mes), 0) AS lotes_mes,
      COALESCE(SUM(zerados_mes), 0) AS zerados_mes,
      ROUND(COALESCE(SUM(receita_mes), 0), 2) AS receita_mes,
      COALESCE(SUM(lotes_12m), 0) AS lotes_12m,
      ROUND(COALESCE(SUM(receita_12m), 0), 2) AS receita_12m,
      COUNT(*) FILTER (WHERE situacao = 'Nunca girou')::integer AS nunca_giraram,
      COUNT(*) FILTER (WHERE situacao = 'Inativo')::integer AS inativos,
      COUNT(*) FILTER (WHERE situacao = 'Ativo')::integer AS ativos_sit,
      COUNT(*) FILTER (WHERE array_length(alertas, 1) > 0)::integer AS com_alertas,
      COUNT(*) FILTER (WHERE status = 'Migrado' AND data_migracao IS NULL)::integer AS migrados_sem_data,
      COUNT(*) FILTER (WHERE n_contas > 1)::integer AS multi_conta,
      COUNT(*) FILTER (WHERE receita_mes > 0)::integer AS com_receita,
      AVG(dias_ate_migrar) AS media_dias_migrar,
      COUNT(*) FILTER (WHERE risco IS NOT NULL)::integer AS em_risco,
      COUNT(*) FILTER (WHERE nivel = 'Alto')::integer AS nivel_alto,
      COUNT(*) FILTER (WHERE nivel = 'Médio')::integer AS nivel_medio,
      COUNT(*) FILTER (WHERE nivel = 'Baixo')::integer AS nivel_baixo,
      COUNT(*) FILTER (WHERE risco IS NOT NULL AND nivel = 'Alto')::integer AS em_risco_alto
    FROM cl
  ),
  por AS (
    SELECT 'assessor' AS tipo, COALESCE(assessor_nome, 'Sem assessor') AS grupo, * FROM cl
    UNION ALL
    SELECT 'responsavel', COALESCE(responsavel, 'Sem responsável'), * FROM cl
  ),
  grupos AS (
    SELECT tipo, grupo, MAX(responsavel) AS responsavel,
      COUNT(*)::integer AS levados,
      COUNT(*) FILTER (WHERE status = 'Migrado')::integer AS migrados,
      COUNT(*) FILTER (WHERE status = 'Em processamento')::integer AS em_processamento,
      COUNT(*) FILTER (WHERE status = 'Recusou')::integer AS recusaram,
      COUNT(*) FILTER (WHERE lotes_mes > 0 OR meses_sem_giro = 0)::integer AS ativos,
      COALESCE(SUM(lotes_mes), 0) AS lotes_mes,
      ROUND(COALESCE(SUM(receita_mes), 0), 2) AS receita_mes,
      COALESCE(SUM(lotes_12m), 0) AS lotes_12m,
      ROUND(COALESCE(SUM(receita_12m), 0), 2) AS receita_12m,
      COUNT(*) FILTER (WHERE receita_mes > 0)::integer AS com_receita
    FROM por
    GROUP BY tipo, grupo
  ),
  sem_giro AS (
    SELECT cliente_id, nome, responsavel, data_migracao, telefone
    FROM cl WHERE situacao = 'Nunca girou'
    ORDER BY data_migracao DESC NULLS LAST, nome
    LIMIT 15
  ),
  em_risco AS (
    -- os de nível mais alto primeiro (maior média de lotes dos 3 meses anteriores)
    SELECT cliente_id, nome, responsavel, telefone, risco, lotes_mes, lotes_mes_anterior, lotes_media_3m, receita_12m, ultimo_giro, dias_sem_giro, nivel,
           CASE nivel WHEN 'Alto' THEN 1 WHEN 'Médio' THEN 2 WHEN 'Baixo' THEN 3 ELSE 4 END AS ordem_nivel
    FROM cl WHERE risco IS NOT NULL
    ORDER BY ordem_nivel, lotes_media_3m DESC, receita_12m DESC, nome
    LIMIT 12
  )
  SELECT jsonb_build_object(
    'resumo', (SELECT to_jsonb(t) FROM tot t),
    'grupos', (SELECT COALESCE(jsonb_agg(to_jsonb(g) ORDER BY g.tipo, g.lotes_mes DESC, g.levados DESC, g.grupo), '[]'::jsonb) FROM grupos g),
    'sem_giro', (SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.data_migracao DESC NULLS LAST, s.nome), '[]'::jsonb) FROM sem_giro s),
    'em_risco', (SELECT COALESCE(jsonb_agg(to_jsonb(e) - 'ordem_nivel' ORDER BY e.ordem_nivel, e.lotes_media_3m DESC, e.receita_12m DESC, e.nome), '[]'::jsonb) FROM em_risco e)
  )
  WHERE public.acesso_ok();
$$;

-- 12. painel_kpis: o texto da S44 com as trocas marcadas com S66 -----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.painel_kpis(p_corretora text, p_mes_ref date DEFAULT NULL)
RETURNS TABLE(
  mes_ref date, clientes_levados integer, total_contas integer, migrados integer, em_processamento integer, recusaram integer,
  ativos_mes integer, lotes_mes numeric, zerados_mes numeric, receita_mes numeric, incentivo_mes numeric, clientes_com_faixa integer,
  migrados_sem_giro integer, inativos integer, com_alertas integer, migrados_sem_data integer, multi_conta integer,
  linhas_nao_cadastradas integer, lotes_nao_cadastrados numeric, ultima_data date,
  lotes_12m numeric, receita_12m numeric, posicao_mes numeric, acoes_operacoes_mes integer, receita_acoes_mes numeric,
  em_risco integer
)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  WITH cfg AS MATERIALIZED (SELECT COALESCE(p_mes_ref, public.mes_referencia(p_corretora)) AS mes_ref),
  cl AS (SELECT * FROM public.clientes_lista(p_corretora, (SELECT mes_ref FROM cfg))),
  inc AS (
    SELECT COALESCE(SUM(valor_incentivo), 0) AS total, COUNT(*) FILTER (WHERE valor_incentivo > 0)::integer AS com_faixa
    FROM public.incentivo_mes(p_corretora, (SELECT mes_ref FROM cfg))
  ),
  nc AS (
    SELECT COUNT(*)::integer AS linhas, COALESCE(SUM(CASE WHEN zeragem OR posicao OR acoes THEN 0 ELSE qtd END), 0) AS lotes
    FROM public.lotes WHERE corretora = p_corretora AND cliente_id IS NULL AND conta_para_receita
  ),
  extra AS (
    SELECT COALESCE(SUM(lm.posicao), 0) AS posicao, COALESCE(SUM(lm.acoes_operacoes), 0)::integer AS acoes_op,
           ROUND(COALESCE(SUM(lm.receita_acoes), 0), 2) AS r_ac
    FROM public.lotes_mes lm, cfg
    WHERE lm.corretora = p_corretora AND lm.mes_ref = cfg.mes_ref
  )
  SELECT cfg.mes_ref,
    COUNT(cl.cliente_id)::integer,
    COALESCE(SUM(cl.n_contas), 0)::integer,
    COUNT(*) FILTER (WHERE cl.status = 'Migrado')::integer,
    COUNT(*) FILTER (WHERE cl.status = 'Em processamento')::integer,
    COUNT(*) FILTER (WHERE cl.status = 'Recusou')::integer,
    COUNT(*) FILTER (WHERE cl.lotes_mes > 0 OR cl.meses_sem_giro = 0)::integer,   -- S66 · ativo: lote de futuro ou negócio em ações no mês
    COALESCE(SUM(cl.lotes_mes), 0), COALESCE(SUM(cl.zerados_mes), 0), COALESCE(SUM(cl.receita_mes), 0),
    (SELECT total FROM inc), (SELECT com_faixa FROM inc),
    COUNT(*) FILTER (WHERE cl.situacao = 'Nunca girou')::integer,
    COUNT(*) FILTER (WHERE cl.situacao = 'Inativo')::integer,
    COUNT(*) FILTER (WHERE array_length(cl.alertas, 1) > 0)::integer,
    COUNT(*) FILTER (WHERE cl.status = 'Migrado' AND cl.data_migracao IS NULL)::integer,
    COUNT(*) FILTER (WHERE cl.n_contas > 1)::integer,
    (SELECT linhas FROM nc), (SELECT lotes FROM nc),
    (SELECT MAX(data) FROM public.lotes WHERE corretora = p_corretora),
    COALESCE(SUM(cl.lotes_12m), 0), ROUND(COALESCE(SUM(cl.receita_12m), 0), 2),
    (SELECT posicao FROM extra), (SELECT acoes_op FROM extra), (SELECT r_ac FROM extra),
    COUNT(*) FILTER (WHERE cl.risco IS NOT NULL)::integer
  FROM cfg LEFT JOIN cl ON true
  GROUP BY cfg.mes_ref;
$$;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só, que é o que o SQL Editor mostra): clientes com negócio em ações desde
-- novembro/26 em cada corretora (no BTG, das linhas de ação dos lotes; na Genial, dos arquivos BOVESPA
-- importados) e quantos deles nunca tiveram lote de futuro
SELECT
  (SELECT COUNT(DISTINCT cliente_id) FROM public.giro_acoes('BTG')) AS btg_com_acoes,
  (SELECT COUNT(DISTINCT g.cliente_id) FROM public.giro_acoes('BTG') g
    WHERE NOT EXISTS (SELECT 1 FROM public.lotes l WHERE l.corretora = 'BTG' AND l.cliente_id = g.cliente_id
                        AND NOT l.zeragem AND NOT l.posicao AND NOT l.acoes AND l.qtd > 0)) AS btg_so_acoes,
  (SELECT COUNT(DISTINCT cliente_id) FROM public.giro_acoes('GENIAL')) AS genial_com_acoes;
