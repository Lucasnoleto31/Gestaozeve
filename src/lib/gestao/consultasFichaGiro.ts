// Leituras do giro na ficha do cliente (só servidor): os lançamentos do cliente direto da tabela de lotes, para as
// contas de fichaGiro.ts. São tolerantes: se a leitura falhar, a ficha abre sem a parte nova e o erro vai para o
// log do servidor. Uma leitura por requisição (cache do React): quem pedir de novo recebe a mesma.
import { cache } from 'react'
import type { Corretora } from '@/lib/corretoras'
import { todasAsLinhas } from './consultas'
import { equipe, num, str } from './guard'
import type { MesRef } from './meses'
import { primeiroDia, type LoteDaFicha } from './fichaGiro'

type Row = Record<string, unknown>

const COLUNAS = 'id, data, produto, qtd, zeragem, posicao, acoes, tarifa, tarifa_manual, zeragem_rs, assessor_norm'

// desde = o dia a partir do qual os lançamentos foram lidos
export type GiroRecente = { desde: string; lotes: LoteDaFicha[] }

// Os lançamentos do cliente que contam para a receita (o mesmo filtro da v_lotes, de onde saem o extrato, o Mês a
// mês e a tela Receita), em ordem de id (para a paginação não pular nem repetir linha). Começa no mais antigo entre
// o primeiro dia do extrato e o primeiro dia do mês de referência: cobre o mês inteiro e todos os dias do Dia a
// dia. Os argumentos são textos simples, para o cache reconhecer o mesmo pedido.
const lerGiro = cache(async (corretora: Corretora, clienteId: string, mesRef: MesRef, primeiroDiaDoExtrato: string | null): Promise<GiroRecente | null> => {
  const desde = primeiroDiaDoExtrato && primeiroDiaDoExtrato < mesRef ? primeiroDiaDoExtrato : mesRef
  try {
    const { db } = await equipe()
    const linhas = await todasAsLinhas<Row>((de, ate) => db.from('lotes').select(COLUNAS)
      .eq('corretora', corretora).eq('cliente_id', clienteId).eq('conta_para_receita', true).gte('data', desde).order('id').range(de, ate), 'lotes')
    return {
      desde,
      lotes: linhas.map(r => ({
        id: String(r.id), data: String(r.data).slice(0, 10), produto: str(r.produto), qtd: num(r.qtd),
        zeragem: r.zeragem === true, posicao: r.posicao === true, acoes: r.acoes === true,
        tarifa: num(r.tarifa), tarifa_manual: r.tarifa_manual == null ? null : num(r.tarifa_manual), zeragem_rs: num(r.zeragem_rs),
        assessor_norm: str(r.assessor_norm),
      })),
    }
  } catch (e) {
    console.error('Ficha do cliente: não foi possível ler os lançamentos do giro', e)
    return null
  }
})

// Os lançamentos do cliente para a ficha. `extrato` = o extrato que a ficha já leu: sem nenhum lançamento nele não
// há o que buscar (quem nunca operou não custa uma ida ao banco). null = não deu para ler.
export async function giroDaFicha(corretora: Corretora, clienteId: string, mesRef: MesRef, extrato: { data: string }[]): Promise<GiroRecente | null> {
  if (extrato.length === 0) return { desde: mesRef, lotes: [] }
  return lerGiro(corretora, clienteId, mesRef, primeiroDia(extrato))
}
