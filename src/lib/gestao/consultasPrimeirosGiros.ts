// Leituras dos dias até o giro (S71). Só servidor. As contas ficam em diasAteOGiro.ts (funções puras); aqui entra o
// que elas precisam do banco: a função ativacao_primeiros_giros (S71: por cliente migrado, o primeiro lote sem filtro,
// o primeiro giro da história, o primeiro giro desde a migração e a migração usada) e o primeiro dia de lotes
// guardados da corretora (consultasEtapas.ts). Tudo com tolerância: antes da S71 a API responde que a função não
// existe e a parte nova fica desligada (o bloco da safra e a comparação da frase com o mês anterior não aparecem).
// Qualquer outro erro também não derruba a página: vai para o log do servidor e a parte nova não aparece.
import { cache } from 'react'
import type { Corretora } from '@/lib/corretoras'
import { fmtDate, hojeBrasil } from '@/lib/periodo'
import { funcaoAusente, todasAsLinhas } from './consultas'
import { inicioDosLotes } from './consultasEtapas'
import { equipe, str } from './guard'
import { quadroDaSafra, type PrimeiroGiroDoCliente, type QuadroDaSafra } from './diasAteOGiro'

type Row = Record<string, unknown>
type Consulta<T> = (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>

const FUNCAO = 'ativacao_primeiros_giros'
const dia = (v: unknown): string | null => str(v)?.slice(0, 10) || null

// O que a leitura achou: os dados, a falta da S71 (só então o administrador vê o aviso de script) ou uma falha
export type LeituraDosPrimeirosGiros = { estado: 'ok'; dados: PrimeiroGiroDoCliente[] } | { estado: 'sem_s71' } | { estado: 'falhou' }

// Os primeiros giros dos clientes migrados da corretora (uma vez por requisição: a aba Ativados e o bloco da safra
// leem a mesma foto). Em ordem de cliente, para a paginação não pular nem repetir linha.
export const primeirosGiros = cache(async (corretora: Corretora): Promise<LeituraDosPrimeirosGiros> => {
  const { db } = await equipe()
  try {
    const linhas = await todasAsLinhas<Row>((de, ate) => db.rpc(FUNCAO, { p_corretora: corretora })
      .order('cliente_id').range(de, ate) as unknown as ReturnType<Consulta<Row>>, FUNCAO)
    const dados: PrimeiroGiroDoCliente[] = []
    for (const r of linhas) {
      const migracao = dia(r.data_migracao)
      if (!migracao) continue
      dados.push({
        cliente_id: String(r.cliente_id), migracao,
        primeiroLote: dia(r.primeiro_lote_bruto), primeiroGiro: dia(r.primeiro_giro), primeiroGiroPos: dia(r.primeiro_giro_pos_migracao),
      })
    }
    return { estado: 'ok', dados }
  } catch (e) {
    if (e instanceof Error && funcaoAusente({ message: e.message })) return { estado: 'sem_s71' }
    console.error('Ativação: não foi possível ler os primeiros giros (S71)', e)
    return { estado: 'falhou' }
  }
})

// Para o aviso do administrador nas abas que não leem a S71: a função está no banco? A pergunta é barata (com a
// corretora vazia a função não devolve nada). Na dúvida (qualquer outro erro), responde que sim: o aviso não aparece
// à toa e o erro vai para o log.
export const s71NoBanco = cache(async (): Promise<boolean> => {
  const { db } = await equipe()
  try {
    const { error } = await db.rpc(FUNCAO, { p_corretora: '' }).limit(1)
    if (!error) return true
    if (funcaoAusente(error)) return false
    console.error('Ativação: não foi possível conferir se a S71 está no banco', error)
    return true
  } catch (e) {
    console.error('Ativação: não foi possível conferir se a S71 está no banco', e)
    return true
  }
})

// O bloco "Por safra de migração · últimos 12 meses". null = sem a S71, a leitura falhou ou a corretora não tem lote
// guardado (sem ele não há onde a tabela começar).
export async function safrasDeMigracao(corretora: Corretora): Promise<QuadroDaSafra | null> {
  const [giros, inicio] = await Promise.all([primeirosGiros(corretora), inicioDosLotes(corretora)])
  if (giros.estado !== 'ok') return null
  return quadroDaSafra(giros.dados, { hoje: fmtDate(hojeBrasil()), inicioDosLotes: inicio })
}
