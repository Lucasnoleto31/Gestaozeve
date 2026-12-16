import { describe, expect, it } from 'vitest'
import {
  diasSemCorretagem, diasSemLote, fechamentoDaPrevisao, lotesOperados, porFamilia, previsaoDoMes, primeiroDia, receitaDoLancamento, ritmoDoCliente,
  type BovespaDaPrevisao, type LoteDaFicha,
} from './fichaGiro'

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

describe('previsaoDoMes', () => {
  // Último dia lançado: sexta 27/11/2026. 30 dias = 29/10 a 27/11 (22 dias úteis); 90 dias = 30/08 a 27/11 (65).
  // Dezembro de 2026 tem 23 dias úteis (segunda a sexta). Receita: lote = qtd × 0,25; zeragem = qtd × 16; ação = a
  // corretagem fixa da linha. Nos 30 dias: 100 + 32 + 80 (zeragem) + 8 (ação) = 220, com 528 lotes; nos 90, mais
  // 30,50 + 9,50 = 260, com 650 lotes. O lote de 30/11 veio depois do último dia lançado e não entra.
  const lotes = [
    lote('2026-09-15', 'WIN', 122), lote('2026-09-16', 'BBA', 10, { acoes: true, tarifa: 9.5 }),
    lote('2026-11-03', 'WIN', 400), lote('2026-11-10', 'WIN', 5, { zeragem: true }),
    lote('2026-11-12', 'PET', 100, { acoes: true, tarifa: 8 }), lote('2026-11-27', 'WIN', 128),
    lote('2026-11-30', 'WIN', 500),
  ]
  const ritmo = ritmoDoCliente(lotes, '2026-11-27', '2026-01-05')
  // regra de 0,5 % desde nov/26 e arquivo lançado de 15/10 a 25/11: o Bovespa conta de 01/11 a 25/11 (18 dias úteis);
  // o negócio de outubro é de antes da regra. 36.000 negociados = R$ 180, R$ 10 por dia útil com arquivo.
  const bovespa: BovespaDaPrevisao = {
    regra: { pct: 0.5, desde: '2026-11-01' },
    negocios: [{ data: '2026-10-20', volume: 50000 }, { data: '2026-11-05', volume: 20000 }, { data: '2026-11-19', volume: 16000 }],
    arquivo: { primeiro: '2026-10-15', ultimo: '2026-11-25' },
  }

  it('receita média por dia útil de cada janela × os dias úteis do mês seguinte; lotes por dia útil × os mesmos dias', () => {
    const p = previsaoDoMes(ritmo, lotes, '2026-12-01', null)
    expect(p).toMatchObject({ mes: '2026-12-01', diasUteis: 23, regraBovespa: null, arquivoDesde: null })
    expect(p!.janelas.map(j => [j.dias, j.receitaLotes, j.porDiaUtil, j.receita, j.lotes, j.bovespa])).toEqual([
      [30, 220, 10, 230, 552, null],
      [90, 260, 4, 92, 230, null],
    ])
  })

  it('Genial: o Bovespa pela regra, com a média só nos dias úteis com arquivo, soma por cima dos lotes', () => {
    const p = previsaoDoMes(ritmo, lotes, '2026-12-01', bovespa)!
    expect(p.regraBovespa).toEqual(bovespa.regra)
    expect(p.arquivoDesde).toBe('2026-10-15')
    expect(p.janelas.map(j => [j.dias, j.porDiaUtil, j.receita, j.lotes])).toEqual([[30, 20, 460, 552], [90, 14, 322, 230]])
    expect(p.janelas[0].bovespa).toEqual({ receita: 180, inicio: '2026-11-01', fim: '2026-11-25', diasUteis: 18 })
    expect(p.janelas.every(j => !j.bovespaDeFora)).toBe(true)
  })

  it('janela sem giro fica de fora, a não ser que o cliente tenha negociado ações nela', () => {
    const soSetembro = [lote('2026-09-15', 'WIN', 130)]
    const r = ritmoDoCliente(soSetembro, '2026-11-27', '2026-01-05')
    expect(previsaoDoMes(r, soSetembro, '2026-12-01', null)!.janelas.map(j => [j.dias, j.receita, j.lotes])).toEqual([[90, 11.5, 46]])
    // com Bovespa nos 30 dias, a janela volta, só com ele: R$ 10 por dia útil, nenhum lote
    expect(previsaoDoMes(r, soSetembro, '2026-12-01', bovespa)!.janelas.map(j => [j.dias, j.receita, j.lotes])).toEqual([[30, 230, 0], [90, 241.5, 46]])
    // mas não com o Bovespa que fica de fora (arquivo de menos de 5 dias úteis)
    const curto: BovespaDaPrevisao = { ...bovespa, negocios: [{ data: '2026-11-24', volume: 10000 }], arquivo: { primeiro: '2026-11-24', ultimo: '2026-11-26' } }
    expect(previsaoDoMes(r, soSetembro, '2026-12-01', curto)!.janelas.map(j => [j.dias, j.bovespaDeFora])).toEqual([[90, true]])
  })

  it('menos de 5 dias úteis: traço; o Bovespa com menos de 5 dias úteis de arquivo fica de fora; sem janela, nada', () => {
    // migrou na quarta 25/11: uma janela só, de 3 dias úteis
    const novo = previsaoDoMes(ritmoDoCliente(lotes, '2026-11-27', '2026-11-25'), lotes, '2026-12-01', null)!
    expect(novo.janelas).toHaveLength(1)
    expect(novo.janelas[0]).toMatchObject({ dias: 90, desdeMigracao: true, porDiaUtil: null, receita: null, lotes: null })
    // arquivo só de 24/11 a 26/11: 3 dias úteis
    const curto: BovespaDaPrevisao = { ...bovespa, negocios: [{ data: '2026-11-24', volume: 10000 }], arquivo: { primeiro: '2026-11-24', ultimo: '2026-11-26' } }
    const p = previsaoDoMes(ritmo, lotes, '2026-12-01', curto)!
    expect(p.janelas.map(j => [j.receita, j.bovespa, j.bovespaDeFora])).toEqual([[230, null, true], [92, null, true]])
    // nenhum arquivo lançado ainda: só os lotes
    expect(previsaoDoMes(ritmo, lotes, '2026-12-01', { ...bovespa, arquivo: null })!.janelas.map(j => j.receita)).toEqual([230, 92])
    expect(previsaoDoMes({ janelas: [], serie: [] }, lotes, '2026-12-01', bovespa)).toBeNull()
  })
})

