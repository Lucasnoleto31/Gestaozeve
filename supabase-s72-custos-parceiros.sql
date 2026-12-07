-- ============================================================================
-- S72 · Custos dos parceiros da Genial e o fechamento de novembro/2026
-- Pode rodar mais de uma vez. Roda em segundos. Só cria tabelas novas e grava os valores abaixo: nada do que já
-- existe muda (as regras de participação na receita, os pagamentos e o BTG ficam como estão).
--
-- Lucas, 07/12/2026: "fizemos os pagamentos de cada um dos nossos parceiros. mas tem os custos que não foram
-- lançados no sistema que descontamos das receitas deles. [...] atualize esses custos para cada um dos parceiros
-- no mês de Novembro". Os extratos de repasse que ele mandou (Yallon, Gustavo Gott, Fernando Beto) descontam da
-- receita a plataforma, a Genial (30 %), o ISS (1,5 %), a despesa financeira, os impostos retidos e as despesas
-- administrativas e de pessoal; o parceiro leva 50 % do que sobra e 50 % do incentivo. As respostas dele:
--   · novembro "igual ao que foi pago": cada parceiro fecha novembro no valor pago (Fabio Ferron também, sem
--     extrato: "Fecha no que foi pago");
--   · "Sim, daqui para frente": de dezembro em diante o sistema faz a conta sozinho, com os mesmos percentuais
--     e a plataforma de cada parceiro lançada por mês.
--
-- O que este script faz:
--   1. parceiro_fechamentos: o valor fechado de um parceiro num mês (o que foi combinado e pago), com as linhas do
--      extrato para mostrar. Num mês fechado, o valor a receber dele é este, no lugar da conta do sistema
--      (Genial e BTG juntos).
--   2. parceiro_custos_pct: os custos em percentual da receita, por corretora e com vigência.
--   3. parceiro_custos_mes: os custos em reais de um parceiro num mês (a plataforma).
--   4. Novembro/2026 fechado no valor pago para os quatro parceiros e os percentuais da Genial desde dezembro/2026
--      (tirados dos extratos: são os mesmos nos três).
-- Para desfazer: supabase-s72-custos-parceiros-desfazer.sql.
-- ============================================================================

-- 1. Fechamento do mês ----------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.parceiro_fechamentos (
  parceiro text NOT NULL,
  mes_ref date NOT NULL,                                   -- dia 1 do mês
  valor numeric(12,2) NOT NULL,                            -- o valor a receber do mês, no lugar da conta do sistema
  linhas jsonb NOT NULL DEFAULT '[]'::jsonb,               -- o extrato: [{"rotulo", "valor", "tipo"}], só para mostrar
  observacao text,
  criado_por_nome text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (parceiro, mes_ref)
);

-- 2. Custos em percentual da receita --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.parceiro_custos_pct (
  corretora text NOT NULL,
  vigencia date NOT NULL,                                  -- vale a partir deste mês (dia 1)
  ordem smallint NOT NULL,                                 -- ordem na tela e no extrato
  item text NOT NULL,
  pct numeric NOT NULL CHECK (pct >= 0 AND pct < 100),    -- % da receita (corretagem + zeragem)
  PRIMARY KEY (corretora, vigencia, item)
);

