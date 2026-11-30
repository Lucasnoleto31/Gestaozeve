-- ============================================================================
-- S71 · Ativação: os primeiros giros de cada cliente migrado (dias até o giro e safra de migração em Ativados)
-- Pode rodar mais de uma vez. Roda em segundos. Só cria uma função de leitura: nenhuma tabela, função ou regra que
-- já existe muda e nada é gravado. NÃO depende das S65 a S70 e não mexe em nada delas.
--
-- Lucas, 29/11/2026 (resumo do pedido): "Dias até o giro" (da migração da conta ao primeiro lote, só para a
-- "Primeira operação") na aba Ativados, a mediana por responsável e o bloco "Por safra de migração" (12 meses). E,
-- perguntado sobre quem já operava antes de a conta migrar: fica FORA da mediana.
--
-- O que este script faz:
--   1. ativacao_primeiros_giros(corretora): uma linha por cliente com a conta migrada (status Migrado com data de
--      migração: os mesmos que o Painel conta em "Novas migrações"), com
--        · data_migracao: a migração usada (a da ficha ou, sem ela, a da conta: a mesma de todo o sistema);
--        · primeiro_lote_bruto: o primeiro dia com lote do cliente na corretora (com quantidade), sem nenhum outro
--          filtro: inclusive o que não conta para a receita (no BTG, o de antes da migração), a zeragem, a posição e
--          as ações;
--        · primeiro_giro: o primeiro giro da história (o lote que conta para a receita, sem zeragem, posição nem
--          ação, com quantidade: o mesmo giro de Clientes e da Ativação);
--        · primeiro_giro_pos_migracao: o primeiro giro no dia da migração ou depois.
--      Só entram os clientes que migraram a partir do mês do primeiro lote guardado da corretora (na Genial,
--      janeiro/26): de quem migrou antes não há como saber o primeiro giro.
--      Com a S66 no banco, o dia com negócio em ações também conta como giro, como no resto do sistema (o "em tudo"
--      de 27/11/2026); sem ela, só os lotes. A função confere isso a cada chamada: rodar a S66 (ou desfazê-la) depois
--      não pede rodar esta de novo.
--   2. Permissões: como as funções de leitura das S66 a S68, só o servidor do aplicativo chama.
--
-- O que NÃO muda: lotes, status, a lista da Ativação, quem é Ativado, contatos, comissões, receita e risco.
-- Sem este script o aplicativo continua funcionando: a coluna "Dias até o giro" e a mediana por responsável já
-- aparecem (só que o cliente com lote anterior à migração que não conta para a receita só sai da conta com ela), e
-- o bloco "Por safra de migração" e a comparação com o mês anterior na frase da aba não aparecem.
-- Para desfazer este script: supabase-s71-primeiros-giros-desfazer.sql.
-- ============================================================================

