import { describe, expect, it } from 'vitest'
import {
  BOVESPA_PADRAO, bovespaDaFicha, bovespaPorCliente, bovespaPorMes, comBovespa, lerDesdeBovespa, lerPctBovespa, lerRegraBovespa, medirBovespa,
  projecaoComBovespa, receitaDoVolume, regraDaCorretora, textoRegraBovespa, type LinhaBovespa,
} from './receitaBovespa'
import type { ProjecaoMes } from './projecao'
import type { ClienteRow } from './tipos'

const linha = (p: Partial<LinhaBovespa>): LinhaBovespa => ({ mes_ref: '2026-11-01', cliente_id: 'a', conta_id: 'c1', volume: 0, negocios: 1, ultimo_dia: null, receita_bolsa: 0, ...p })
const REGRA = { pct: 0.5, desde: '2026-11-01' }

describe('regra de cada corretora', () => {
  it('Genial: o gravado em Parâmetros, ou o padrão quando vazio; inválido avisa', () => {
    expect(regraDaCorretora('GENIAL')).toEqual({ regra: REGRA, invalida: false })
    expect(regraDaCorretora('GENIAL', '0,4', '2026-12')).toEqual({ regra: { pct: 0.4, desde: '2026-12-01' }, invalida: false })
    expect(regraDaCorretora('GENIAL', '', '  ')).toEqual({ regra: REGRA, invalida: false })
    expect(regraDaCorretora('GENIAL', 'meio', null)).toEqual({ regra: null, invalida: true })
  })
  it('BTG e XP: nunca há regra (a receita de ações do BTG já está nos lotes), nem com bovespa_pct gravado', () => {
    expect(regraDaCorretora('BTG', '0,5', '2026-11')).toEqual({ regra: null, invalida: false })
    expect(regraDaCorretora('XP')).toEqual({ regra: null, invalida: false })
  })
})

describe('medir e somar o Bovespa', () => {
  it('Genial: a regra sobre o volume de cada linha, zero antes do início; BTG: a parte de bolsa dos lotes', () => {
    const g = medirBovespa([linha({ volume: 10000 }), linha({ mes_ref: '2026-10-01', volume: 5000 }), linha({ volume: 333.33, receita_bolsa: 9 })], REGRA)
    expect(g.map(e => e.receita)).toEqual([50, 0, 1.67])
    const b = medirBovespa([linha({ receita_bolsa: 9 }), linha({ receita_bolsa: 7.755 })], null)
    expect(b.map(e => e.receita)).toEqual([9, 7.76])
  })
  it('por mês: a corretora inteira ou só quem tem cliente, com o último dia com negócio', () => {
    const e = medirBovespa([
      linha({ volume: 10000, ultimo_dia: '2026-11-20' }), linha({ cliente_id: null, conta_id: null, volume: 2000, ultimo_dia: '2026-11-26' }),
      linha({ mes_ref: '2026-12-01', volume: 4000 }),
    ], REGRA)
    expect(Object.fromEntries(bovespaPorMes(e))).toEqual({
      '2026-11-01': { receita: 60, volume: 12000, ultimoDia: '2026-11-26' }, '2026-12-01': { receita: 20, volume: 4000, ultimoDia: null },
    })
    expect(bovespaPorMes(e, true).get('2026-11-01')).toEqual({ receita: 50, volume: 10000, ultimoDia: '2026-11-20' })
  })
  it('por cliente: o mês, os 12 meses até ele e o histórico sem teto (como a lista de clientes)', () => {
    const e = medirBovespa([
      linha({ volume: 10000 }), linha({ conta_id: 'c2', volume: 2000 }), linha({ mes_ref: '2026-12-01', volume: 4000 }),
      linha({ cliente_id: 'b', volume: 1000 }), linha({ cliente_id: null, volume: 9999 }),
    ], REGRA)
    expect(bovespaPorCliente(e, '2026-11-01').get('a')).toEqual({ mes: 60, doze: 60, total: 80, volumeMes: 12000 })
    expect(bovespaPorCliente(e, '2026-12-01').get('a')).toEqual({ mes: 20, doze: 80, total: 80, volumeMes: 4000 })
    expect(bovespaPorCliente(e, '2027-11-01').get('a')).toEqual({ mes: 0, doze: 20, total: 80, volumeMes: 0 })   // nov/26 saiu da janela de 12 meses; dez/26 ainda está
    expect(bovespaPorCliente(e, '2026-11-01').size).toBe(2)
  })
})

describe('Bovespa da ficha', () => {
  it('o do cliente por mês e o de todos os clientes no mês de referência (sem as contas sem cliente)', () => {
    const e = medirBovespa([
      linha({ volume: 10000 }), linha({ conta_id: 'c2', volume: 2000, ultimo_dia: '2026-11-20' }), linha({ mes_ref: '2026-10-01', receita_bolsa: 9 }),
      linha({ cliente_id: 'b', volume: 4000 }), linha({ cliente_id: null, conta_id: null, volume: 8000 }),
    ], REGRA)
    const f = bovespaDaFicha(e, 'a', '2026-11-01', true)
    expect(f.soma).toBe(true)
    expect(Object.fromEntries(f.porMes)).toEqual({ '2026-11-01': { receita: 60, volume: 12000, ultimoDia: '2026-11-20' }, '2026-10-01': { receita: 0, volume: 0, ultimoDia: null } })
    expect(f.mesCorretora).toBe(80)
    expect(bovespaDaFicha([], 'a', '2026-11-01', false)).toEqual({ soma: false, porMes: new Map(), mesCorretora: 0 })
  })
})

