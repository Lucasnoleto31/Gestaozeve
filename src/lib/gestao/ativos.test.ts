import { describe, expect, it } from 'vitest'
import { ehBolsa, ehFuturo, familiaDoAtivo, produtoDoAtivo } from './ativos'

describe('familiaDoAtivo', () => {
  it('as 3 primeiras letras decidem: WIN, WDO ou Outros', () => {
    expect(familiaDoAtivo('WINZ26')).toBe('WIN')
    expect(familiaDoAtivo('WINFG27')).toBe('WIN')   // com o F que o BTG põe no meio
    expect(familiaDoAtivo('wdo')).toBe('WDO')       // o produto já cortado também serve
    for (const a of ['DOLF27', 'BITV26', 'PETR4', '', null, undefined]) expect(familiaDoAtivo(a), String(a)).toBe('Outros')
    expect(produtoDoAtivo(' winz26 ')).toBe('WIN')
  })
})

describe('ehBolsa', () => {
  it('ações, units, FIIs, ETFs, BDRs, fracionário e opções de ação', () => {
    for (const a of ['PETR4', 'PETR4F', 'ITUB4', 'B3SA3', 'BBAS3', 'MXRF11', 'HGLG11', 'SMAL11', 'BOVA11', 'BERK34', 'AAPL34', 'ITUBL350', 'WEGEK305E', 'DIRRL101']) {
      expect(ehBolsa(a, '2026-11-27'), a).toBe(true)
    }
  })
  it('futuros, DI, cripto à vista e vazio não são bolsa', () => {
    for (const a of ['WINZ26', 'WINFZ26', 'WDOF27', 'BITV26', 'DI1F27', 'XRPBRL', '', null, undefined]) {
      expect(ehBolsa(a, '2026-11-27'), String(a)).toBe(false)
    }
  })
})

describe('ehFuturo', () => {
  it('contratos futuros, com e sem o F do BTG, vencendo perto da data do negócio', () => {
    for (const a of ['WINZ26', 'WINFZ26', 'WDOF27', 'BITV26', 'ICFH27', 'WSPZ26', 'CCMK27', 'SOLX26', 'ETRZ26', 'DOLF27']) {
      expect(ehFuturo(a, '2026-11-27'), a).toBe(true)
    }
    expect(ehFuturo('winz26', '2026-11-27')).toBe(true)
  })
  it('FII, ETF e BDR com cara de futuro não são futuro (o ano não é de vencimento)', () => {
    for (const a of ['MXRF11', 'HGLG11', 'BTLG11', 'HGRU11', 'RBRX11', 'SNAG11', 'XPSF11', 'KLBN11', 'BITH11', 'BOVV11', 'BERK34', 'NFLX34']) {
      expect(ehFuturo(a, '2026-11-27'), a).toBe(false)
    }
  })
  it('ações, opções e o resto continuam fora (a regra antiga já não aceitava)', () => {
    for (const a of ['PETR4', 'ITUB4', 'B3SA3', 'SMAL11', 'ITUBL350', 'XRPBRL', 'DI1F27', '', null, undefined]) {
      expect(ehFuturo(a, '2026-11-27'), String(a)).toBe(false)
    }
  })
  it('a janela do ano anda com a data: do ano anterior até quatro anos à frente', () => {
    expect(ehFuturo('WINF27', '2026-12-30')).toBe(true)
    expect(ehFuturo('WING30', '2026-12-30')).toBe(true)
    expect(ehFuturo('WING31', '2026-12-30')).toBe(false)
    expect(ehFuturo('WINZ25', '2026-01-02')).toBe(true)
    expect(ehFuturo('WINZ24', '2026-01-02')).toBe(false)
  })
  it('PRAZO conhecido: a janela separa os BDRs de final 34 só até 2029 (em 2030 eles passam; ver o comentário em ativos.ts)', () => {
    expect(ehFuturo('BERK34', '2029-12-28')).toBe(false)
    expect(ehFuturo('NFLX34', '2029-12-28')).toBe(false)
    expect(ehFuturo('BERK34', '2030-01-02')).toBe(true)   // o limite: a regra precisa da lista de raízes antes de 2030
  })
  it('sem data, vale só a forma (como antes)', () => {
    expect(ehFuturo('MXRF11')).toBe(true)
    expect(ehFuturo('WINZ26', null)).toBe(true)
    expect(ehFuturo('PETR4')).toBe(false)
  })
})