-- 1. Os primeiros giros de cada cliente migrado ----------------------------------------------------------------
-- Para cada cliente, três buscas pelo primeiro dia no índice de lotes por corretora, cliente e dia
-- (lotes_cliente_data_idx). A função é plpgsql para só olhar a S66 quando ela existe: o comando que a usa só é
-- lido na primeira vez que roda. Os nomes das colunas devolvidas também são nomes de colunas das tabelas lidas:
-- por isso tudo vai com o nome da tabela na frente, e use_column desempata o que sobrar.
DROP FUNCTION IF EXISTS public.ativacao_primeiros_giros(text);
CREATE FUNCTION public.ativacao_primeiros_giros(p_corretora text)
RETURNS TABLE(cliente_id uuid, data_migracao date, primeiro_lote_bruto date, primeiro_giro date, primeiro_giro_pos_migracao date)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_desde date;
BEGIN
  IF NOT public.acesso_ok() THEN
    RETURN;
  END IF;
  -- o mês do primeiro lote guardado da corretora (sem nenhum lote, não há o que devolver)
  SELECT date_trunc('month', MIN(l.data))::date INTO v_desde FROM public.lotes l WHERE l.corretora = p_corretora;
  IF v_desde IS NULL THEN
    RETURN;
  END IF;

  IF to_regprocedure('public.giro_acoes(text)') IS NULL THEN
    -- sem a S66: o giro é só o dos lotes
    RETURN QUERY
    WITH cli AS MATERIALIZED (
      SELECT vc.cliente_id AS id, vc.data_migracao AS migracao
      FROM public.v_cliente_corretora vc
      WHERE vc.corretora = p_corretora AND vc.status = 'Migrado' AND vc.data_migracao >= v_desde
    )
    SELECT c.id, c.migracao,
           (SELECT MIN(l.data) FROM public.lotes l
             WHERE l.corretora = p_corretora AND l.cliente_id = c.id AND l.qtd > 0),
           (SELECT MIN(l.data) FROM public.lotes l
             WHERE l.corretora = p_corretora AND l.cliente_id = c.id AND l.conta_para_receita
               AND NOT l.zeragem AND NOT l.posicao AND NOT l.acoes AND l.qtd > 0),
           (SELECT MIN(l.data) FROM public.lotes l
             WHERE l.corretora = p_corretora AND l.cliente_id = c.id AND l.data >= c.migracao AND l.conta_para_receita
               AND NOT l.zeragem AND NOT l.posicao AND NOT l.acoes AND l.qtd > 0)
    FROM cli c
    ORDER BY c.id;
  ELSE
    -- com a S66: o primeiro giro é o primeiro dia com lote ou com negócio em ações (giro_acoes); LEAST ignora o lado
    -- que vier vazio. O primeiro lote bruto continua só dos lotes.
    RETURN QUERY
    WITH cli AS MATERIALIZED (
      SELECT vc.cliente_id AS id, vc.data_migracao AS migracao
      FROM public.v_cliente_corretora vc
      WHERE vc.corretora = p_corretora AND vc.status = 'Migrado' AND vc.data_migracao >= v_desde
    ),
    ac AS MATERIALIZED (
      SELECT c.id, MIN(a.data) AS primeiro, MIN(a.data) FILTER (WHERE a.data >= c.migracao) AS primeiro_pos
      FROM public.giro_acoes(p_corretora) a
      JOIN cli c ON c.id = a.cliente_id
      GROUP BY c.id
    ),
    lt AS (
      SELECT c.id, c.migracao,
             (SELECT MIN(l.data) FROM public.lotes l
               WHERE l.corretora = p_corretora AND l.cliente_id = c.id AND l.qtd > 0) AS bruto,
             (SELECT MIN(l.data) FROM public.lotes l
               WHERE l.corretora = p_corretora AND l.cliente_id = c.id AND l.conta_para_receita
                 AND NOT l.zeragem AND NOT l.posicao AND NOT l.acoes AND l.qtd > 0) AS giro,
             (SELECT MIN(l.data) FROM public.lotes l
               WHERE l.corretora = p_corretora AND l.cliente_id = c.id AND l.data >= c.migracao AND l.conta_para_receita
                 AND NOT l.zeragem AND NOT l.posicao AND NOT l.acoes AND l.qtd > 0) AS giro_pos
      FROM cli c
    )
    SELECT x.id, x.migracao, x.bruto, LEAST(x.giro, ac.primeiro), LEAST(x.giro_pos, ac.primeiro_pos)
    FROM lt x
    LEFT JOIN ac ON ac.id = x.id
    ORDER BY x.id;
  END IF;
END;
$$;

-- 2. Permissões (as das funções de leitura da S66 a S68) e recarga do esquema da API ---------------------------
-- Só o servidor do aplicativo (service_role) chama; quem está logado no navegador não.
REVOKE ALL ON FUNCTION public.ativacao_primeiros_giros(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ativacao_primeiros_giros(text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ativacao_primeiros_giros(text) TO service_role;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só, que é o que o SQL Editor mostra). Tem de vir funcao = true e so_servidor = true.
-- genial_migrados tem de ser a soma das "Novas migrações" do Painel da Genial de janeiro/26 até este mês, e
-- btg_migrados a do Painel do BTG desde o primeiro mês de lotes dele. *_operavam_antes = quantos desses já tinham
-- lote ou giro antes da migração (ficam fora da conta dos dias até o giro).
SELECT
  to_regprocedure('public.ativacao_primeiros_giros(text)') IS NOT NULL AS funcao,
  (NOT has_function_privilege('anon', 'public.ativacao_primeiros_giros(text)', 'EXECUTE')
   AND NOT has_function_privilege('authenticated', 'public.ativacao_primeiros_giros(text)', 'EXECUTE')) AS so_servidor,
  (SELECT COUNT(*) FROM public.ativacao_primeiros_giros('GENIAL')) AS genial_migrados,
  (SELECT COUNT(*) FROM public.ativacao_primeiros_giros('GENIAL') g
    WHERE g.primeiro_lote_bruto < g.data_migracao OR g.primeiro_giro < g.data_migracao) AS genial_operavam_antes,
  (SELECT COUNT(*) FROM public.ativacao_primeiros_giros('BTG')) AS btg_migrados,
  (SELECT COUNT(*) FROM public.ativacao_primeiros_giros('BTG') g
    WHERE g.primeiro_lote_bruto < g.data_migracao OR g.primeiro_giro < g.data_migracao) AS btg_operavam_antes;