-- 3. Custos em reais de um parceiro num mês ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.parceiro_custos_mes (
  parceiro text NOT NULL,
  corretora text NOT NULL,
  mes_ref date NOT NULL,
  item text NOT NULL,                                      -- 'Plataforma'
  valor numeric(12,2) NOT NULL CHECK (valor >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (parceiro, corretora, mes_ref, item)
);

-- 4. Novembro/2026 fechado no valor pago (pagamentos lançados em 01/12/2026) ----------------------------------
INSERT INTO public.parceiro_fechamentos (parceiro, mes_ref, valor, linhas, observacao, criado_por_nome) VALUES
  ('Yallon', DATE '2026-11-01', 258.24, '[
    {"rotulo": "Receita Corretagem BMF/Bovespa", "valor": 632.00, "tipo": "receita"},
    {"rotulo": "Receita Zeragem", "valor": 0, "tipo": "receita"},
    {"rotulo": "Custo Plataforma", "valor": -88.52, "tipo": "custo"},
    {"rotulo": "Receita Bruta", "valor": 543.48, "tipo": "subtotal"},
    {"rotulo": "Genial (30%)", "valor": -189.60, "tipo": "custo"},
    {"rotulo": "ISS (1,5%)", "valor": -9.48, "tipo": "custo"},
    {"rotulo": "Despesa Financeira", "valor": -2.17, "tipo": "custo"},
    {"rotulo": "Impostos (retidos)", "valor": -151.25, "tipo": "custo"},
    {"rotulo": "Despesas Adm. e Pessoal", "valor": -38.50, "tipo": "custo"},
    {"rotulo": "Resultado Líquido", "valor": 152.48, "tipo": "subtotal"},
    {"rotulo": "Repasse sobre o resultado líquido (50%)", "valor": 76.24, "tipo": "parte"},
    {"rotulo": "Incentivo Genial gerado no mês", "valor": 364.00, "tipo": "info"},
    {"rotulo": "Sua parte do incentivo (50%)", "valor": 182.00, "tipo": "parte"},
    {"rotulo": "Valor a receber", "valor": 258.24, "tipo": "total"}
  ]'::jsonb, 'Extrato de repasse · ZEVE INVESTIMENTOS 23 · Cód. 15254 · fechado no valor pago', 'S72'),
  ('Gustavo Gott', DATE '2026-11-01', 1075.02, '[
    {"rotulo": "Receita Corretagem BMF/Bovespa", "valor": 4432.65, "tipo": "receita"},
    {"rotulo": "Receita Zeragem", "valor": 748.50, "tipo": "receita"},
    {"rotulo": "Custo Plataforma", "valor": -725.71, "tipo": "custo"},
    {"rotulo": "Receita Bruta", "valor": 4455.44, "tipo": "subtotal"},
    {"rotulo": "Genial (30%)", "valor": -1554.35, "tipo": "custo"},
    {"rotulo": "ISS (1,5%)", "valor": -77.72, "tipo": "custo"},
    {"rotulo": "Despesa Financeira", "valor": -17.75, "tipo": "custo"},
    {"rotulo": "Impostos (retidos)", "valor": -1239.93, "tipo": "custo"},
    {"rotulo": "Despesas Adm. e Pessoal", "valor": -315.66, "tipo": "custo"},
    {"rotulo": "Resultado Líquido", "valor": 1250.03, "tipo": "subtotal"},
    {"rotulo": "Repasse sobre o resultado líquido (50%)", "valor": 625.02, "tipo": "parte"},
    {"rotulo": "Incentivo Genial gerado no mês", "valor": 900.00, "tipo": "info"},
    {"rotulo": "Sua parte do incentivo (50%)", "valor": 450.00, "tipo": "parte"},
    {"rotulo": "Valor a receber", "valor": 1075.02, "tipo": "total"}
  ]'::jsonb, 'Extrato de repasse · ZEVE INVESTIMENTOS 4 · Cód. 14575 · fechado no valor pago', 'S72'),
  ('Fernando Beto', DATE '2026-11-01', 3272.91, '[
    {"rotulo": "Receita Corretagem BMF/Bovespa", "valor": 7928.85, "tipo": "receita"},
    {"rotulo": "Receita Zeragem", "valor": 103.13, "tipo": "receita"},
    {"rotulo": "Custo Plataforma", "valor": -897.42, "tipo": "custo"},
    {"rotulo": "Receita Bruta", "valor": 5509.66, "tipo": "subtotal"},
    {"rotulo": "Genial (30%)", "valor": -1922.12, "tipo": "custo"},
    {"rotulo": "ISS (1,5%)", "valor": -96.11, "tipo": "custo"},
    {"rotulo": "Despesa Financeira", "valor": -21.95, "tipo": "custo"},
    {"rotulo": "Impostos (retidos)", "valor": -1533.31, "tipo": "custo"},
    {"rotulo": "Despesas Adm. e Pessoal", "valor": -390.35, "tipo": "custo"},
    {"rotulo": "Resultado Líquido", "valor": 1545.82, "tipo": "subtotal"},
    {"rotulo": "Repasse sobre o resultado líquido (50%)", "valor": 772.91, "tipo": "parte"},
    {"rotulo": "Incentivo Genial gerado no mês", "valor": 5000.00, "tipo": "info"},
    {"rotulo": "Sua parte do incentivo (50%)", "valor": 2500.00, "tipo": "parte"},
    {"rotulo": "Valor a receber", "valor": 3272.91, "tipo": "total"}
  ]'::jsonb, 'Extrato de repasse · ZEVE INVESTIMENTOS 3 · Cód. 14561 · fechado no valor pago', 'S72'),
  ('Fabio Ferron', DATE '2026-11-01', 2295.85, '[]'::jsonb, 'Fechado no valor pago (sem extrato)', 'S72')
ON CONFLICT (parceiro, mes_ref) DO NOTHING;

-- Os custos em percentual da Genial, desde dezembro/2026 (os mesmos nos três extratos de novembro)
INSERT INTO public.parceiro_custos_pct (corretora, vigencia, ordem, item, pct) VALUES
  ('GENIAL', DATE '2026-12-01', 1, 'Genial',                    30),
  ('GENIAL', DATE '2026-12-01', 2, 'ISS',                        1.5),
  ('GENIAL', DATE '2026-12-01', 3, 'Despesa financeira',         0.3426),
  ('GENIAL', DATE '2026-12-01', 4, 'Impostos (retidos)',        23.9315),
  ('GENIAL', DATE '2026-12-01', 5, 'Despesas adm. e de pessoal', 6.0925)
ON CONFLICT (corretora, vigencia, item) DO NOTHING;

-- 5. Permissões: o aplicativo lê e grava pelo servidor ------------------------------------------------------------
ALTER TABLE public.parceiro_fechamentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parceiro_custos_pct ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parceiro_custos_mes ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.parceiro_fechamentos TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.parceiro_custos_pct TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.parceiro_custos_mes TO service_role;
REVOKE ALL ON public.parceiro_fechamentos FROM anon, authenticated;
REVOKE ALL ON public.parceiro_custos_pct FROM anon, authenticated;
REVOKE ALL ON public.parceiro_custos_mes FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- Conferência: os quatro fechamentos de novembro e os cinco percentuais da Genial
SELECT parceiro, mes_ref, valor, jsonb_array_length(linhas) AS linhas_do_extrato, observacao FROM public.parceiro_fechamentos ORDER BY mes_ref, parceiro;
SELECT corretora, vigencia, ordem, item, pct FROM public.parceiro_custos_pct ORDER BY corretora, vigencia, ordem;
