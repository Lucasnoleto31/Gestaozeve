// Receita de Bovespa de uma corretora (S67, bovespa_mensal), medida pela regra de Parâmetros. Uma leitura por
// corretora em cada requisição (cache do React), e cada tela filtra em memória: Receita, ficha, Painel, Início e
// comissões somam as mesmas linhas. Só servidor. Antes da S67 a função não existe: volta vazio, e as telas
// ficam como antes.
import { cache } from 'react'
import type { Corretora } from '@/lib/corretoras'
import { equipeLeads, falha, num, str } from './guard'
import { funcaoAusente, todasAsLinhas } from './consultas'
import { CHAVE_BOVESPA_DESDE, CHAVE_BOVESPA_PCT, medirBovespa, regraDaCorretora, type ExtraBovespa, type LinhaBovespa, type RegraBovespa } from './receitaBovespa'

type Row = Record<string, unknown>
type Consulta<T> = (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>

// soma = o Bovespa entra por cima da receita dos lotes (a Genial, pela regra); no BTG ele já está dentro.
// regraInvalida = a corretora tem regra, mas o que está gravado em Parâmetros não se lê.
export type BovespaDaCorretora = { regra: RegraBovespa | null; soma: boolean; regraInvalida: boolean; extras: ExtraBovespa[] }

export const bovespaDaCorretora = cache(async (corretora: Corretora): Promise<BovespaDaCorretora> => {
  // equipeLeads: o quadro Meus pontos da atendente também vai precisar do líquido com o Bovespa
  const { db } = await equipeLeads()
  const [p, linhas] = await Promise.all([
    db.from('parametros').select('chave, valor').eq('corretora', corretora).in('chave', [CHAVE_BOVESPA_PCT, CHAVE_BOVESPA_DESDE]),
    (async (): Promise<LinhaBovespa[]> => {
      try {
        const rows = await todasAsLinhas<Row>((de, ate) => db.rpc('bovespa_mensal', { p_corretora: corretora })
          .range(de, ate) as unknown as ReturnType<Consulta<Row>>, 'bovespa_mensal')
        return rows.map(r => ({
          mes_ref: String(r.mes_ref).slice(0, 10), cliente_id: str(r.cliente_id), conta_id: str(r.conta_id), volume: num(r.volume),
          negocios: num(r.negocios), ultimo_dia: r.ultimo_dia == null ? null : String(r.ultimo_dia).slice(0, 10), receita_bolsa: num(r.receita_bolsa),
        }))
      } catch (e) {
        if (e instanceof Error && funcaoAusente({ message: e.message })) return []
        throw e
      }
    })(),
  ])
  if (p.error) falha(p.error, 'parametros')
  const valor = (chave: string) => ((p.data ?? []) as Row[]).find(r => r.chave === chave)?.valor as string | null | undefined
  const { regra, invalida } = regraDaCorretora(corretora, valor(CHAVE_BOVESPA_PCT), valor(CHAVE_BOVESPA_DESDE))
  return { regra, soma: regra != null, regraInvalida: invalida, extras: medirBovespa(linhas, regra) }
})
