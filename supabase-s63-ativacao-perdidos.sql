-- ============================================================================
-- S63 · Ativação: clientes marcados como "Perdido" (página Ativação, /btg/ativacao e /genial/ativacao)
-- Pode rodar mais de uma vez. Roda em segundos. Só cria uma tabela nova: nenhuma tabela, função ou regra
-- que já existe muda (nada de status de conta, receita, comissão ou clientes_lista).
--
-- Lucas, 23/11/2026, sobre o botão "Perdido" da página nova: "Isso é novo. Pede o motivo (lista curta mais
-- texto livre, no padrão do Perdido de Leads), tira o cliente da lista e manda pra aba Perdidos, com motivo,
-- data e quem marcou. Dá pra desfazer. Perdido aqui quer dizer só 'ninguém precisa mais chamar'. Não muda o
-- status da conta, não apaga o cliente e não mexe em receita nem comissão. Quem está como Perdido também não
-- deve aparecer como tarefa na Fila."
-- E sobre a saída automática: "Se um cliente marcado como Perdido girar, ele conta como ativado e sai de
-- Perdidos. Se depois ele parar de novo, volta pra lista como 'Parou há X dias', numa rodada nova" e
-- "Calcule isso a partir dos lotes, não grave um 'feito' fixo. Se a importação for desfeita ou substituída e
-- o lote sumir, o cliente volta pra lista."
--
-- O que este script faz:
--   1. ativacao_perdidos: uma linha por cliente e corretora marcado como Perdido, com o dia, o motivo, quem
--      marcou, quem era o responsável pela ativação naquele dia e o último giro do cliente naquele dia
--      (giro_ref). Marcar de novo o mesmo cliente troca a linha; "Desfazer" apaga a linha.
--   2. Permissões: como cliente_parceiros (S61), a tabela só é lida e gravada pelo servidor do aplicativo.
--
-- Como a marca deixa de valer sem nada ser gravado: o aplicativo compara, a cada leitura, o último giro do
-- cliente com o giro_ref. A marca vale enquanto o cliente está na lista (nunca operou, parou ou inativo) e
-- não operou depois do giro_ref. Um dia operado depois dele acaba com a marca: o cliente aparece em Ativados
-- e, se parar de novo, volta para "Para chamar". Se a importação for desfeita e o lote sumir, o último giro
-- volta para trás e a marca volta a valer sozinha. Por isso não há função nem gatilho aqui.
--
-- Sem este script o aplicativo continua funcionando: a página Ativação abre, a lista e a aba Ativados
-- funcionam, e no lugar do botão "Perdido" e da aba Perdidos aparece o aviso de que a S63 ainda não rodou.
-- Limites conhecidos:
--   · unificar dois cadastros (unificar_clientes) leva embora a marca do cadastro removido (ela sai junto
--     com ele, ON DELETE CASCADE); a marca do cadastro mantido fica;
--   · tirar o cliente de uma corretora só (ele continua em outra) não apaga a marca: se ele voltar a essa
--     corretora sem ter operado, volta como Perdido. Use "Desfazer" na aba Perdidos.
-- Para desfazer este script: supabase-s63-ativacao-perdidos-desfazer.sql.
-- ============================================================================

-- 1. Clientes marcados como Perdido na ativação (cliente × corretora) ---------------------------------
CREATE TABLE IF NOT EXISTS public.ativacao_perdidos (
  cliente_id uuid NOT NULL REFERENCES public.clientes (id) ON DELETE CASCADE,
  corretora text NOT NULL,
  marcado_em date NOT NULL,              -- dia (de Brasília) em que foi marcado
  motivo text,                           -- um dos motivos da lista ou o texto livre; pode ficar vazio
  marcado_por uuid,                      -- usuário que marcou
  marcado_por_nome text,
  responsavel text,                      -- responsável pela ativação (Campanha de ativação) quando foi marcado
  giro_ref date,                         -- último giro do cliente quando foi marcado (vazio = nunca tinha operado)
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cliente_id, corretora)
);
CREATE INDEX IF NOT EXISTS ativacao_perdidos_corretora_idx ON public.ativacao_perdidos (corretora);

-- 2. Permissões (as mesmas de cliente_parceiros, S61) e recarga do esquema da API ---------------------
-- Só o servidor do aplicativo (service_role) lê e grava. Quem está logado no navegador não tem nenhum
-- direito direto na tabela (nem o de esvaziar, que a segurança por linha sozinha não barra).
ALTER TABLE public.ativacao_perdidos ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ativacao_perdidos TO service_role;
REVOKE ALL ON public.ativacao_perdidos FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- Conferência (uma linha só, que é o que o SQL Editor mostra): tem de vir colunas = 9, rls = true e, na
-- primeira vez, perdidos = 0
SELECT
  (SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ativacao_perdidos') AS colunas,
  (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'ativacao_perdidos') AS rls,
  (SELECT COUNT(*) FROM public.ativacao_perdidos) AS perdidos;
