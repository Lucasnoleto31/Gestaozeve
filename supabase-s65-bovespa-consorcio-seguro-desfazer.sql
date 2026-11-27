-- ============================================================================
-- S65 (desfazer) · Tira do banco o Bovespa, o consórcio, o seguro e volta a regra de futuro antiga
-- Pode rodar mais de uma vez. Desfaz por inteiro o supabase-s65-bovespa-consorcio-seguro.sql.
--
-- Lucas, 27/11/2026: "Branch separada, migration reversível, sem merge na main sem meu ok."
--
-- O que este script faz:
--   1. Apaga as importações de Bovespa e de carteira (os negócios em ações saem junto).
--   2. Apaga as funções e as tabelas novas (negócios em ações, consórcios e seguros).
--   3. Volta o CHECK de importacoes.tipo para 'clientes', 'lotes' e 'leads'.
--   4. Volta recalcular_lotes ao texto da S60 e unificar_clientes ao da S61, e apaga eh_futuro.
--
-- ATENÇÃO: os negócios em ações importados e os consórcios e seguros cadastrados se perdem. Para guardar
-- antes, rode as linhas abaixo e salve cada resultado (Export, no SQL Editor):
--   SELECT * FROM public.cliente_consorcios ORDER BY inicio;
--   SELECT * FROM public.cliente_seguros ORDER BY inicio;
--   SELECT corretora, data, conta, ativo, volume FROM public.bovespa_negocios ORDER BY corretora, data;
-- Lotes, receita, status, Ativação e comissões não mudam. Se depois da S65 entrou algum FII ou BDR em day
-- trade no BTG (ele ficou como ação), rode o recálculo do BTG depois deste script para ele voltar a lote,
-- como era antes: SELECT public.recalcular_lotes('BTG');
-- Depois deste script o aplicativo continua funcionando: a importação de Bovespa e o cadastro de consórcio e
-- seguro voltam a avisar que a S65 ainda não rodou.
-- ORDEM: se a S66 (supabase-s66-giro-acoes.sql) estiver aplicada, rode antes o supabase-s66-giro-acoes-desfazer.sql;
-- se a S68 (supabase-s68-posicao-saldo.sql) estiver aplicada, rode antes o supabase-s68-posicao-saldo-desfazer.sql.
-- Sem isso este script para logo no começo, com um aviso, e não mexe em nada.
-- ============================================================================

-- 0. Trava: as contas da S66 leem bovespa_negocios e eh_futuro; apagar os dois com a S66 aplicada derrubaria
--    Clientes, ficha, Painel, Início, Ativação, Comissões e Funil. A S68 grava importações do tipo 'carteira',
--    que este script tira do CHECK: com ela aplicada, a posição ficaria sem como ser importada
DO $$
BEGIN
  IF to_regprocedure('public.giro_acoes(text)') IS NOT NULL OR to_regprocedure('public.eh_bolsa(text, date)') IS NOT NULL THEN
    RAISE EXCEPTION 'A S66 está aplicada: rode antes o supabase-s66-giro-acoes-desfazer.sql e depois este script';
  END IF;
  IF to_regclass('public.carteira_valores') IS NOT NULL THEN
    RAISE EXCEPTION 'A S68 está aplicada: rode antes o supabase-s68-posicao-saldo-desfazer.sql e depois este script';
  END IF;
END $$;

-- 1. Importações de Bovespa e de carteira (os negócios saem junto, pela chave da importação) ----------
DO $$
BEGIN
  IF to_regclass('public.importacoes') IS NOT NULL THEN
    DELETE FROM public.importacoes WHERE tipo IN ('bovespa', 'carteira');
  END IF;
END $$;

-- 2. Funções e tabelas novas -------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.importar_bovespa(text, uuid, jsonb);
DROP FUNCTION IF EXISTS public.vincular_bovespa(text, uuid);
DROP FUNCTION IF EXISTS public.bovespa_nao_cadastrados(text);
DROP TABLE IF EXISTS public.bovespa_negocios;
DROP TABLE IF EXISTS public.cliente_consorcios;
DROP TABLE IF EXISTS public.cliente_seguros;
DROP INDEX IF EXISTS public.importacoes_tipo_dia_idx;

-- 3. CHECK de importacoes.tipo como antes ------------------------------------------------------------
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
  ADD CONSTRAINT importacoes_tipo_check CHECK (tipo IN ('clientes', 'lotes', 'leads'));

-- 4a. recalcular_lotes: o texto da S60 ---------------------------------------------------------------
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
           (NOT z.zer AND NOT z.pos AND v_apenas_futuros
            AND COALESCE(upper(l2.ativo), '') !~ '^[A-Z]{3}F?[FGHJKMNQUVXZ][0-9]{2}$') AS acoes,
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

-- 4b. unificar_clientes: o texto da S61 ---------------------------------------------------------------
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

-- 4c. a regra de futuro nova sai por último (recalcular_lotes já não a usa) ------------------------------
DROP FUNCTION IF EXISTS public.eh_futuro(text, date);

NOTIFY pgrst, 'reload schema';

-- Conferência: as tabelas e funções novas não existem mais (colunas vazias) e o CHECK voltou
SELECT to_regclass('public.bovespa_negocios') AS negocios, to_regclass('public.cliente_consorcios') AS consorcios,
       to_regclass('public.cliente_seguros') AS seguros, to_regprocedure('public.eh_futuro(text, date)') AS eh_futuro,
       (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'importacoes_tipo_check') AS tipos;
