import { describe, expect, it } from 'vitest'
import { acoesDosLotesDoMes, bovespaDoMes, ehZeragem, mesesComNegocio, type AcaoDosLotes, type NegocioBovespa } from './acoesDaFicha'

const negocio = (data: string, conta: string | null, ativo: string, volume: number, p: Partial<NegocioBovespa> = {}): NegocioBovespa => ({
  data, conta_id: conta, ativo, classe: 'Ação', volume, modo: 'DMA', ...p,
})
const REGRA = { pct: 0.5, desde: '2026-11-01' }

describe('bovespaDoMes', () => {
  // conta 1: 1.000,10 + 999,90 + 2.000,00 = 4.000,00 → R$ 20,00; conta 2: 333,33 → R$ 1,67 (a regra sobre o volume de
  // cada conta no mês). O negócio de outubro fica de fora de novembro.
  const negocios = [
    negocio('2026-11-05', 'c1', 'PETR4', 1000.1), negocio('2026-11-05', 'c1', 'VALE3', 2000, { modo: 'MESA/ZERAGEM' }),
    negocio('2026-11-06', 'c1', 'PETR4', 999.9), negocio('2026-11-06', 'c2', 'BOVA11', 333.33, { classe: null }),
    negocio('2026-10-30', 'c1', 'PETR4', 5000),
  ]

  it('por ativo, do maior volume para o menor, com o total do mês e a receita pela regra em cada conta', () => {
    const m = bovespaDoMes(negocios, '2026-11-01', REGRA)
    expect(m.ativos).toEqual([
      { ativo: 'PETR4', classe: 'Ação', dias: 2, negocios: 2, volume: 2000, zeragem: 0 },
      { ativo: 'VALE3', classe: 'Ação', dias: 1, negocios: 1, volume: 2000, zeragem: 1 },
      { ativo: 'BOVA11', classe: null, dias: 1, negocios: 1, volume: 333.33, zeragem: 0 },
    ])
    expect(m).toMatchObject({ dias: 2, negocios: 4, volume: 4333.33, receita: 21.67 })
  })

  it('sem regra, ou antes do início dela, a receita é zero; mês sem negócio fica vazio', () => {
    expect(bovespaDoMes(negocios, '2026-11-01', null).receita).toBe(0)
    expect(bovespaDoMes(negocios, '2026-10-01', REGRA)).toMatchObject({ negocios: 1, volume: 5000, receita: 0 })
    expect(bovespaDoMes(negocios, '2026-12-01', REGRA)).toEqual({ ativos: [], dias: 0, negocios: 0, volume: 0, receita: 0 })
  })
})

describe('acoesDosLotesDoMes', () => {
  const linha = (data: string, ativo: string, qtd: number, tarifa: number): AcaoDosLotes => ({ data, ativo, qtd, tarifa })

  it('por ativo, da maior receita para a menor: dias, linhas, quantidade e a corretagem de cada linha', () => {
    const m = acoesDosLotesDoMes([
      linha('2026-11-03', 'PETR4', 100, 9), linha('2026-11-03', 'PETR4', 200, 9), linha('2026-11-10', 'PETR4', 50, 9),
      linha('2026-11-12', 'MXRF11', 10, 0), linha('2026-10-15', 'VALE3', 100, 9),
    ], '2026-11-01')
    expect(m.ativos).toEqual([
      { ativo: 'PETR4', dias: 2, negocios: 3, quantidade: 350, receita: 27 },
      { ativo: 'MXRF11', dias: 1, negocios: 1, quantidade: 10, receita: 0 },
    ])
    expect(m).toMatchObject({ dias: 3, negocios: 4, receita: 27 })
  })
})

describe('mesesComNegocio e ehZeragem', () => {
  it('os meses com negócio, do mais novo para o mais antigo; zeragem é o modo da mesa', () => {
    expect(mesesComNegocio([{ data: '2026-10-30' }, { data: '2026-11-05' }, { data: '2026-11-27' }, { data: '2026-09-01' }])).toEqual(['2026-11-01', '2026-10-01', '2026-09-01'])
    expect(ehZeragem('MESA/ZERAGEM')).toBe(true)
    expect(ehZeragem('DMA')).toBe(false)
    expect(ehZeragem(null)).toBe(false)
  })
})
