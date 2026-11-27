import { describe, expect, it } from 'vitest'
import {
  REGRAS_PADRAO, comissaoConsorcio, comissaoSeguro, doMes, gravarRegraConsorcio, gravarRegraSeguro,
  lerRegraConsorcio, lerRegraSeguro, somaParcelas, textoRegraConsorcio, textoRegraSeguro,
} from './consorcioSeguro'

describe('regras de consórcio e seguro', () => {
  it('lê as regras padrão das duas corretoras', () => {
    expect(lerRegraConsorcio(REGRAS_PADRAO.GENIAL.consorcio)).toEqual({ pctCarta: 3, pctZeve: 100 })
    expect(lerRegraConsorcio(REGRAS_PADRAO.BTG.consorcio)).toEqual({ pctCarta: 2, pctZeve: 50 })
    expect(lerRegraSeguro(REGRAS_PADRAO.GENIAL.seguro)).toEqual({ pctParcela: 50, meses: 24, pctZeve: 100 })
    expect(lerRegraSeguro(REGRAS_PADRAO.BTG.seguro)).toEqual({ pctParcela: 50, meses: 24, pctZeve: 30 })
  })
  it('aceita vírgula e recusa o que não é regra', () => {
    expect(lerRegraConsorcio('2,5:50')).toEqual({ pctCarta: 2.5, pctZeve: 50 })
    for (const v of ['', 'x', '3:200', '-1', '3:50:1', null]) expect(lerRegraConsorcio(v), String(v)).toBeNull()
    for (const v of ['50', '50:0', '50:2.5', '150:24', '50:24:30:1', '50:200', null]) expect(lerRegraSeguro(v), String(v)).toBeNull()
  })
  it('grava na forma curta e volta igual', () => {
    expect(gravarRegraConsorcio({ pctCarta: 3, pctZeve: 100 })).toBe('3')
    expect(gravarRegraConsorcio({ pctCarta: 2, pctZeve: 50 })).toBe('2:50')
    expect(gravarRegraSeguro({ pctParcela: 50, meses: 24, pctZeve: 100 })).toBe('50:24')
    expect(gravarRegraSeguro({ pctParcela: 50, meses: 24, pctZeve: 30 })).toBe('50:24:30')
    // casas decimais com vírgula: lidas de volta iguais (com ponto, "2.125" viraria 2125 e a regra sumiria)
    expect(gravarRegraConsorcio({ pctCarta: 2.125, pctZeve: 100 })).toBe('2,125')
    expect(lerRegraConsorcio(gravarRegraConsorcio({ pctCarta: 2.125, pctZeve: 100 }))).toEqual({ pctCarta: 2.125, pctZeve: 100 })
    expect(lerRegraSeguro(gravarRegraSeguro({ pctParcela: 50, meses: 24, pctZeve: 33.333 }))).toEqual({ pctParcela: 50, meses: 24, pctZeve: 33.333 })
  })
  it('diz a regra por extenso', () => {
    expect(textoRegraConsorcio({ pctCarta: 3, pctZeve: 100 })).toBe('3 % da carta, de uma vez, no mês da venda')
    expect(textoRegraConsorcio({ pctCarta: 2, pctZeve: 50 })).toBe('2 % da carta para o escritório, de uma vez, no mês da venda; a Zeve fica com 50 %')
    expect(textoRegraSeguro({ pctParcela: 50, meses: 24, pctZeve: 30 })).toBe('50 % de cada parcela do prêmio nos primeiros 24 meses para o escritório; a Zeve fica com 30 %')
  })
})

describe('comissão do consórcio', () => {
  it('Genial: 3 % da carta, de uma vez, no mês da venda', () => {
    expect(comissaoConsorcio({ valor_carta: 100000, inicio: '2026-11-18' }, { pctCarta: 3, pctZeve: 100 }))
      .toEqual([{ mes: '2026-11-01', bruta: 3000, parte: 3000, imposto: 0, liquida: 3000 }])
  })
  it('BTG: 2 % da carta para o escritório, 50 % disso para a Zeve, menos 16,5 % de imposto', () => {
    expect(comissaoConsorcio({ valor_carta: 100000, inicio: '2026-11-18' }, { pctCarta: 2, pctZeve: 50 }, 16.5))
      .toEqual([{ mes: '2026-11-01', bruta: 2000, parte: 1000, imposto: 165, liquida: 835 }])
  })
  it('sem regra, sem início ou sem valor não gera nada', () => {
    expect(comissaoConsorcio({ valor_carta: 100000, inicio: '2026-11-18' }, null)).toEqual([])
    expect(comissaoConsorcio({ valor_carta: 0, inicio: '2026-11-18' }, { pctCarta: 3, pctZeve: 100 })).toEqual([])
    expect(comissaoConsorcio({ valor_carta: 100, inicio: '' }, { pctCarta: 3, pctZeve: 100 })).toEqual([])
  })
})

describe('comissão do seguro', () => {
  it('Genial: 50 % de cada parcela por 24 meses (prêmio de R$ 200 → R$ 100 por mês)', () => {
    const ps = comissaoSeguro({ premio_mensal: 200, inicio: '2026-11-05' }, { pctParcela: 50, meses: 24, pctZeve: 100 })
    expect(ps).toHaveLength(24)
    expect(ps[0]).toEqual({ mes: '2026-11-01', bruta: 100, parte: 100, imposto: 0, liquida: 100 })
    expect(ps[1].mes).toBe('2026-12-01')
    expect(ps[2].mes).toBe('2027-01-01')
    expect(ps[23].mes).toBe('2028-10-01')
    expect(somaParcelas(ps)).toEqual({ bruta: 2400, parte: 2400, imposto: 0, liquida: 2400 })
  })
  it('BTG: o escritório recebe 50 % da parcela, a Zeve 30 % disso, menos o imposto', () => {
    const ps = comissaoSeguro({ premio_mensal: 200, inicio: '2026-11-05' }, { pctParcela: 50, meses: 24, pctZeve: 30 }, 16.5)
    expect(ps[0]).toEqual({ mes: '2026-11-01', bruta: 100, parte: 30, imposto: 4.95, liquida: 25.05 })
  })
  it('para no mês do fim quando o seguro acaba antes dos 24 meses', () => {
    const ps = comissaoSeguro({ premio_mensal: 200, inicio: '2026-11-05', fim: '2027-02-10' }, { pctParcela: 50, meses: 24, pctZeve: 100 })
    expect(ps.map(p => p.mes)).toEqual(['2026-11-01', '2026-12-01', '2027-01-01', '2027-02-01'])
    expect(comissaoSeguro({ premio_mensal: 200, inicio: '2026-11-05', fim: '2026-10-01' }, { pctParcela: 50, meses: 24, pctZeve: 100 })).toEqual([])
  })
  it('as parcelas de um mês', () => {
    const ps = comissaoSeguro({ premio_mensal: 200, inicio: '2026-11-05' }, { pctParcela: 50, meses: 24, pctZeve: 100 })
    expect(doMes(ps, '2027-01-01').liquida).toBe(100)
    expect(doMes(ps, '2030-01-01').liquida).toBe(0)
  })
})
