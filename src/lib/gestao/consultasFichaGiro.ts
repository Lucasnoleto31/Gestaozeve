// Leituras do giro na ficha do cliente (só servidor): os lançamentos do cliente direto da tabela de lotes, o
// último dia lançado na corretora e os assessores com zeragem fixa, para as contas de fichaGiro.ts. São
// tolerantes: se a leitura falhar, a ficha abre sem a parte nova e o erro vai para o log do servidor. Uma leitura
// por requisição (cache do React): o bloco "Agora" e a aba Giro pedem a mesma coisa e o banco responde uma vez só.
import { cache } from 'react'
import type { Corretora } from '@/lib/corretoras'
import { todasAsLinhas } from './consultas'
import { equipe, num, str } from './guard'
import { somarDias, somarMeses, type MesRef } from './meses'
import { JANELA_LONGA, primeiroDia, type LoteDaFicha } from './fichaGiro'

type Row = Record<string, unknown>

const COLUNAS = 'id, data, produto, qtd, zeragem, posicao, acoes, tarifa, tarifa_manual, zeragem_rs, assessor_norm'

// desde = o dia a partir do qual os lançamentos foram lidos; ultimoDia = o último dia com lote lançado na corretora
// até o fim do mês de referência (null: nada lançado até lá, ou a leitura dele falhou)
export type GiroRecente = { desde: string; lotes: LoteDaFicha[]; ultimoDia: string | null }

// Os lançamentos do cliente que contam para a receita (o mesmo filtro da v_lotes, de onde saem o extrato, o Mês a
// mês e a tela Receita), de um dia em diante, em ordem de id (para a paginação não pular nem repetir linha). Os
// argumentos são textos simples, para o cache reconhecer o mesmo pedido. null = não deu para ler.
const lerLotes = cache(async (corretora: Corretora, clienteId: string, desde: string): Promise<LoteDaFicha[] | null> => {
  try {
    const { db } = await equipe()
    const linhas = await todasAsLinhas<Row>((de, ate) => db.from('lotes').select(COLUNAS)
      .eq('corretora', corretora).eq('cliente_id', clienteId).eq('conta_para_receita', true).gte('data', desde).order('id').range(de, ate), 'lotes')
    return linhas.map(r => ({
      id: String(r.id), data: String(r.data).slice(0, 10), produto: str(r.produto), qtd: num(r.qtd),
      zeragem: r.zeragem === true, posicao: r.posicao === true, acoes: r.acoes === true,
      tarifa: num(r.tarifa), tarifa_manual: r.tarifa_manual == null ? null : num(r.tarifa_manual), zeragem_rs: num(r.zeragem_rs),
      assessor_norm: str(r.assessor_norm),
    }))
  } catch (e) {
    console.error('Ficha do cliente: não foi possível ler os lançamentos do giro', e)
    return null
  }
})

// O último dia com lote lançado na corretora até uma data: qualquer lote, de qualquer cliente. É o mesmo relógio do
// "Parou há X dias" da lista de clientes (o último dia lançado até o fim do mês de referência).
const ultimoDiaLancado = cache(async (corretora: Corretora, ate: string): Promise<string | null> => {
  try {
    const { db } = await equipe()
    const { data, error } = await db.from('lotes').select('data').eq('corretora', corretora).lte('data', ate).order('data', { ascending: false }).limit(1).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? String((data as Row).data).slice(0, 10) : null
  } catch (e) {
    console.error('Ficha do cliente: não foi possível ler o último dia lançado', e)
    return null
  }
})

// Os assessores da corretora com zeragem fixa, pelo nome normalizado (o que os lançamentos trazem). Neles o lote
// com corretagem zero é a regra, e o Dia a dia não marca "sem corretagem". null = não deu para ler: sem saber
// quem tem zeragem fixa, nenhum dia é marcado.
export const assessoresDeZeragemFixa = cache(async (corretora: Corretora): Promise<Set<string> | null> => {
  try {
    const { db } = await equipe()
    const { data, error } = await db.from('assessores').select('nome_norm').eq('corretora', corretora).eq('tipo_zeragem', 'FIXA')
    if (error) throw new Error(error.message)
    return new Set(((data ?? []) as Row[]).map(r => String(r.nome_norm ?? '')))
  } catch (e) {
    console.error('Ficha do cliente: não foi possível ler os assessores com zeragem fixa', e)
    return null
  }
})

// Os lançamentos do cliente para a ficha. `extrato` = o extrato que a ficha já leu: sem nenhum lançamento nele não
// há o que buscar (quem nunca operou não custa uma ida ao banco). Começa no mais antigo entre o primeiro dia do
// extrato (cada dia do Dia a dia tem os lançamentos dele) e 120 dias antes do fim do mês de referência: a janela
// de 90 dias do ritmo termina no último dia lançado, que cai dentro do mês. null = não deu para ler.
export async function giroDaFicha(corretora: Corretora, clienteId: string, mesRef: MesRef, extrato: { data: string }[]): Promise<GiroRecente | null> {
  if (extrato.length === 0) return { desde: mesRef, lotes: [], ultimoDia: null }
  const fimDoMes = somarDias(somarMeses(mesRef, 1), -1)
  const doExtrato = primeiroDia(extrato), daJanela = somarDias(fimDoMes, -(JANELA_LONGA + 30))
  let desde = doExtrato && doExtrato < daJanela ? doExtrato : daJanela
  const [lidos, ultimoDia] = await Promise.all([lerLotes(corretora, clienteId, desde), ultimoDiaLancado(corretora, fimDoMes)])
  let lotes = lidos
  // mês escolhido sem nenhum dia lançado (à frente do último, por exemplo): a janela termina antes dele e pode
  // começar antes do que foi lido
  const inicioDaJanela = ultimoDia ? somarDias(ultimoDia, -(JANELA_LONGA - 1)) : null
  if (lotes && inicioDaJanela && inicioDaJanela < desde) {
    desde = inicioDaJanela
    lotes = await lerLotes(corretora, clienteId, desde)
  }
  return lotes ? { desde, lotes, ultimoDia } : null
}
