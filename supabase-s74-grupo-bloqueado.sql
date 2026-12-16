-- ============================================================================
-- S74 · Cliente com o grupo de corretagem bloqueado não conta receita
-- Pode rodar mais de uma vez. Roda em segundos. Rodar depois da S65 (as duas funções abaixo partem dela).
--
-- Lucas, 16/12/2026: "não contabilizar a receita dos clientes que estiver com o grupo de corretagem bloqueado /
-- pq as vezes o cliente está operando, mas ainda está com bloqueio e não está pagando corretagem".
--
-- O que muda: nos dias em que o grupo do cliente está bloqueado, a corretagem e a zeragem dos lotes dele valem
-- zero, e a receita some de todas as telas de uma vez (Receita, Painel, Início, Giro diário, ficha, comissões).
-- Os lotes continuam contando: giro, Ativação e a comissão por ativar não mudam.
-- O que o BTG pagar de verdade continua mandando: a corretagem gravada pelo Fechamento do mês, ou à mão em
-- Operações do dia, vale sobre o bloqueio.
--
-- O que este script faz:
--   1. corretagem_bloqueios: os dias de cada bloqueio (desde, volta_em), por cliente e corretora. É uma lista, e
--      não só o estado de hoje, para a receita dos dias parados não voltar quando o banco desbloqueia.
--   2. recalcular_lotes: o texto da S65 com três trechos novos (marcados com S74).
--   3. definir_grupo_corretagem: grava o grupo na ficha, abre ou fecha o bloqueio e recalcula os lotes, tudo junto.
--   4. unificar_clientes: o texto da S65, levando também o grupo e os dias de bloqueio do cadastro removido.
--   5. Carga: quem está como Bloqueado hoje fica sem receita desde a migração, e nunca antes de 01/12/2026 (os meses
--      já fechados com o BTG não mudam).
--   6. Recalcula os lotes das corretoras com cliente bloqueado.
--
-- Sem este script o aplicativo continua como hoje: o grupo é gravado na ficha e a receita não muda.
-- Depois dele, não rodar de novo a S65: ela devolveria as duas funções sem a regra nova.
-- Para desfazer este script: supabase-s74-grupo-bloqueado-desfazer.sql.
-- ============================================================================

DO $$
BEGIN
  IF to_regprocedure('public.eh_futuro(text, date)') IS NULL OR to_regclass('public.bovespa_negocios') IS NULL THEN
    RAISE EXCEPTION 'Rode antes a S65 (supabase-s65-bovespa-consorcio-seguro.sql)';
  END IF;
END $$;

-- 1. Os dias de cada bloqueio -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.corretagem_bloqueios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id uuid NOT NULL REFERENCES public.clientes (id) ON DELETE CASCADE,
  corretora text NOT NULL,
  desde date NOT NULL,                   -- primeiro dia sem receita
  volta_em date,                         -- primeiro dia em que a receita volta a contar (vazio = segue bloqueado)
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT corretagem_bloqueios_dias CHECK (volta_em IS NULL OR volta_em > desde)
);
CREATE INDEX IF NOT EXISTS corretagem_bloqueios_cliente_idx ON public.corretagem_bloqueios (corretora, cliente_id);
CREATE UNIQUE INDEX IF NOT EXISTS corretagem_bloqueios_aberto_idx ON public.corretagem_bloqueios (corretora, cliente_id) WHERE volta_em IS NULL;
ALTER TABLE public.corretagem_bloqueios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corretagem_bloqueios FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.corretagem_bloqueios TO service_role;

-- 2. recalcular_lotes (S65 + os três trechos marcados com S74) ------------------------------------------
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
           NOT (v_desde_migracao AND mg.data_migracao IS NOT NULL AND l2.data < mg.data_migracao) AS conta_receita,
           -- S74: dia em que o grupo de corretagem do cliente estava bloqueado
           EXISTS (SELECT 1 FROM public.corretagem_bloqueios bl
                   WHERE bl.corretora = l2.corretora AND bl.cliente_id = l2.cliente_id
                     AND l2.data >= bl.desde AND (bl.volta_em IS NULL OR l2.data < bl.volta_em)) AS bloqueado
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
      WHEN b.bloqueado THEN 0          -- S74: grupo bloqueado não paga corretagem (o ajuste à mão, acima, vale mais)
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
      WHEN b.bloqueado THEN 0          -- S74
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

