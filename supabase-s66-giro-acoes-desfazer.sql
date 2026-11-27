-- ============================================================================
-- S66 (desfazer) · Negócio em ações deixa de contar como giro (volta ao que era antes da S66)
-- Pode rodar mais de uma vez. Desfaz por inteiro o supabase-s66-giro-acoes.sql.
--
-- Lucas, 27/11/2026: "Branch separada, migration reversível, sem merge na main sem meu ok."
--
-- O que este script faz:
--   1 a 10. Volta as dez funções ao texto de antes da S66 (clientes_lista da S52; comissao_eventos,
--      comissao_itens e funil_ativacoes_por_atendente da S54; funil_resultado da S56; funil_safra e
--      funil_safra_por da S50; painel_mensal da S32; painel_resumo da S46; painel_kpis da S44).
--   11. Apaga giro_acoes_dias, giro_acoes e eh_bolsa.
--
-- Depois dele, status, Ativação, comissão de ativação, Funil e clientes ativos do Painel e do Início voltam a olhar só os
-- lotes de futuro. Nenhum dado se perde: a S66 não grava nada, só muda contas. Os negócios em ações e o resto
-- da S65 continuam (para desfazer a S65 também, rode depois o supabase-s65-bovespa-consorcio-seguro-desfazer.sql).
-- ORDEM: se a S67 (supabase-s67-bovespa-receita.sql) estiver aplicada, rode antes o desfazer dela. Sem isso este
-- script para logo no começo, com um aviso, e não mexe em nada (a S67 usa eh_bolsa, que este script apaga).
-- ============================================================================

