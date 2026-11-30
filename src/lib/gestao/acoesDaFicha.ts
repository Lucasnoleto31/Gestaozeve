// Ficha do cliente › Carteira › "Ações negociadas (Bovespa)": o que o cliente negociou em ações num mês, por ativo.
// Pedido do Lucas de 30/11/2026 ("na aba carteira não carregou o bovespa dele"). É o que ele NEGOCIOU: o que ele tem em
// carteira chega com o arquivo de posição. Só funções puras (acoesDaFicha.test.ts); a leitura está em
// consultasAcoesDaFicha.ts.
//  - Genial: os negócios do arquivo BOVESPA (bovespa_negocios, S65), por ativo: a classe como veio, os dias, os
//    negócios e o volume. A receita do mês é a regra de Parâmetros sobre o volume de cada conta no mês, a mesma conta da
//    receita do Mês a mês (bovespa_mensal, S67, e medirBovespa). "zeragem" = negócio com o modo MESA/ZERAGEM.
//  - BTG (e onde as ações vêm no relatório de lotes): as linhas de ação e de posição em papel de bolsa que contam para a
//    receita (as da S67), por ativo: os dias, a quantidade e a receita (a corretagem fixa de cada linha, que já está na
//    receita dos lotes). Sem volume: o arquivo do BTG não traz.
import { receitaDoVolume, type RegraBovespa } from './receitaBovespa'

// Um negócio do arquivo BOVESPA do cliente (uma linha por dia, conta e ativo, com o volume em R$)
export type NegocioBovespa = { data: string; conta_id: string | null; ativo: string; classe: string | null; volume: number; modo: string | null }
// Uma linha de ação ou de posição em papel de bolsa dos lotes do cliente
export type AcaoDosLotes = { data: string; ativo: string; qtd: number; tarifa: number }

const mesDoDia = (data: string) => `${data.slice(0, 7)}-01`
const emCentavos = (v: number) => Math.round(v * 100)
const centavos = (v: number) => Math.round(v * 100) / 100

// Negócio feito pela mesa: o modo traz ZERAGEM (MESA/ZERAGEM), o mesmo texto que marca a zeragem nos lotes
export const ehZeragem = (modo: string | null | undefined) => (modo ?? '').toUpperCase().includes('ZERAGEM')

// Os meses com negócio ('AAAA-MM-01'), do mais novo para o mais antigo
export function mesesComNegocio(linhas: readonly { data: string }[]): string[] {
  return [...new Set(linhas.map(l => mesDoDia(l.data)))].sort((a, b) => b.localeCompare(a))
}

// ── Genial: o arquivo BOVESPA ───────────────────────────────────────────────
// zeragem = quantos dos negócios do ativo no mês foram feitos pela mesa
export type AtivoDoBovespa = { ativo: string; classe: string | null; dias: number; negocios: number; volume: number; zeragem: number }
export type BovespaDoMesNaFicha = { ativos: AtivoDoBovespa[]; dias: number; negocios: number; volume: number; receita: number }

// Os negócios de um mês ('AAAA-MM-01') por ativo, do maior volume para o menor, e o total do mês. receita = a regra
// sobre o volume de cada conta no mês, somada (sem regra, ou antes do início dela, zero: como na receita do mês).
export function bovespaDoMes(negocios: readonly NegocioBovespa[], mes: string, regra: RegraBovespa | null): BovespaDoMesNaFicha {
  const porAtivo = new Map<string, { classe: string | null; dias: Set<string>; negocios: number; centavos: number; zeragem: number }>()
  const porConta = new Map<string, number>()
  const dias = new Set<string>()
  let total = 0, n = 0
  for (const x of negocios) {
    if (mesDoDia(x.data) !== mes) continue
    const c = emCentavos(x.volume)
    let a = porAtivo.get(x.ativo)
    if (!a) {
      a = { classe: null, dias: new Set(), negocios: 0, centavos: 0, zeragem: 0 }
      porAtivo.set(x.ativo, a)
    }
    if (a.classe == null) a.classe = x.classe
    a.dias.add(x.data)
    a.negocios++
    a.centavos += c
    if (ehZeragem(x.modo)) a.zeragem++
    const conta = x.conta_id ?? ''
    porConta.set(conta, (porConta.get(conta) ?? 0) + c)
    dias.add(x.data)
    total += c
    n++
  }
  let receita = 0
  for (const c of porConta.values()) receita = centavos(receita + receitaDoVolume(c / 100, mes, regra))
  return {
    ativos: [...porAtivo.entries()]
      .map(([ativo, a]) => ({ ativo, classe: a.classe, dias: a.dias.size, negocios: a.negocios, volume: a.centavos / 100, zeragem: a.zeragem }))
      .sort((x, y) => y.volume - x.volume || x.ativo.localeCompare(y.ativo, 'pt-BR')),
    dias: dias.size, negocios: n, volume: total / 100, receita,
  }
}

// ── BTG: as linhas de ação dos lotes ────────────────────────────────────────
export type AtivoDosLotes = { ativo: string; dias: number; negocios: number; quantidade: number; receita: number }
export type AcoesDoMesNaFicha = { ativos: AtivoDosLotes[]; dias: number; negocios: number; receita: number }

// As linhas de um mês ('AAAA-MM-01') por ativo, da maior receita para a menor, e o total do mês. negocios = linhas do
// relatório (cada uma é uma operação); receita = a corretagem fixa de cada linha, a mesma que está na receita dos lotes.
export function acoesDosLotesDoMes(linhas: readonly AcaoDosLotes[], mes: string): AcoesDoMesNaFicha {
  const porAtivo = new Map<string, { dias: Set<string>; negocios: number; quantidade: number; receita: number }>()
  const dias = new Set<string>()
  let receita = 0, n = 0
  for (const l of linhas) {
    if (mesDoDia(l.data) !== mes) continue
    let a = porAtivo.get(l.ativo)
    if (!a) {
      a = { dias: new Set(), negocios: 0, quantidade: 0, receita: 0 }
      porAtivo.set(l.ativo, a)
    }
    a.dias.add(l.data)
    a.negocios++
    a.quantidade += l.qtd
    a.receita += l.tarifa
    dias.add(l.data)
    receita += l.tarifa
    n++
  }
  return {
    ativos: [...porAtivo.entries()]
      .map(([ativo, a]) => ({ ativo, dias: a.dias.size, negocios: a.negocios, quantidade: a.quantidade, receita: centavos(a.receita) }))
      .sort((x, y) => y.receita - x.receita || y.quantidade - x.quantidade || x.ativo.localeCompare(y.ativo, 'pt-BR')),
    dias: dias.size, negocios: n, receita: centavos(receita),
  }
}