describe('previsaoDoMes no BTG, com o mês ainda em prévia', () => {
  // Último dia lançado: sexta 27/11/2026; 30 dias = 29/10 a 27/11 (22 dias úteis), 90 dias = 30/08 a 27/11 (65);
  // dezembro tem 23. Outubro fechado: 210 lotes pagos a R$ 0,25 (R$ 52,50). Novembro em prévia: 440 lotes a R$ 0,05.
  // Lotes previstos: 440 ÷ 22 × 23 = 460 nos 30 dias e 650 ÷ 65 × 23 = 230 nos 90.
  const lotes = [
    lote('2026-10-15', 'WIN', 210, { tarifa: 0.25, tarifa_manual: 0.25 }),
    lote('2026-11-04', 'WIN', 330, { tarifa: 0.05 }), lote('2026-11-25', 'WIN', 110, { tarifa: 0.05 }),
  ]
  const ritmo = ritmoDoCliente(lotes, '2026-11-27', '2026-01-05')
  // o Mês a mês do cliente (nada em setembro) e os meses fechados da corretora
  const mensal = [
    { mes_ref: '2026-09-01', lotes: 0, zerados: 0, receita: 0 },
    { mes_ref: '2026-10-01', lotes: 210, zerados: 0, receita: 52.5 },
    { mes_ref: '2026-11-01', lotes: 440, zerados: 0, receita: 22 },
  ]
  const fechados = ['2026-09-01', '2026-10-01']
  const naMedia = previsaoDoMes(ritmo, lotes, '2026-12-01', null)!

  it('receita prevista = os lotes previstos de cada janela × o R$ por lote do último mês fechado do cliente', () => {
    const p = previsaoDoMes(ritmo, lotes, '2026-12-01', null, { fechados, mensal })!
    expect(p.previa).toEqual({ mes: '2026-11-01', fechado: { mes: '2026-10-01', receita: 52.5, lotes: 210, porLote: 0.25 } })
    expect(p.janelas.map(j => [j.dias, j.lotes, j.receita])).toEqual([[30, 460, 115], [90, 230, 57.5]])
    // os lotes previstos e a média da janela não mudam
    expect(p.janelas.map(j => [j.lotes, j.porDiaUtil, j.receitaLotes])).toEqual(naMedia.janelas.map(j => [j.lotes, j.porDiaUtil, j.receitaLotes]))
    // sem nada dele em outubro, vale setembro: o último mês em que a ficha dele mostra "fechado"
    const comSetembro = [lote('2026-09-15', 'WIN', 210, { tarifa: 0.5, tarifa_manual: 0.5 }), ...lotes.slice(1)]
    const q = previsaoDoMes(ritmoDoCliente(comSetembro, '2026-11-27', '2026-01-05'), comSetembro, '2026-12-01', null, {
      fechados, mensal: [{ mes_ref: '2026-09-01', lotes: 210, zerados: 0, receita: 105 }, { mes_ref: '2026-10-01', lotes: 0, zerados: 0, receita: 0 }, mensal[2]],
    })!
    expect(q.previa?.fechado).toEqual({ mes: '2026-09-01', receita: 105, lotes: 210, porLote: 0.5 })
    expect(q.janelas.map(j => [j.dias, j.lotes, j.receita])).toEqual([[30, 460, 230], [90, 230, 115]])
  })

  it('mês do último dia lançado do cliente já fechado: a conta de sempre, a média de cada janela', () => {
    const p = previsaoDoMes(ritmo, lotes, '2026-12-01', null, { fechados: [...fechados, '2026-11-01'], mensal })!
    expect(p.previa).toBeNull()
    expect(p.janelas).toEqual(naMedia.janelas)
    // parou em outubro (fechado): não há receita prévia nas janelas
    const soOutubro = lotes.slice(0, 1), r = ritmoDoCliente(soOutubro, '2026-11-27', '2026-01-05')
    const q = previsaoDoMes(r, soOutubro, '2026-12-01', null, { fechados, mensal: mensal.slice(0, 2) })!
    expect(q.previa).toBeNull()
    expect(q.janelas).toEqual(previsaoDoMes(r, soOutubro, '2026-12-01', null)!.janelas)
  })

  it('sem mês fechado com lote para usar: fica a média de cada janela, e a prévia vai sem o mês fechado', () => {
    const semFechado = { mes: '2026-11-01', fechado: null }
    // nenhum mês fechado ainda
    const p = previsaoDoMes(ritmo, lotes, '2026-12-01', null, { fechados: [], mensal })!
    expect(p.previa).toEqual(semFechado)
    expect(p.janelas).toEqual(naMedia.janelas)
    // migrou no mês aberto (03/11): nada dele nos meses fechados
    const novo = lotes.slice(1), r = ritmoDoCliente(novo, '2026-11-27', '2026-11-03')
    const q = previsaoDoMes(r, novo, '2026-12-01', null, { fechados, mensal: mensal.slice(2) })!
    expect(q.previa).toEqual(semFechado)
    expect(q.janelas).toEqual(previsaoDoMes(r, novo, '2026-12-01', null)!.janelas)
    // o último mês fechado dele só teve ação: receita sem lote, não há R$ por lote
    const acao = [lote('2026-10-15', 'PET', 100, { acoes: true, tarifa: 9 }), ...novo], ra = ritmoDoCliente(acao, '2026-11-27', '2026-01-05')
    const s = previsaoDoMes(ra, acao, '2026-12-01', null, { fechados, mensal: [{ mes_ref: '2026-10-01', lotes: 0, zerados: 0, receita: 9 }, mensal[2]] })!
    expect(s.previa).toEqual(semFechado)
    expect(s.janelas).toEqual(previsaoDoMes(ra, acao, '2026-12-01', null)!.janelas)
  })

  it('Genial não muda: só o BTG, que fecha o mês na tela, passa o fechamento para a previsão', () => {
    const bovespa: BovespaDaPrevisao = { regra: { pct: 0.5, desde: '2026-11-01' }, negocios: [{ data: '2026-11-05', volume: 20000 }], arquivo: { primeiro: '2026-11-02', ultimo: '2026-11-25' } }
    const genial = fechamentoDaPrevisao('GENIAL', { fechados }, mensal)
    expect(genial).toBeNull()
    expect(previsaoDoMes(ritmo, lotes, '2026-12-01', bovespa, genial)).toEqual(previsaoDoMes(ritmo, lotes, '2026-12-01', bovespa))
    expect(fechamentoDaPrevisao('BTG', { fechados }, mensal)).toEqual({ fechados, mensal })
    // sem a leitura dos fechamentos, a previsão do BTG não aparece (undefined); a da Genial não depende dela
    expect(fechamentoDaPrevisao('BTG', null, mensal)).toBeUndefined()
    expect(fechamentoDaPrevisao('GENIAL', null, mensal)).toBeNull()
  })
})

