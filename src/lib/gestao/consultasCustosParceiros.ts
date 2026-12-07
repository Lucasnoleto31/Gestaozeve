// Leitura dos custos e dos fechamentos dos parceiros (S72): fechamentos de mês, custos em percentual por
// corretora (com vigência) e custos em reais por parceiro e mês. Antes da S72 rodar, nada (a conta segue a de
// sempre). Só servidor; a conta fica em custosParceiros.ts.
import { cache } from 'react'
import { equipe, falha, num, str } from './guard'
import { SEM_CUSTOS, type CustosParceiros, type LinhaExtrato, type TipoLinhaExtrato } from './custosParceiros'

type Row = Record<string, unknown>
const semS72 = (e: { code?: string; message: string } | null) =>
  !!e && (['PGRST205', 'PGRST204', '42P01', '42703'].includes(e.code ?? '') || /does not exist|could not find/i.test(e.message))
const dia1 = (v: unknown) => `${String(v).slice(0, 7)}-01`
const TIPOS: TipoLinhaExtrato[] = ['receita', 'custo', 'subtotal', 'parte', 'info', 'total']

function linhasDoExtrato(v: unknown): LinhaExtrato[] {
  if (!Array.isArray(v)) return []
  return v.flatMap(x => {
    if (!x || typeof x !== 'object') return []
    const o = x as Row
    const tipo = TIPOS.includes(o.tipo as TipoLinhaExtrato) ? (o.tipo as TipoLinhaExtrato) : 'info'
    return [{ rotulo: String(o.rotulo ?? ''), valor: num(o.valor), tipo }]
  })
}

export const custosDosParceiros = cache(async (): Promise<CustosParceiros> => {
  const { db } = await equipe()
  const [f, p, m] = await Promise.all([
    db.from('parceiro_fechamentos').select('parceiro, mes_ref, valor, linhas, observacao'),
    db.from('parceiro_custos_pct').select('corretora, vigencia, ordem, item, pct'),
    db.from('parceiro_custos_mes').select('parceiro, corretora, mes_ref, item, valor'),
  ])
  if (semS72(f.error) || semS72(p.error) || semS72(m.error)) return SEM_CUSTOS
  if (f.error) falha(f.error, 'parceiro_fechamentos')
  if (p.error) falha(p.error, 'parceiro_custos_pct')
  if (m.error) falha(m.error, 'parceiro_custos_mes')
  return {
    instalado: true,
    fechamentos: ((f.data ?? []) as Row[]).map(r => ({ parceiro: String(r.parceiro), mes: dia1(r.mes_ref), valor: num(r.valor), linhas: linhasDoExtrato(r.linhas), observacao: str(r.observacao) })),
    pcts: ((p.data ?? []) as Row[]).map(r => ({ corretora: String(r.corretora), vigencia: dia1(r.vigencia), ordem: num(r.ordem), item: String(r.item), pct: num(r.pct) })),
    doMes: ((m.data ?? []) as Row[]).map(r => ({ parceiro: String(r.parceiro), corretora: String(r.corretora), mes: dia1(r.mes_ref), item: String(r.item), valor: num(r.valor) })),
  }
})
