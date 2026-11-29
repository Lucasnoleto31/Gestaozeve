// Leitura do quadro "Contatos do mês: resposta do cliente" da aba Ativados (S69). Só servidor. A conta fica
// em respostaDoCliente.ts (funções puras); aqui entra o que ela precisa do banco: os contatos com cliente do
// mês na corretora (cliente_contatos, com o resultado) e quem era o responsável pela ativação de cada cliente
// no dia do contato, do mesmo jeito que a aba descobre quem era o responsável no dia do giro (o histórico da
// S64 quando existe; senão, quem está no campo hoje e desde quando).
import type { Corretora } from '@/lib/corretoras'
import { historicoPorCliente, relacaoAusente, responsavelNaData } from './ativacao'
import { colunaAusente, historicoDoResponsavel, vinculosDeHoje } from './consultasAtivacao'
import { todasAsLinhas } from './consultas'
import { equipe } from './guard'
import { somarMeses, type MesRef } from './meses'
import { resultadoValido } from './origens'
import { quadroDeRespostas, type QuadroDeRespostas } from './respostaDoCliente'

type Row = Record<string, unknown>

// O quadro de um mês (`mes` = 'AAAA-MM-01', o mês escolhido na página). Entram todos os contatos com cliente
// do mês na corretora, de qualquer responsável. null = o resultado do contato ainda não está no banco (a S69
// não rodou; a falta da coluna é conferida antes da falta da tabela): o quadro não aparece.
export async function respostasDoMes(corretora: Corretora, mes: MesRef): Promise<QuadroDeRespostas | null> {
  const { db } = await equipe()
  let contatos: Row[]
  try {
    // na ordem em que foram gravados, para a paginação não pular nem repetir linha
    contatos = await todasAsLinhas<Row>((de, ate) => db.from('cliente_contatos').select('cliente_id, data, resultado')
      .eq('corretora', corretora).gte('data', mes).lt('data', somarMeses(mes, 1)).order('created_at').order('id').range(de, ate), 'cliente_contatos')
  } catch (e) {
    if (e instanceof Error && (colunaAusente({ message: e.message }) || relacaoAusente({ message: e.message }))) return null
    throw e
  }
  const [vinculos, historico] = await Promise.all([vinculosDeHoje(db, corretora), historicoDoResponsavel(db, corretora)])
  const periodos = historicoPorCliente(historico ?? [])
  return quadroDeRespostas(contatos.map(c => {
    const id = String(c.cliente_id)
    return { resultado: resultadoValido(c.resultado), responsavel: responsavelNaData(String(c.data).slice(0, 10), vinculos.get(id), periodos.get(id)) }
  }))
}
