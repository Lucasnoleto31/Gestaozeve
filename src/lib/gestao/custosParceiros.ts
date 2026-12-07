// Custos dos parceiros com participação na receita (S72). Só funções puras: os testes ficam em
// custosParceiros.test.ts e a leitura do banco em consultasCustosParceiros.ts.
//
// Lucas, 07/12/2026: "tem os custos que não foram lançados no sistema que descontamos das receitas deles".
// Os extratos de repasse de novembro descontam da receita do parceiro a plataforma, a Genial (30 %), o ISS
// (1,5 %), a despesa financeira, os impostos retidos e as despesas administrativas e de pessoal; ele leva 50 %
// do que sobra e 50 % do incentivo. As respostas dele: novembro fecha "igual ao que foi pago" (o valor fechado
// de cada um substitui a conta do sistema no mês, Genial e BTG juntos) e, "daqui para frente", o sistema faz a
// conta sozinho: os custos em percentual saem da parte dele na receita e a plataforma do mês, lançada em reais,
// sai na mesma proporção da regra dele (50 %). O incentivo não paga custo. Nos meses sem custo cadastrado, nada
// muda: a parte é a da regra sobre a receita bruta.
import { regraDoMes, type LivroReceita, type RegraReceita, type TotaisReceita } from './participacao'

export type TipoLinhaExtrato = 'receita' | 'custo' | 'subtotal' | 'parte' | 'info' | 'total'
export type LinhaExtrato = { rotulo: string; valor: number; tipo: TipoLinhaExtrato }
export type FechamentoParceiro = { parceiro: string; mes: string; valor: number; linhas: LinhaExtrato[]; observacao: string | null }
export type CustoPct = { corretora: string; vigencia: string; ordem: number; item: string; pct: number }
export type CustoMes = { parceiro: string; corretora: string; mes: string; item: string; valor: number }
export type CustosParceiros = { instalado: boolean; fechamentos: FechamentoParceiro[]; pcts: CustoPct[]; doMes: CustoMes[] }

export const SEM_CUSTOS: CustosParceiros = { instalado: false, fechamentos: [], pcts: [], doMes: [] }

const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100
const mesmo = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

// Os percentuais em vigor numa corretora num mês (a vigência mais recente até ele); vazio antes da primeira
export function pctsDoMes(pcts: CustoPct[], corretora: string, mes: string): CustoPct[] {
  const daCorretora = pcts.filter(p => p.corretora === corretora && p.vigencia <= mes)
  const vig = daCorretora.map(p => p.vigencia).sort().at(-1)
  return vig ? daCorretora.filter(p => p.vigencia === vig).sort((a, b) => a.ordem - b.ordem || a.item.localeCompare(b.item, 'pt-BR')) : []
}

export const fechamentoDe = (c: CustosParceiros, parceiro: string, mes: string): FechamentoParceiro | null =>
  c.fechamentos.find(f => mesmo(f.parceiro, parceiro) && f.mes === mes) ?? null

export type CustoNoMes = { item: string; pct: number | null; base: number; valor: number }   // pct null = custo em reais (a parte dele)
export type ContaMesParceiro = {
  mes: string
  bruto: number           // o que a regra dá sem custo e sem fechamento (Genial + outras corretoras + BTG)
  parteReceita: number    // da Genial: a parte dele na corretagem e na zeragem
  parteIncentivo: number  // da Genial: a parte dele no incentivo (não paga custo)
  custos: CustoNoMes[]    // o que sai da parte dele na receita, em reais
  repasse: number         // parteReceita menos os custos (nunca negativo)
  outros: number          // participação em outras corretoras (sem custo)
  btg: number             // parte dele na comissão do BTG
  total: number           // o que ele tem a receber no mês
  comCustos: boolean      // a Genial do mês teve custos descontados
  fechado: FechamentoParceiro | null
}

