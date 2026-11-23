-- ============================================================================
-- S64 · Ativação: histórico de quem era o responsável pela ativação (campo "Campanha de ativação")
-- OPCIONAL: só rode se quiser guardar esse histórico. O aplicativo funciona sem este script (veja abaixo
-- o que muda). Pode rodar mais de uma vez. Roda em segundos. Rodar depois da S54 (ativador_desde).
-- Não muda nenhuma regra: o motor de comissões, atribuir_ativador, clientes_lista e a ficha continuam
-- exatamente como estão. Só cria uma tabela nova e um gatilho que anota as trocas nela.
--
-- Lucas, 23/11/2026, sobre a aba Ativados: "ele sai sozinho e vai pra aba Ativados, com: data do giro,
-- lotes, quem era o responsável e quantos contatos foram feitos até ali." E sobre a comissão: "Trocar o
-- responsável pela ativação depois que o cliente já girou não pode mudar pra quem foi a comissão."
-- Hoje o banco só guarda quem está no campo agora e desde quando (cliente_corretora.ativador e
-- ativador_desde). Depois de uma troca não dá mais para saber quem estava antes.
--
-- O que este script faz:
--   1. ativador_historico: um período por cliente, corretora e pessoa (desde, até). Período sem "até" é o
--      de quem está no campo hoje.
--   2. ativador_historico_gatilho: a cada gravação em cliente_corretora em que o responsável pela ativação
--      muda de verdade, fecha o período aberto e abre o da pessoa nova. Vale para qualquer caminho: a
--      atribuição em lote, a página Ativação, a ficha do cliente. O período novo começa na hora da troca;
--      quando o mesmo comando grava também uma data de entrada anterior a hoje (campanha refeita com data
--      para trás), começa nessa data, como no motor de comissões. Quando a pessoa continua a mesma e só a
--      data de entrada (ativador_desde) é corrigida, o período aberto passa a começar na data nova. Na
--      unificação de cadastros o histórico acompanha a ficha que vai para o cadastro mantido.
--      O gatilho nunca impede a gravação: se algo der errado nele, a troca é gravada do mesmo jeito e o
--      histórico fica sem aquela mudança (continua mostrando quem estava antes; fica um aviso no log do
--      banco e a conferência do fim deste script acusa na coluna "divergentes").
--   3. Carga inicial, só na primeira vez (tabela vazia): um período aberto para cada cliente que tem
--      responsável hoje, começando no ativador_desde (sem data quando o ativador_desde está vazio, que é o
--      caso de quem foi posto no campo pela ficha).
--   4. Permissões: o aplicativo só lê a tabela; quem grava é o gatilho.
--
-- O que muda na tela com e sem este script (coluna "Responsável na data" da aba Ativados e o resultado por
-- pessoa):
--   · sem a S64: vale quem está no campo hoje, se entrou até o dia do giro; se entrou depois do giro, a
--     tela mostra "não registrado" (não dá para saber quem estava antes); sem data de entrada, mostra
--     "sem data de entrada" ao lado do nome;
--   · com a S64: vale quem estava no campo no dia do giro, mesmo depois de uma troca. Só as trocas feitas
--     depois de este script rodar ficam registradas: o passado continua como na linha de cima. Quem for
--     posto no campo pela ficha depois deste script aparece só com o nome (o histórico sabe o dia em que
--     entrou); a marca "sem data de entrada" fica só para quem já estava no campo quando o script rodou.
--     O motor de comissões continua sem gerar evento enquanto o ativador_desde estiver vazio: a coluna
--     Comissão mostra "sem evento".
-- Limites conhecidos:
--   · a troca feita no dia vale para o giro do dia (a data do lote não tem hora), como no motor de comissões;
--   · na unificação de cadastros em que os dois tinham ficha na corretora, vale a ficha do cadastro mantido
--     e o período do removido é fechado;
--   · corrigir o ativador_desde para antes da saída da pessoa anterior não encurta o período dela: nos dias
--     em comum a tela mostra quem saiu.
-- Para desfazer este script: supabase-s64-ativacao-historico-desfazer.sql.
-- ============================================================================

