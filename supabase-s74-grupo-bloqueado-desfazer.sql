-- ============================================================================
-- Desfaz a S74 (supabase-s74-grupo-bloqueado.sql): a receita dos dias bloqueados volta a contar pela corretagem do
-- cadastro. O grupo de cada cliente (Vinculado, Não vinculado, Bloqueado) continua na ficha; os dias dos bloqueios
-- são apagados. Devolve recalcular_lotes e unificar_clientes ao texto da S65 e recalcula os lotes.
-- O aplicativo continua funcionando: grava o grupo e a receita não muda.
-- ============================================================================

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

-- só as corretoras que tiveram bloqueio precisam ser recalculadas
DO $$
DECLARE c text;
BEGIN
  IF to_regclass('public.corretagem_bloqueios') IS NOT NULL THEN
    FOR c IN SELECT DISTINCT corretora FROM public.corretagem_bloqueios LOOP PERFORM public.recalcular_lotes(c, NULL); END LOOP;
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.definir_grupo_corretagem(text, uuid, text, date);
DROP TABLE IF EXISTS public.corretagem_bloqueios;

NOTIFY pgrst, 'reload schema';

-- Conferência: as duas colunas têm de vir vazias (null)
SELECT to_regclass('public.corretagem_bloqueios') AS tabela, to_regprocedure('public.definir_grupo_corretagem(text, uuid, text, date)') AS funcao;
