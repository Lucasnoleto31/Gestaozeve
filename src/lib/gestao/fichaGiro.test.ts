import { describe, expect, it } from 'vitest'
import { diasSemLote, lotesOperados, porFamilia, primeiroDia, type LoteDaFicha } from './fichaGiro'

const lote = (data: string, produto: string, qtd: number, p: Partial<LoteDaFicha> = {}): LoteDaFicha => ({
  id: `${data}-${produto}-${qtd}`, data, produto, qtd, zeragem: false, posicao: false, acoes: false,
  tarifa: 0.25, tarifa_manual: null, zeragem_rs: 16, assessor_norm: 'ASSESSOR UM', ...p,
})

describe('porFamilia', () => {
  it('reparte os lotes do histórico e do mês em WIN, WDO e Outros; zeragem, ação e posição não são lote', () => {
    const r = porFamilia(
      [{ ativo: 'WINZ26', lotes: 600 }, { ativo: 'WINV26', lotes: 300 }, { ativo: 'WDOZ26', lotes: 60 }, { ativo: 'DOLZ26', lotes: 30 }, { ativo: 'BITZ26', lotes: 10 }, { ativo: 'PETR4', lotes: 0 }],
      [
        lote('2026-11-03', 'WIN', 90), lote('2026-11-03', 'WDO', 10), lote('2026-11-04', 'WIN', 40, { zeragem: true }),
        lote('2026-11-04', 'PET', 100, { acoes: true }), lote('2026-11-05', 'WIN', 5, { posicao: true }),
      ],
    )
    expect(r.totalHistorico).toBe(1000)
    expect(r.totalMes).toBe(100)
    expect(r.fatias).toEqual([
      { familia: 'WIN', lotesMes: 90, pctMes: 90, lotesHistorico: 900, pctHistorico: 90 },
      { familia: 'WDO', lotesMes: 10, pctMes: 10, lotesHistorico: 60, pctHistorico: 6 },
      { familia: 'Outros', lotesMes: 0, pctMes: 0, lotesHistorico: 40, pctHistorico: 4 },
    ])
    expect(r.outros).toEqual([{ produto: 'DOL', lotes: 30 }, { produto: 'BIT', lotes: 10 }])
  })

  it('sem a leitura do mês fica só o histórico; sem lote não há percentual', () => {
    expect(porFamilia([{ ativo: 'WINZ26', lotes: 10 }], null)).toMatchObject({ totalMes: null, totalHistorico: 10 })
    const vazio = porFamilia([], [])
    expect(vazio.totalMes).toBe(0)
    expect(vazio.fatias.every(f => f.pctMes == null && f.pctHistorico == null)).toBe(true)
  })
})

describe('diasSemLote', () => {
  it('marca só o dia sem lote nem zeragem: de ação, de posição ou dos dois', () => {
    const dias = diasSemLote([
      lote('2026-11-03', 'PET', 100, { acoes: true }),
      lote('2026-11-04', 'WIN', 5, { posicao: true }),
      lote('2026-11-05', 'PET', 100, { acoes: true }), lote('2026-11-05', 'WIN', 5, { posicao: true }),
      lote('2026-11-06', 'PET', 100, { acoes: true }), lote('2026-11-06', 'WIN', 10),
      lote('2026-11-09', 'PET', 100, { acoes: true }), lote('2026-11-09', 'WIN', 2, { zeragem: true }),
    ])
    expect([...dias]).toEqual([['2026-11-03', 'acoes'], ['2026-11-04', 'posicao'], ['2026-11-05', 'acoes-posicao']])
  })
})

describe('lotesOperados e primeiroDia', () => {
  it('lote operado é a quantidade do que não é zeragem, posição nem ação; o primeiro dia é o mais antigo', () => {
    expect(lotesOperados(lote('2026-11-03', 'WIN', 7))).toBe(7)
    expect(lotesOperados(lote('2026-11-03', 'WIN', 7, { zeragem: true }))).toBe(0)
    expect(primeiroDia([{ data: '2026-11-05' }, { data: '2026-10-30' }, { data: '2026-11-04' }])).toBe('2026-10-30')
    expect(primeiroDia([])).toBeNull()
  })
})