describe('clientes com o Bovespa', () => {
  const cli = { cliente_id: 'a', receita_mes: 100, receita_12m: 1000, receita_total: 5000 } as ClienteRow
  it('sem Bovespa, os números de cada cliente ficam os mesmos', () => {
    const [x] = comBovespa([cli], new Map(), true)
    expect(x).toEqual({ ...cli, bovespa_mes: 0, bovespa_12m: 0, bovespa_total: 0, volume_bovespa_mes: 0, receita_lotes_mes: 100 })
  })
  it('Genial soma na receita do mês, de 12 meses e do histórico; o BTG só mostra à parte', () => {
    const mapa = new Map([['a', { mes: 50, doze: 80, total: 90, volumeMes: 10000 }]])
    const [g] = comBovespa([cli], mapa, true)
    expect([g.receita_mes, g.receita_12m, g.receita_total, g.receita_lotes_mes, g.bovespa_mes]).toEqual([150, 1080, 5090, 100, 50])
    const [b] = comBovespa([cli], mapa, false)
    expect([b.receita_mes, b.receita_12m, b.receita_total, b.receita_lotes_mes, b.bovespa_mes]).toEqual([100, 1000, 5000, 100, 50])
  })
})

describe('projeção com o Bovespa', () => {
  const p: ProjecaoMes = {
    mesRef: '2026-12-01', mesAnterior: '2026-11-01', ultimaData: '2026-12-10', parcial: true, metodo: 'historico', diasDecorridos: 8, diasTotal: 20, diasComGiro: 8, diasComGiroAnterior: 19,
    fracao: 8 / 20, fracaoEsperada: 0.4, mesesHistorico: 6,
    lotes: { realizado: 1000, projetado: 2500, baixo: 2300, alto: 2700, linear: 2600, anteriorMesmoPonto: 900, anteriorTotal: 2200 },
    receita: { realizado: 1000, projetado: 2500, baixo: 2300, alto: 2700, linear: 2600, anteriorMesmoPonto: 800, anteriorTotal: 2000 },
    fator: { lotes: 2.5, receita: 2.5 },
  }
  it('sem Bovespa, a mesma projeção', () => {
    expect(projecaoComBovespa(p, 0, 0)).toBe(p)
  })
  it('soma o Bovespa do mês pelo ritmo do giro e o do mês anterior na mesma fração do giro', () => {
    const q = projecaoComBovespa(p, 100, 300)
    expect(q.receita).toEqual({ realizado: 1100, projetado: 2750, baixo: 2550, alto: 2950, linear: 2850, anteriorMesmoPonto: 920, anteriorTotal: 2300 })
    expect(q.fator).toEqual({ lotes: 2.5, receita: 2.5 })
    expect(q.lotes).toBe(p.lotes)
    // BOVESPA lançado até o mesmo dia dos lotes: igual a não saber o dia
    expect(projecaoComBovespa(p, 100, 300, '2026-12-10')).toEqual(q)
  })
  it('BOVESPA lançado até outro dia: o previsto vai pelos pregões até ele, e o mesmo ponto, pelos dias com giro', () => {
    // 01 a 04/12/2026 = 4 dos 20 pregões de dezembro: o Bovespa vai × 20/4. Com os lotes até 10/12 (8 dias com
    // giro), até 04/12 são 4, e o mês anterior leva 4 dos 19 dele no mesmo ponto
    const q = projecaoComBovespa(p, 100, 300, '2026-12-04')
    expect([q.receita.realizado, q.receita.projetado, q.receita.baixo, q.receita.alto, q.receita.linear, q.receita.anteriorTotal]).toEqual([1100, 3000, 2800, 3200, 3100, 2300])
    expect(q.receita.anteriorMesmoPonto).toBeCloseTo(800 + 300 * 4 / 19, 6)
    expect(q.fator.receita).toBeCloseTo(3000 / 1100, 9)
    // BOVESPA um dia à frente dos lotes: 9 dias; e nunca mais que o mês anterior inteiro
    expect(projecaoComBovespa(p, 100, 300, '2026-12-11').receita.anteriorMesmoPonto).toBeCloseTo(800 + 300 * 9 / 19, 6)
    expect(projecaoComBovespa({ ...p, diasComGiro: 19 }, 100, 300, '2026-12-11').receita.anteriorMesmoPonto).toBeCloseTo(800 + 300, 6)
  })
  it('entre um arquivo e o outro só contam os pregões: de 23 para 28/12 passa um dia, e não três', () => {
    const natal: ProjecaoMes = { ...p, ultimaData: '2026-12-23', diasDecorridos: 17, diasComGiro: 17 }
    const q = projecaoComBovespa(natal, 100, 300, '2026-12-28')
    expect(q.receita.projetado).toBeCloseTo(2500 + 100 * 20 / 18, 6)
    expect(q.receita.anteriorMesmoPonto).toBeCloseTo(800 + 300 * 18 / 19, 6)
  })
  it('mês fechado: o Bovespa soma inteiro no realizado e no previsto', () => {
    const fechado: ProjecaoMes = { ...p, parcial: false, metodo: 'fechado', fator: { lotes: 1, receita: 1 },
      receita: { realizado: 2000, projetado: 2000, baixo: 2000, alto: 2000, linear: 2000, anteriorMesmoPonto: 1900, anteriorTotal: 1900 } }
    const q = projecaoComBovespa(fechado, 100, 50, '2026-12-04')
    expect(q.receita).toEqual({ realizado: 2100, projetado: 2100, baixo: 2100, alto: 2100, linear: 2100, anteriorMesmoPonto: 1950, anteriorTotal: 1950 })
  })
})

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
