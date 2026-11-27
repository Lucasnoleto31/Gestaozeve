import { describe, expect, it } from 'vitest'
import { BOVESPA_PADRAO, lerDesdeBovespa, lerPctBovespa, lerRegraBovespa, receitaDoVolume, textoRegraBovespa } from './receitaBovespa'

describe('regra da receita de Bovespa', () => {
  it('a regra padrão da Genial: 0,5 % desde novembro/26', () => {
    expect(lerRegraBovespa(BOVESPA_PADRAO.GENIAL.pct, BOVESPA_PADRAO.GENIAL.desde)).toEqual({ pct: 0.5, desde: '2026-11-01' })
  })
  it('lê percentual e mês nas duas formas e recusa o resto', () => {
    expect(lerPctBovespa('0.5')).toBe(0.5)
    expect(lerPctBovespa('101')).toBeNull()
    expect(lerPctBovespa('')).toBeNull()
    expect(lerDesdeBovespa('11/2026')).toBe('2026-11-01')
    expect(lerDesdeBovespa('2026-13')).toBeNull()
    expect(lerDesdeBovespa('nov')).toBeNull()
    expect(lerRegraBovespa('0,5', '')).toBeNull()
  })
  it('0,5 % do financeiro a partir do mês de início; antes, zero', () => {
    const r = { pct: 0.5, desde: '2026-11-01' }
    expect(receitaDoVolume(10000, '2026-11-03', r)).toBe(50)
    expect(receitaDoVolume(12345.67, '2026-12-01', r)).toBe(61.73)
    expect(receitaDoVolume(10000, '2026-10-31', r)).toBe(0)
    expect(receitaDoVolume(10000, '2026-11-03', null)).toBe(0)
    expect(receitaDoVolume(0, '2026-11-03', r)).toBe(0)
  })
  it('diz a regra por extenso', () => {
    expect(textoRegraBovespa({ pct: 0.5, desde: '2026-11-01' })).toBe('0,5 % do financeiro negociado, desde 11/2026')
  })
})