-- 3. Grava o grupo na ficha e os dias do bloqueio ------------------------------------------------------
-- p_data = o primeiro dia sem receita (Bloqueado) ou o primeiro em que ela volta a contar (os outros); vazio = hoje
CREATE OR REPLACE FUNCTION public.definir_grupo_corretagem(p_corretora text, p_cliente_id uuid, p_grupo text, p_data date DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_grupo text := NULLIF(trim(p_grupo), ''); v_data date := COALESCE(p_data, public.brasil_hoje()); v_aberto uuid;
BEGIN
  IF NOT public.acesso_ok() THEN RAISE EXCEPTION 'não autorizado'; END IF;
  INSERT INTO public.cliente_corretora (cliente_id, corretora, grupo_corretagem) VALUES (p_cliente_id, p_corretora, v_grupo)
  ON CONFLICT (cliente_id, corretora) DO UPDATE SET grupo_corretagem = EXCLUDED.grupo_corretagem, updated_at = now();

  SELECT b.id INTO v_aberto FROM public.corretagem_bloqueios b
  WHERE b.corretora = p_corretora AND b.cliente_id = p_cliente_id AND b.volta_em IS NULL;
  IF v_grupo = 'Bloqueado' THEN
    IF v_aberto IS NOT NULL THEN
      UPDATE public.corretagem_bloqueios SET desde = COALESCE(p_data, desde), updated_at = now() WHERE id = v_aberto;
    ELSE
      -- bloqueio anterior que ia até esse dia ou depois é o mesmo bloqueio: reabre de onde começou
      WITH velho AS (
        DELETE FROM public.corretagem_bloqueios b
        WHERE b.corretora = p_corretora AND b.cliente_id = p_cliente_id AND b.volta_em >= v_data
        RETURNING b.desde
      )
      SELECT LEAST(v_data, MIN(velho.desde)) INTO v_data FROM velho;
      INSERT INTO public.corretagem_bloqueios (cliente_id, corretora, desde) VALUES (p_cliente_id, p_corretora, v_data);
    END IF;
  ELSIF v_aberto IS NOT NULL THEN
    -- voltar a contar no dia em que parou (ou antes) = o bloqueio não existiu
    DELETE FROM public.corretagem_bloqueios WHERE id = v_aberto AND desde >= v_data;
    UPDATE public.corretagem_bloqueios SET volta_em = v_data, updated_at = now() WHERE id = v_aberto;
  END IF;
  PERFORM public.recalcular_lotes(p_corretora, NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.definir_grupo_corretagem(text, uuid, text, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.definir_grupo_corretagem(text, uuid, text, date) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.definir_grupo_corretagem(text, uuid, text, date) TO service_role;

-- 4. Unificar cadastros leva o grupo e os dias de bloqueio (S65 + os dois trechos marcados com S74) -------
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
    data_migracao = COALESCE(m.data_migracao, x.data_migracao), assessor = COALESCE(m.assessor, x.assessor),
    grupo_corretagem = COALESCE(m.grupo_corretagem, x.grupo_corretagem), updated_at = now()   -- S74: o grupo vem junto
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
  -- S74 · bloqueio do grupo de corretagem: os dias bloqueados do removido seguem sem receita no mantido. O bloqueio
  -- ainda aberto só continua aberto se a ficha que ficou está como Bloqueado; senão termina hoje
  UPDATE public.corretagem_bloqueios b SET volta_em = GREATEST(public.brasil_hoje(), b.desde + 1), updated_at = now()
  WHERE b.cliente_id = p_remover AND b.volta_em IS NULL
    AND (EXISTS (SELECT 1 FROM public.corretagem_bloqueios m WHERE m.cliente_id = p_manter AND m.corretora = b.corretora AND m.volta_em IS NULL)
      OR NOT EXISTS (SELECT 1 FROM public.cliente_corretora f WHERE f.cliente_id = p_manter AND f.corretora = b.corretora AND f.grupo_corretagem = 'Bloqueado'));
  UPDATE public.corretagem_bloqueios SET cliente_id = p_manter, updated_at = now() WHERE cliente_id = p_remover;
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

-- 5. Quem já está como Bloqueado: sem receita desde a migração, nunca antes de 01/12/2026 ------------------
INSERT INTO public.corretagem_bloqueios (cliente_id, corretora, desde)
SELECT vc.cliente_id, vc.corretora, GREATEST(vc.data_migracao, DATE '2026-12-01')
FROM public.v_cliente_corretora vc
WHERE vc.grupo_corretagem = 'Bloqueado'
  AND NOT EXISTS (SELECT 1 FROM public.corretagem_bloqueios b WHERE b.corretora = vc.corretora AND b.cliente_id = vc.cliente_id AND b.volta_em IS NULL);

-- 6. Aplica a regra nos lotes já lançados ----------------------------------------------------------------
SELECT public.recalcular_lotes(x.corretora, NULL) FROM (SELECT DISTINCT b.corretora FROM public.corretagem_bloqueios b) x;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só, que é o que o SQL Editor mostra). bloqueados e bloqueios_abertos têm de ser iguais;
-- receita_que_sobrou é o que o Fechamento ou o ajuste à mão mandou contar (hoje, 0)
SELECT
  (SELECT COUNT(*) FROM public.cliente_corretora WHERE grupo_corretagem = 'Bloqueado') AS bloqueados,
  (SELECT COUNT(*) FROM public.corretagem_bloqueios WHERE volta_em IS NULL) AS bloqueios_abertos,
  COALESCE(SUM(l.lotes_operados), 0) AS lotes_sem_receita,
  COALESCE(SUM(l.receita), 0) AS receita_que_sobrou
FROM public.v_lotes l
JOIN public.corretagem_bloqueios b ON b.corretora = l.corretora AND b.cliente_id = l.cliente_id
  AND l.data >= b.desde AND (b.volta_em IS NULL OR l.data < b.volta_em);