describe('receitaDoLancamento', () => {
  it('lote = quantidade × tarifa; zeragem = quantidade × R$ da zeragem; ação e posição = a corretagem da linha', () => {
    expect(receitaDoLancamento(lote('2026-11-03', 'WIN', 10))).toBe(2.5)
    expect(receitaDoLancamento(lote('2026-11-03', 'WIN', 3, { zeragem: true }))).toBe(48)
    expect(receitaDoLancamento(lote('2026-11-03', 'PET', 100, { acoes: true, tarifa: 9 }))).toBe(9)
    expect(receitaDoLancamento(lote('2026-11-03', 'WIN', 7, { posicao: true, tarifa: 0 }))).toBe(0)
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

  it('dia com o grupo de corretagem bloqueado (S74) diz o motivo; o que foi pago nele não marca', () => {
    const lotes = [
      lote('2026-12-14', 'WIN', 10, zero), lote('2026-12-15', 'WIN', 10, zero), lote('2026-12-15', 'WDO', 4, { tarifa: 0, tarifa_manual: 0 }),
      lote('2026-12-16', 'WIN', 10, zero), lote('2026-12-17', 'WIN', 10, { tarifa: 0.33, tarifa_manual: 0.33 }),
    ]
    expect([...diasSemCorretagem(lotes, FIXA, [{ desde: '2026-12-14', volta_em: '2026-12-16' }])]).toEqual([['2026-12-14', 'bloqueio'], ['2026-12-15', 'bloqueio'], ['2026-12-16', 'tarifa']])
    expect([...diasSemCorretagem(lotes, FIXA, [{ desde: '2026-12-15', volta_em: null }])]).toEqual([['2026-12-14', 'tarifa'], ['2026-12-15', 'bloqueio'], ['2026-12-16', 'bloqueio']])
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
