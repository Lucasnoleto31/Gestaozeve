// Dias com negócio em ações de cada cliente num período (S66, giro_acoes_dias): contam como giro "em tudo"
// (Lucas, 27/11/2026), desde giro_acoes_desde (novembro/26). No BTG vêm das linhas de ação do relatório de
// lotes; na Genial, do arquivo BOVESPA. Só servidor. Antes da S66 a função não existe: volta vazio.
import type { Corretora } from '@/lib/corretoras'
import type { Admin } from './guard'
import { funcaoAusente, todasAsLinhas } from './consultas'

type Row = Record<string, unknown>
type Consulta<T> = (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>

export async function diasDeAcoes(db: Admin, corretora: Corretora, inicio: string, fim: string): Promise<{ cliente_id: string; data: string }[]> {
  try {
    const linhas = await todasAsLinhas<Row>((de, ate) => db.rpc('giro_acoes_dias', { p_corretora: corretora, p_inicio: inicio, p_fim: fim })
      .range(de, ate) as unknown as ReturnType<Consulta<Row>>, 'giro_acoes_dias')
    return linhas.map(r => ({ cliente_id: String(r.cliente_id), data: String(r.data).slice(0, 10) }))
  } catch (e) {
    if (e instanceof Error && funcaoAusente({ message: e.message })) return []
    throw e
  }
}