-- 1. Períodos de cada responsável pela ativação (cliente × corretora) ---------------------------------
-- Sem chave estrangeira para clientes: o histórico fica mesmo que o cadastro seja removido ou unificado, e
-- o gatilho não tem como falhar por causa dela.
CREATE TABLE IF NOT EXISTS public.ativador_historico (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cliente_id uuid NOT NULL,
  corretora text NOT NULL,
  ativador text NOT NULL,                -- o nome que estava no campo
  desde timestamptz,                     -- quando entrou (vazio = já estava no campo, sem data de entrada)
  ate timestamptz,                       -- quando saiu (vazio = está no campo hoje)
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ativador_historico_cliente_idx ON public.ativador_historico (corretora, cliente_id);

-- 2. Gatilho: anota a troca sem nunca impedir a gravação ----------------------------------------------
-- Todo o corpo fica dentro de um bloco com EXCEPTION: qualquer erro aqui vira aviso no log e a gravação em
-- cliente_corretora segue. Compara os nomes sem espaço sobrando, como o resto do sistema; gravar de novo o
-- mesmo nome com a mesma data (a ficha regrava o campo a cada "Salvar") não abre período nem mexe em nada.
CREATE OR REPLACE FUNCTION public.ativador_historico_gatilho()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_antes text;
  v_depois text;
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      v_depois := NULLIF(trim(NEW.ativador), '');
      IF v_depois IS NOT NULL THEN
        -- a ficha nasce com alguém no campo: começa agora, ou na data de entrada quando ela é anterior a hoje
        INSERT INTO public.ativador_historico (cliente_id, corretora, ativador, desde)
        VALUES (NEW.cliente_id, NEW.corretora, v_depois,
                CASE WHEN NEW.ativador_desde < public.brasil_hoje() THEN (NEW.ativador_desde::timestamp AT TIME ZONE 'UTC') ELSE now() END);
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      v_antes := NULLIF(trim(OLD.ativador), '');
      v_depois := NULLIF(trim(NEW.ativador), '');
      IF v_antes IS DISTINCT FROM v_depois THEN
        -- Trocou a pessoa: fecha o período de quem saiu e abre o de quem entrou. Começa agora; só começa na
        -- data de entrada quando o mesmo comando gravou uma data nova e anterior a hoje (a troca pela ficha
        -- não mexe na data, e a data velha de quem saiu não pode virar a entrada de quem chega).
        UPDATE public.ativador_historico SET ate = now()
        WHERE cliente_id = OLD.cliente_id AND corretora = OLD.corretora AND ate IS NULL;
        IF v_depois IS NOT NULL THEN
          INSERT INTO public.ativador_historico (cliente_id, corretora, ativador, desde)
          VALUES (NEW.cliente_id, NEW.corretora, v_depois,
                  CASE WHEN NEW.ativador_desde IS DISTINCT FROM OLD.ativador_desde AND NEW.ativador_desde < public.brasil_hoje()
                       THEN (NEW.ativador_desde::timestamp AT TIME ZONE 'UTC') ELSE now() END);
        END IF;
      ELSE
        -- A pessoa é a mesma. Se a ficha mudou de cadastro (unificação: a ficha do removido vai para o
        -- mantido), o histórico vai junto, sem recomeçar o período.
        IF OLD.cliente_id IS DISTINCT FROM NEW.cliente_id OR OLD.corretora IS DISTINCT FROM NEW.corretora THEN
          UPDATE public.ativador_historico SET cliente_id = NEW.cliente_id, corretora = NEW.corretora
          WHERE cliente_id = OLD.cliente_id AND corretora = OLD.corretora;
        END IF;
        -- Se só a data de entrada mudou (a correção de quem estava no campo "sem data de entrada", por
        -- exemplo), o período aberto acompanha a data nova, gravada como na carga inicial (meia-noite UTC =
        -- "o dia, sem hora"). Sem isso o motor de comissões passaria a contar a pessoa desde a data
        -- corrigida e a aba Ativados continuaria mostrando "sem data de entrada".
        IF v_depois IS NOT NULL AND OLD.ativador_desde IS DISTINCT FROM NEW.ativador_desde THEN
          UPDATE public.ativador_historico SET desde = (NEW.ativador_desde::timestamp AT TIME ZONE 'UTC')
          WHERE cliente_id = NEW.cliente_id AND corretora = NEW.corretora AND ate IS NULL;
          IF NOT FOUND THEN   -- o período aberto não existia (falha antiga do gatilho): abre agora, com a data
            INSERT INTO public.ativador_historico (cliente_id, corretora, ativador, desde)
            VALUES (NEW.cliente_id, NEW.corretora, v_depois, (NEW.ativador_desde::timestamp AT TIME ZONE 'UTC'));
          END IF;
        END IF;
      END IF;
    ELSIF TG_OP = 'DELETE' THEN
      UPDATE public.ativador_historico SET ate = now()
      WHERE cliente_id = OLD.cliente_id AND corretora = OLD.corretora AND ate IS NULL;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'ativador_historico_gatilho: histórico não gravado (% %)', SQLSTATE, SQLERRM;
  END;
  RETURN NULL;   -- gatilho AFTER: o retorno não altera a linha gravada
END;
$$;

-- 3. Carga inicial (só com a tabela vazia) e criação do gatilho ---------------------------------------
-- No mesmo bloco e com a tabela travada para escrita por um instante, para nenhuma troca cair entre a carga
-- e o gatilho. O ativador_desde é só uma data: entra como meia-noite UTC, que o aplicativo lê como "o dia,
-- sem hora" (um now() do gatilho nunca cai em meia-noite exata).
DO $$
BEGIN
  LOCK TABLE public.cliente_corretora IN SHARE ROW EXCLUSIVE MODE;
  IF NOT EXISTS (SELECT 1 FROM public.ativador_historico) THEN
    INSERT INTO public.ativador_historico (cliente_id, corretora, ativador, desde)
    SELECT m.cliente_id, m.corretora, trim(m.ativador), (m.ativador_desde::timestamp AT TIME ZONE 'UTC')
    FROM public.cliente_corretora m
    WHERE NULLIF(trim(m.ativador), '') IS NOT NULL;
  END IF;
  DROP TRIGGER IF EXISTS ativador_historico_gatilho ON public.cliente_corretora;
  CREATE TRIGGER ativador_historico_gatilho
  AFTER INSERT OR UPDATE OR DELETE ON public.cliente_corretora
  FOR EACH ROW EXECUTE FUNCTION public.ativador_historico_gatilho();
END $$;

-- 4. Permissões: o aplicativo (servidor) só lê; quem grava é o gatilho --------------------------------
ALTER TABLE public.ativador_historico ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ativador_historico FROM PUBLIC;
REVOKE ALL ON public.ativador_historico FROM anon;
REVOKE ALL ON public.ativador_historico FROM authenticated;
REVOKE ALL ON public.ativador_historico FROM service_role;
GRANT SELECT ON public.ativador_historico TO service_role;
REVOKE ALL ON FUNCTION public.ativador_historico_gatilho() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ativador_historico_gatilho() FROM anon;
REVOKE ALL ON FUNCTION public.ativador_historico_gatilho() FROM authenticated;

NOTIFY pgrst, 'reload schema';

-- Conferência (pode rodar de novo a qualquer momento). O SQL Editor mostra só o resultado da última
-- consulta, por isso a que tem de bater fica por último; para ver as outras, selecione e rode cada uma.
-- a) o gatilho existe e está ligado (ligado = O)
SELECT t.tgname AS gatilho, t.tgenabled AS ligado
FROM pg_trigger t
WHERE t.tgrelid = 'public.cliente_corretora'::regclass AND NOT t.tgisinternal AND t.tgname = 'ativador_historico_gatilho';
-- b) por pessoa: períodos abertos, fechados (trocas já registradas) e abertos sem data de entrada
SELECT corretora, ativador,
       COUNT(*) FILTER (WHERE ate IS NULL) AS abertos,
       COUNT(*) FILTER (WHERE ate IS NOT NULL) AS fechados,
       COUNT(*) FILTER (WHERE ate IS NULL AND desde IS NULL) AS sem_data_de_entrada
FROM public.ativador_historico GROUP BY 1, 2 ORDER BY 1, 2;
-- c) em cada corretora, quem tem responsável hoje e os períodos abertos: as duas primeiras colunas têm de
--    ser iguais e "divergentes" (ficha com um nome e histórico com outro) tem de ser 0
SELECT m.corretora,
       COUNT(*) FILTER (WHERE NULLIF(trim(m.ativador), '') IS NOT NULL) AS com_responsavel_hoje,
       COUNT(h.id) AS periodos_abertos,
       COUNT(*) FILTER (WHERE h.ativador IS DISTINCT FROM NULLIF(trim(m.ativador), '')) AS divergentes
FROM public.cliente_corretora m
LEFT JOIN public.ativador_historico h ON h.cliente_id = m.cliente_id AND h.corretora = m.corretora AND h.ate IS NULL
GROUP BY 1 ORDER BY 1;
