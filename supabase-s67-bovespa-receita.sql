-- ============================================================================
-- S67 · Receita de Bovespa por cliente, conta e mês (para Receita, ficha, Painel, Início e comissões)
-- Pode rodar mais de uma vez. Roda em segundos. Rodar DEPOIS da S65 e da S66 (usa bovespa_negocios e eh_bolsa).
--
-- Lucas, 27/11/2026: na Genial, a receita de Bovespa é "0,5% do volume", desde novembro/26; ela entra na
-- Receita, na ficha, no Início, no Painel e nas comissões. No BTG a receita de ações já está nos lotes (R$ 9 por
-- day trade até o Fechamento; depois, o que o BTG pagou em BOLSA): ali o Bovespa é só a parte dela que vem de
-- papel de bolsa, mostrada à parte. Plano aprovado em 27/11/2026 ("Pode começar").
--
-- O que este script faz:
--   1. Trava: para logo no começo se a S65 ou a S66 ainda não rodaram.
--   2. bovespa_mensal(corretora, início, fim, cliente): uma linha por mês, cliente e conta, com
--      - volume: o financeiro dos negócios do arquivo BOVESPA (bovespa_negocios), com o mesmo corte de migração
--        do giro em ações (S66: onde a receita conta só depois da migração, o negócio de antes fica de fora; a
--        Genial não tem esse corte);
--      - negocios e ultimo_dia: os negócios em ações e o último dia com negócio. Na Genial vêm só do arquivo
--        BOVESPA (ela não tem ação nos lotes); no BTG, das linhas de ação e de posição dos lotes (os mesmos
--        negócios em ações do giro da S66);
--      - receita_bolsa: a receita das linhas de ação e de posição dos lotes que são papel de bolsa (a mesma
--        régua eh_bolsa do giro em ações). É uma parte da "receita fixa" de hoje (lotes_mes.receita_acoes).
--      As linhas sem cliente também vêm (cliente vazio), para o total da corretora bater com o Painel.
--      O percentual da Genial (0,5 %) não fica aqui: o aplicativo aplica a regra de Parâmetros em cada linha.
--   3. Permissão: só o servidor do aplicativo (service_role), como giro_acoes_dias.
--
-- O que NÃO muda: nenhuma função, tabela ou número de hoje (lotes, receita, status, Ativação, comissões).
-- Conferência no fim: lotes da Genial que sejam papel de bolsa (tem de ser 0, senão o mesmo negócio entraria
-- como corretagem e como Bovespa), meses do BTG em que a parte de bolsa passa da receita fixa (tem de ser 0) e
-- o volume da Genial pela função contra o da tabela (iguais).
-- Para desfazer este script: supabase-s67-bovespa-receita-desfazer.sql.
-- ============================================================================

-- 1. Trava: a S65 (bovespa_negocios) e a S66 (eh_bolsa) têm de estar aplicadas -------------------------
DO $$
BEGIN
  IF to_regclass('public.bovespa_negocios') IS NULL OR to_regprocedure('public.eh_bolsa(text, date)') IS NULL THEN
    RAISE EXCEPTION 'Rode antes a S65 (supabase-s65-bovespa-consorcio-seguro.sql) e a S66 (supabase-s66-giro-acoes.sql)';
  END IF;
END $$;

