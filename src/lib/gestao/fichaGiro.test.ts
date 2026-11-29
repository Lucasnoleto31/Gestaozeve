import { describe, expect, it } from 'vitest'
import { diasSemCorretagem, diasSemLote, lotesOperados, porFamilia, primeiroDia, ritmoDoCliente, type LoteDaFicha } from './fichaGiro'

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

describe('ritmoDoCliente', () => {
  // sexta 27/11/2026 é o último dia lançado: 30 dias = 29/10 a 27/11 (22 de segunda a sexta); 90 dias = 30/08 a
  // 27/11 (65). O dia 10/11 só tem zeragem: conta como dia com giro, com zero lote. O lote de 30/11 veio depois.
  const lotes = [
    lote('2026-09-15', 'WIN', 40), lote('2026-11-03', 'WIN', 120), lote('2026-11-10', 'WIN', 6, { zeragem: true }),
    lote('2026-11-27', 'WIN', 60), lote('2026-11-27', 'WDO', 40), lote('2026-11-30', 'WIN', 500),
  ]

  it('lotes por dia útil e dias com giro em 30 e 90 dias, até o último dia lançado; o gráfico só tem dias com lote', () => {
    const r = ritmoDoCliente(lotes, '2026-11-27', '2026-01-05')
    expect(r.janelas).toEqual([
      { dias: 30, inicio: '2026-10-29', fim: '2026-11-27', desdeMigracao: false, diasUteis: 22, diasComGiro: 3, lotes: 220, porDiaUtil: 10 },
      { dias: 90, inicio: '2026-08-30', fim: '2026-11-27', desdeMigracao: false, diasUteis: 65, diasComGiro: 4, lotes: 260, porDiaUtil: 4 },
    ])
    expect(r.serie).toEqual([{ dia: '2026-09-15', lotes: 40 }, { dia: '2026-11-03', lotes: 120 }, { dia: '2026-11-27', lotes: 100 }])
  })

  it('cliente novo: a janela começa na migração; as duas iguais viram uma; traço com menos de 5 dias úteis', () => {
    // migrou há 40 dias: a de 30 fica inteira, a de 90 começa na migração (19/10 a 27/11 = 30 dias úteis)
    const quarenta = ritmoDoCliente(lotes, '2026-11-27', '2026-10-19')
    expect(quarenta.janelas.map(j => [j.dias, j.inicio, j.desdeMigracao, j.diasUteis, j.lotes])).toEqual([[30, '2026-10-29', false, 22, 220], [90, '2026-10-19', true, 30, 220]])
    expect(quarenta.serie.map(d => d.dia)).toEqual(['2026-11-03', '2026-11-27'])
    // migrou na segunda 23/11: as duas janelas são a mesma (5 dias úteis)
    expect(ritmoDoCliente(lotes, '2026-11-27', '2026-11-23').janelas).toEqual([
      { dias: 90, inicio: '2026-11-23', fim: '2026-11-27', desdeMigracao: true, diasUteis: 5, diasComGiro: 1, lotes: 100, porDiaUtil: 20 },
    ])
    // migrou na quarta 25/11: 3 dias úteis, a média não aparece
    expect(ritmoDoCliente(lotes, '2026-11-27', '2026-11-25').janelas[0]).toMatchObject({ diasUteis: 3, diasComGiro: 1, porDiaUtil: null })
  })

  it('sem último dia lançado, sem lote na janela ou com a migração depois dela, não há ritmo', () => {
    const vazio = { janelas: [], serie: [] }
    expect(ritmoDoCliente(lotes, null, null)).toEqual(vazio)
    expect(ritmoDoCliente([lote('2026-05-04', 'WIN', 80)], '2026-11-27', null)).toEqual(vazio)
    expect(ritmoDoCliente(lotes, '2026-11-27', '2026-12-01')).toEqual(vazio)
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

describe('diasSemCorretagem', () => {
  const FIXA = new Set(['ASSESSOR FIXO'])
  const zero = { tarifa: 0 }

  it('marca o dia em que todos os lotes saíram a zero: pelo cadastro (tarifa) ou por ajuste da operação', () => {
    const dias = diasSemCorretagem([
      lote('2026-11-03', 'WIN', 10, zero),                                             // sem tarifa no cadastro
      lote('2026-11-04', 'WIN', 10, { tarifa: 0, tarifa_manual: 0 }),                  // zerada por ajuste
      lote('2026-11-05', 'WIN', 10, zero), lote('2026-11-05', 'WDO', 4, { tarifa: 0, tarifa_manual: 0 }),   // os dois: vale o cadastro
      lote('2026-11-06', 'WIN', 10, zero), lote('2026-11-06', 'WDO', 4),               // um lote pago: o dia não é marcado
      lote('2026-11-09', 'WIN', 10, { tarifa: 0.33, tarifa_manual: 0.33 }),            // ajuste que paga não marca
    ], FIXA)
    expect([...dias]).toEqual([['2026-11-03', 'tarifa'], ['2026-11-04', 'ajuste'], ['2026-11-05', 'tarifa']])
  })

  it('lote a zero de assessor com zeragem fixa não marca; zeragem, ação e posição não são lote', () => {
    const dias = diasSemCorretagem([
      lote('2026-11-03', 'WIN', 10, { ...zero, assessor_norm: 'ASSESSOR FIXO' }),
      lote('2026-11-04', 'WIN', 10, { ...zero, assessor_norm: 'ASSESSOR FIXO' }), lote('2026-11-04', 'WIN', 6, zero),   // o outro lote do dia é sem tarifa
      lote('2026-11-05', 'WIN', 3, { ...zero, zeragem: true }), lote('2026-11-05', 'PET', 100, { ...zero, acoes: true }), lote('2026-11-05', 'WIN', 2, { ...zero, posicao: true }),
    ], FIXA)
    expect([...dias]).toEqual([['2026-11-04', 'tarifa']])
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
