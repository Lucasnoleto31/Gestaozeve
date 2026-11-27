-- ============================================================================
-- S67 (desfazer) · Tira a receita de Bovespa por mês (volta ao que era antes da S67)
-- Pode rodar mais de uma vez. Desfaz por inteiro o supabase-s67-bovespa-receita.sql.
--
-- Lucas, 27/11/2026: "Branch separada, migration reversível, sem merge na main sem meu ok."
--
-- O que este script faz: apaga a função bovespa_mensal. Nenhum dado se perde (a S67 não grava nada). Depois
-- dele as telas voltam a mostrar a receita sem o Bovespa da Genial e sem a divisão BMF × Bovespa do BTG.
-- ORDEM para desfazer tudo: primeiro este, depois o da S66 e por último o da S65 (os dois param com um aviso
-- se o seguinte ainda estiver aplicado).
-- ============================================================================

DROP FUNCTION IF EXISTS public.bovespa_mensal(text, date, date, uuid);

NOTIFY pgrst, 'reload schema';

-- Conferência: a função não existe mais (coluna vazia)
SELECT to_regprocedure('public.bovespa_mensal(text, date, date, uuid)') AS bovespa_mensal;