-- 2. Bovespa por mês, cliente e conta -----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bovespa_mensal(p_corretora text, p_inicio date DEFAULT NULL, p_fim date DEFAULT NULL, p_cliente_id uuid DEFAULT NULL)
RETURNS TABLE(mes_ref date, cliente_id uuid, conta_id uuid, volume numeric, negocios integer, ultimo_dia date, receita_bolsa numeric)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH cfg AS MATERIALIZED (
    SELECT upper(COALESCE(public.param(p_corretora, 'receita_desde_migracao'), 'NAO')) = 'SIM' AS desde_migracao
    WHERE public.acesso_ok()
  ),
  -- migração de cada cliente, onde a receita conta só depois dela (a mais recente, se houver duas)
  mig AS MATERIALIZED (
    SELECT vc.cliente_id, MAX(vc.data_migracao) AS data_migracao
    FROM public.v_cliente_corretora vc CROSS JOIN cfg
    WHERE cfg.desde_migracao AND vc.corretora = p_corretora AND vc.data_migracao IS NOT NULL
    GROUP BY 1
  ),
  x AS (
    -- os negócios do arquivo BOVESPA (volume em R$)
    SELECT date_trunc('month', b.data)::date AS mes_ref, b.cliente_id, b.conta_id, b.volume, 1 AS negocio, b.data,
           0::numeric AS receita
    FROM public.bovespa_negocios b
    CROSS JOIN cfg
    LEFT JOIN mig m ON m.cliente_id = b.cliente_id
    WHERE b.corretora = p_corretora
      AND (p_inicio IS NULL OR b.data >= p_inicio) AND (p_fim IS NULL OR b.data <= p_fim)
      AND (p_cliente_id IS NULL OR b.cliente_id = p_cliente_id)
      AND (m.data_migracao IS NULL OR b.data >= m.data_migracao)
    UNION ALL
    -- as linhas de ação e de posição dos lotes que são papel de bolsa (a receita delas já está nos lotes)
    SELECT date_trunc('month', l.data)::date, l.cliente_id, l.conta_id, 0::numeric, 1, l.data, COALESCE(l.tarifa, 0)
    FROM public.lotes l
    CROSS JOIN cfg
    WHERE l.corretora = p_corretora AND l.conta_para_receita AND (l.acoes OR l.posicao)
      AND (p_inicio IS NULL OR l.data >= p_inicio) AND (p_fim IS NULL OR l.data <= p_fim)
      AND (p_cliente_id IS NULL OR l.cliente_id = p_cliente_id)
      AND public.eh_bolsa(l.ativo, l.data)
  )
  SELECT x.mes_ref, x.cliente_id, x.conta_id,
         ROUND(SUM(x.volume), 2), SUM(x.negocio)::integer, MAX(x.data), ROUND(SUM(x.receita), 2)
  FROM x
  GROUP BY 1, 2, 3
  ORDER BY 1, 2, 3
$$;

-- 3. Permissão: só o servidor do aplicativo -------------------------------------------------------------
REVOKE ALL ON FUNCTION public.bovespa_mensal(text, date, date, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bovespa_mensal(text, date, date, uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bovespa_mensal(text, date, date, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só, que é o que o SQL Editor mostra)
SELECT
  (SELECT COUNT(*) FROM public.lotes l WHERE l.corretora = 'GENIAL' AND public.eh_bolsa(l.ativo, l.data)) AS genial_lotes_de_bolsa_tem_de_ser_0,
  -- cada linha da função arredonda a centavos: a folga é de meio centavo por linha
  (SELECT COUNT(*) FROM (
     SELECT b.mes_ref, SUM(b.receita_bolsa) AS bolsa, COUNT(*) AS n FROM public.bovespa_mensal('BTG') b GROUP BY 1
   ) f
   LEFT JOIN (SELECT lm.mes_ref, SUM(lm.receita_acoes) AS fixa FROM public.lotes_mes lm WHERE lm.corretora = 'BTG' GROUP BY 1) a
     ON a.mes_ref = f.mes_ref
   WHERE f.bolsa > COALESCE(a.fixa, 0) + 0.005 * f.n) AS btg_meses_bolsa_acima_da_fixa_tem_de_ser_0,
  (SELECT ROUND(COALESCE(SUM(b.receita_bolsa), 0), 2) FROM public.bovespa_mensal('BTG') b) AS btg_receita_de_bolsa,
  (SELECT ROUND(COALESCE(SUM(lm.receita_acoes), 0), 2) FROM public.lotes_mes lm WHERE lm.corretora = 'BTG') AS btg_receita_fixa,
  (SELECT ROUND(COALESCE(SUM(b.volume), 0), 2) FROM public.bovespa_mensal('GENIAL') b) AS genial_volume_pela_funcao,
  (SELECT ROUND(COALESCE(SUM(n.volume), 0), 2) FROM public.bovespa_negocios n WHERE n.corretora = 'GENIAL') AS genial_volume_na_tabela;