-- 0. Trava: a S67 usa eh_bolsa; apagar eh_bolsa com a S67 aplicada derrubaria a receita de Bovespa das telas
DO $$
BEGIN
  IF to_regprocedure('public.bovespa_mensal(text, date, date, uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'A S67 está aplicada: rode antes o supabase-s67-bovespa-receita-desfazer.sql e depois este script';
  END IF;
END $$;

-- 1. clientes_lista: o texto da S52 ------------------------------------------------------------------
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
      g.ultimo_giro, g.ultimo_mes_giro,
      CASE WHEN g.ultimo_mes_giro IS NULL THEN NULL
           ELSE ((EXTRACT(YEAR FROM cfg.mes_ref) - EXTRACT(YEAR FROM g.ultimo_mes_giro)) * 12
                + EXTRACT(MONTH FROM cfg.mes_ref) - EXTRACT(MONTH FROM g.ultimo_mes_giro))::integer END AS meses_sem_giro,
      CASE
        WHEN b.status = 'Recusou' THEN 'Recusou'
        WHEN b.status <> 'Migrado' THEN 'Em processamento'
        WHEN g.ultimo_mes_giro IS NULL THEN 'Nunca girou'
        WHEN ((EXTRACT(YEAR FROM cfg.mes_ref) - EXTRACT(YEAR FROM g.ultimo_mes_giro)) * 12
              + EXTRACT(MONTH FROM cfg.mes_ref) - EXTRACT(MONTH FROM g.ultimo_mes_giro)) >= cfg.meses_inativo
          THEN 'Inativo'
        ELSE 'Ativo'
      END AS situacao,
      ARRAY_REMOVE(ARRAY[
        CASE WHEN c.documento IS NULL THEN 'sem CPF/CNPJ' END,
        CASE WHEN c.telefone_digits IS NULL THEN 'sem telefone' END,
        CASE WHEN b.status = 'Migrado' AND b.data_migracao IS NULL THEN 'migrado sem data' END,
        CASE WHEN b.data_entrada IS NULL THEN 'sem data de entrada' END,
        CASE WHEN b.n_contas > 1 THEN b.n_contas || ' contas' END,
        CASE WHEN b.status = 'Migrado' AND g.ultimo_mes_giro IS NULL THEN 'migrado sem giro' END,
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
      CASE WHEN g.ultimo_giro IS NULL OR cfg.ultima_data IS NULL THEN NULL ELSE (cfg.ultima_data - g.ultimo_giro)::integer END AS dias_sem_giro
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
      WHEN q.status <> 'Migrado' OR (q.lotes_media_3m <= 0 AND q.lotes_mes <= 0) THEN NULL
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
  ORDER BY q.lotes_12m DESC, q.nome;
$$;

-- 2. comissao_eventos: o texto da S54 ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.comissao_eventos(p_parceiro text, p_corretora text DEFAULT NULL)
RETURNS TABLE(cliente_id uuid, nome text, corretora text, origem text, assessor_nome text, tipo text, data date, mes_ref date, valor numeric)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  WITH b AS (
    -- contas migradas do parceiro; a conta anterior ao lead e a da campanha entram sem abertura
    SELECT * FROM public.comissao_base(p_parceiro, p_corretora) WHERE status = 'Migrado' AND data_migracao IS NOT NULL
  ),
  dias AS (
    -- dias com operação (toda a história da conta), com o dia anterior para medir o intervalo
    SELECT b.cliente_id, b.corretora, d.data,
           LAG(d.data) OVER (PARTITION BY b.cliente_id, b.corretora ORDER BY d.data) AS dia_anterior
    FROM b
    JOIN LATERAL (
      SELECT DISTINCT v.data FROM public.v_lotes v
      WHERE v.cliente_id = b.cliente_id AND v.corretora = b.corretora AND v.lotes_operados > 0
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

-- 3. comissao_itens: o texto da S54 ------------------------------------------------------------------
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
           (SELECT MIN(v.data) FROM public.v_lotes v
             WHERE v.cliente_id = b.cliente_id AND v.corretora = b.corretora AND v.lotes_operados > 0
               AND v.data >= COALESCE(b.data_abertura, b.ativador_desde)) AS data_ativacao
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

-- 4. funil_ativacoes_por_atendente: o texto da S54 ---------------------------------------------------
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
  lm AS MATERIALIZED (
    SELECT x.cliente_id, x.corretora, x.mes_ref, SUM(x.operados) AS operados, SUM(x.receita) AS receita
    FROM public.lotes_mes x
    JOIN camp c ON c.cliente_id = x.cliente_id AND c.corretora = x.corretora
    GROUP BY 1, 2, 3
  ),
  hist AS MATERIALIZED (
    SELECT h.*,
           MAX(h.mes_ref) FILTER (WHERE h.operados > 0)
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
    WHERE h.operados > 0 AND h.mes_ref = cfg.mes_ref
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

-- 5. funil_resultado: o texto da S56 -----------------------------------------------------------------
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
  lm AS MATERIALIZED (
    SELECT x.cliente_id, x.corretora, x.mes_ref, SUM(x.operados) AS operados, SUM(x.receita) AS receita
    FROM public.lotes_mes x CROSS JOIN cfg
    WHERE x.cliente_id IS NOT NULL AND (cfg.corretora IS NULL OR x.corretora = cfg.corretora)
    GROUP BY 1, 2, 3
  ),
  hist AS MATERIALIZED (
    SELECT h.*,
           MAX(h.mes_ref) FILTER (WHERE h.operados > 0)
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
    WHERE h.operados > 0 AND h.mes_ref BETWEEN cfg.mes_ini AND cfg.mes_ref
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

-- 6. funil_safra: o texto da S50 ---------------------------------------------------------------------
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
  giro AS MATERIALIZED (
    SELECT lm.cliente_id, SUM(lm.operados) AS lotes, SUM(lm.receita) AS receita
    FROM public.lotes_mes lm
    WHERE lm.cliente_id IN (SELECT cli.cliente_id FROM cli)
    GROUP BY lm.cliente_id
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
             g.lotes, g.receita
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
    COUNT(*) FILTER (WHERE NOT l.ja_cliente AND l.status_cliente = 'Migrado' AND COALESCE(l.lotes, 0) > 0)::integer,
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

-- 7. funil_safra_por: o texto da S50 -----------------------------------------------------------------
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
  giro AS MATERIALIZED (
    SELECT lm.cliente_id, SUM(lm.operados) AS lotes, SUM(lm.receita) AS receita
    FROM public.lotes_mes lm
    WHERE lm.cliente_id IN (SELECT cli.cliente_id FROM cli)
    GROUP BY lm.cliente_id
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
             g.lotes, g.receita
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
    COUNT(*) FILTER (WHERE NOT l.ja_cliente AND l.status_cliente = 'Migrado' AND COALESCE(l.lotes, 0) > 0)::integer,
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

-- 8. painel_mensal: o texto da S32 -------------------------------------------------------------------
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
  inc AS (
    SELECT h.mes_ref, h.incentivo, h.clientes_pontuando, h.clientes_com_faixa
    FROM public.incentivo_historico(p_corretora, (SELECT mes_ref FROM cfg), p_meses) h
  )
  SELECT m.mes_ref,
    (SELECT COUNT(*) FROM mig WHERE mig.data_migracao < m.mes_ref + INTERVAL '1 month')::integer,
    (SELECT COUNT(*) FROM mig WHERE date_trunc('month', mig.data_migracao)::date = m.mes_ref)::integer,
    COALESCE(e.n, 0),
    COALESCE(g.ativos, 0)::integer,
    COALESCE(g.lotes, 0), COALESCE(g.zerados, 0),
    ROUND(COALESCE(g.rc, 0), 2), ROUND(COALESCE(g.rz, 0), 2), ROUND(COALESCE(g.rc, 0) + COALESCE(g.rz, 0) + COALESCE(g.r_ac, 0), 2),
    COALESCE(i.incentivo, 0), COALESCE(i.clientes_pontuando, 0), COALESCE(i.clientes_com_faixa, 0),
    COALESCE(g.posicao, 0), COALESCE(g.acoes_op, 0)::integer, ROUND(COALESCE(g.r_ac, 0), 2)
  FROM meses m
  LEFT JOIN giro g ON g.mes_ref = m.mes_ref
  LEFT JOIN inc i ON i.mes_ref = m.mes_ref
  LEFT JOIN ent e ON e.mes_ref = m.mes_ref
  WHERE public.acesso_ok()
  ORDER BY m.mes_ref;
$$;

-- 9. painel_resumo: o texto da S46 -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.painel_resumo(p_corretora text, p_mes_ref date DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  WITH cl AS MATERIALIZED (SELECT * FROM public.clientes_lista(p_corretora, p_mes_ref)),
  tot AS (
    SELECT
      COUNT(*)::integer AS levados,
      COALESCE(SUM(n_contas), 0)::integer AS contas,
      COUNT(*) FILTER (WHERE status = 'Migrado')::integer AS migrados,
      COUNT(*) FILTER (WHERE status = 'Em processamento')::integer AS em_processamento,
      COUNT(*) FILTER (WHERE status = 'Recusou')::integer AS recusaram,
      COUNT(*) FILTER (WHERE lotes_mes > 0)::integer AS ativos,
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
      COUNT(*) FILTER (WHERE lotes_mes > 0)::integer AS ativos,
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

-- 10. painel_kpis: o texto da S44 ---------------------------------------------------------------------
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
    COUNT(*) FILTER (WHERE cl.lotes_mes > 0)::integer,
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

-- 11. As funções novas saem por último (as dez acima já não as usam) ------------------------------------
DROP FUNCTION IF EXISTS public.giro_acoes_dias(text, date, date);
DROP FUNCTION IF EXISTS public.giro_acoes(text);
DROP FUNCTION IF EXISTS public.eh_bolsa(text, date);

NOTIFY pgrst, 'reload schema';

-- Conferência: as funções novas não existem mais (colunas vazias)
SELECT to_regprocedure('public.giro_acoes(text)') AS giro_acoes, to_regprocedure('public.eh_bolsa(text, date)') AS eh_bolsa;