// A conta de um parceiro num mês. genial = os totais da Genial no mês (null sem lançamento); pctBase = o
// percentual da regra dele na Genial no mês (a plataforma sai nessa proporção); outros = participação em outras
// corretoras no mês; btg = a parte dele no BTG no mês.
export function contaDoMesParceiro(o: { parceiro: string; mes: string; genial: TotaisReceita | null; pctBase: number; outros: number; btg: number; custos: CustosParceiros }): ContaMesParceiro {
  const g = o.genial
  const parteReceita = g ? round2(g.parteCorretagem + g.parteZeragem) : 0
  const parteIncentivo = g ? round2(g.parteIncentivo) : 0
  const bruto = round2((g?.total ?? 0) + o.outros + o.btg)
  const pcts = pctsDoMes(o.custos.pcts, 'GENIAL', o.mes)
  const emReais = o.custos.doMes.filter(c => mesmo(c.parceiro, o.parceiro) && c.corretora === 'GENIAL' && c.mes === o.mes)
  const comCustos = pcts.length > 0 || emReais.length > 0
  const custos: CustoNoMes[] = !comCustos ? [] : [
    ...pcts.map(p => ({ item: p.item, pct: p.pct, base: parteReceita, valor: round2((parteReceita * p.pct) / 100) })),
    ...emReais.map(c => ({ item: c.item, pct: null, base: c.valor, valor: round2((c.valor * o.pctBase) / 100) })),
  ]
  const repasse = comCustos ? Math.max(0, round2(parteReceita - custos.reduce((s, c) => s + c.valor, 0))) : parteReceita
  const fechado = fechamentoDe(o.custos, o.parceiro, o.mes)
  const total = fechado ? round2(fechado.valor) : round2(repasse + parteIncentivo + o.outros + o.btg)
  return { mes: o.mes, bruto, parteReceita, parteIncentivo, custos, repasse, outros: round2(o.outros), btg: round2(o.btg), total, comCustos, fechado }
}

// A conta de um parceiro em todos os meses com valor: os da participação na receita (cada corretora), os do BTG,
// os meses fechados e os `meses` pedidos a mais (a janela de uma tabela). regrasGenial = as regras dele na Genial,
// para saber a proporção da plataforma num mês sem lançamento.
export function contasDoParceiro(o: { parceiro: string; livros: LivroReceita[]; regrasGenial: RegraReceita[]; btg: { mes: string; parte: number }[]; custos: CustosParceiros; meses?: string[] }): Map<string, ContaMesParceiro> {
  const doParceiro = o.custos.fechamentos.filter(f => mesmo(f.parceiro, o.parceiro)).map(f => f.mes)
  const meses = [...new Set([...o.livros.flatMap(l => l.meses.map(m => m.mes)), ...o.btg.map(b => b.mes), ...doParceiro, ...(o.meses ?? [])])].sort()
  const btgDoMes = new Map<string, number>()
  for (const b of o.btg) btgDoMes.set(b.mes, round2((btgDoMes.get(b.mes) ?? 0) + b.parte))
  const out = new Map<string, ContaMesParceiro>()
  for (const mes of meses) {
    const daGenial = o.livros.find(l => l.corretora === 'GENIAL')?.meses.find(m => m.mes === mes) ?? null
    const outros = o.livros.filter(l => l.corretora !== 'GENIAL').reduce((s, l) => s + (l.meses.find(m => m.mes === mes)?.total ?? 0), 0)
    const pctBase = daGenial ? (daGenial.regra.soFicha ? 0 : daGenial.regra.pctCorretagem) : (regraDoMes(o.regrasGenial, mes)?.pctCorretagem ?? 0)
    out.set(mes, contaDoMesParceiro({ parceiro: o.parceiro, mes, genial: daGenial, pctBase, outros, btg: btgDoMes.get(mes) ?? 0, custos: o.custos }))
  }
  return out
}

export const geradoDasContas = (contas: Map<string, ContaMesParceiro>): number => round2([...contas.values()].reduce((s, c) => s + c.total, 0))

// O texto curto do que mudou no mês, para a linha de apoio dos cartões e das tabelas
export function notaDoMes(c: ContaMesParceiro, fmt: (v: number) => string): string | null {
  if (c.fechado) return `fechado no valor pago${round2(c.bruto) !== round2(c.total) ? ` · pela regra seria ${fmt(c.bruto)}` : ''}`
  if (c.comCustos) {
    const tot = round2(c.custos.reduce((s, x) => s + x.valor, 0))
    return tot ? `depois de ${fmt(tot)} de custos` : null
  }
  return null
}
