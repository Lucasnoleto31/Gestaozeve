import { describe, expect, it } from 'vitest'
import { ehFuturo } from './ativos'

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
  it('sem data, vale só a forma (como antes)', () => {
    expect(ehFuturo('MXRF11')).toBe(true)
    expect(ehFuturo('WINZ26', null)).toBe(true)
    expect(ehFuturo('PETR4')).toBe(false)
  })
})
