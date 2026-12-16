import { describe, expect, it } from 'vitest'
import { curvasMensais, explicaComparacao, faixaDe, fracaoEm, mediana, mesmoPontoDoAnterior, noMesmoPonto, projetarIncentivo, projetarMes, quantil, variacaoDe, variacaoMensal } from './projecao'
import { pregoesAte, pregoesDoMes } from './pregoes'
import type { GiroDiaRow, IncentivoRow } from './tipos'

// Mês inteiro com `lotes` por pregão (ou uma função do índice do dia)
const mesUniforme = (mes: string, lotes: number | ((i: number, n: number) => number), tarifa = 2): GiroDiaRow[] => {
  const dias = pregoesDoMes(mes)
  return dias.map((dia, i) => { const l = typeof lotes === 'number' ? lotes : lotes(i, dias.length); return { dia, lotes: l, receita: l * tarifa } })
}
// Primeiros `k` pregões do mês
const parcial = (mes: string, k: number, lotes: number, tarifa = 2): GiroDiaRow[] => mesUniforme(mes, lotes, tarifa).slice(0, k)

// em 2026: julho tem 23 pregões; agosto, setembro e outubro, 21 (07/09 e 12/10 são feriado); novembro, 19 (02 e 20/11)
const HIST = [...mesUniforme('2026-07-01', 10), ...mesUniforme('2026-08-01', 10), ...mesUniforme('2026-09-01', 10)]

describe('utilitários', () => {
  it('quantis', () => {
    expect(mediana([3, 1, 2])).toBe(2)
    expect(mediana([4, 1, 2, 3])).toBe(2.5)
    expect(quantil([1, 2, 3, 4, 5], 0.25)).toBe(2)
    expect(quantil([], 0.5)).toBe(0)
  })
  it('interpola a fração da curva', () => {
    const curva = [0, 0.25, 0.5, 0.75, 1]
    expect(fracaoEm(curva, 0)).toBe(0)
    expect(fracaoEm(curva, 0.5)).toBe(0.5)
    expect(fracaoEm(curva, 0.375)).toBeCloseTo(0.375, 6)
    expect(fracaoEm(curva, 1)).toBe(1)
    expect(fracaoEm([0], 0.5)).toBe(1)
  })
})

describe('curvas mensais', () => {
  it('monta uma curva por mês completo, normalizada', () => {
    const curvas = curvasMensais(HIST, '2026-10-01')
    expect(curvas.map(c => c.mes)).toEqual(['2026-07-01', '2026-08-01', '2026-09-01'])
    const set = curvas[2]
    expect(set.n).toBe(21)
    expect(set.lotes[0]).toBe(0)
    expect(set.lotes[21]).toBeCloseTo(1, 9)
    expect(set.lotes[7]).toBeCloseTo(1 / 3, 9)
    expect(set.receita[7]).toBeCloseTo(1 / 3, 9)
  })
  it('ignora o mês de referência, os posteriores e meses sem lotes; respeita o máximo', () => {
    const dias = [...HIST, ...parcial('2026-10-01', 5, 10), ...mesUniforme('2026-06-01', 0)]
    expect(curvasMensais(dias, '2026-10-01').map(c => c.mes)).toEqual(['2026-07-01', '2026-08-01', '2026-09-01'])
    expect(curvasMensais(dias, '2026-10-01', 2).map(c => c.mes)).toEqual(['2026-08-01', '2026-09-01'])
    expect(curvasMensais(dias, '2026-09-01').map(c => c.mes)).toEqual(['2026-07-01', '2026-08-01'])
  })
  it('descarta o mês mais antigo quando começa pela metade (importação iniciada no meio do mês)', () => {
    const meio = mesUniforme('2026-06-01', 10).slice(8) // junho só a partir do 9º pregão
    expect(curvasMensais([...meio, ...HIST], '2026-10-01').map(c => c.mes)).toEqual(['2026-07-01', '2026-08-01', '2026-09-01'])
    // um mês do meio do histórico com começo vazio (feriado, falha) continua valendo
    const julTarde = [...mesUniforme('2026-07-01', 10).slice(4), ...mesUniforme('2026-08-01', 10), ...mesUniforme('2026-09-01', 10)]
    expect(curvasMensais([...mesUniforme('2026-06-01', 10), ...julTarde], '2026-10-01')).toHaveLength(4)
  })
  it('lote no fim de semana ou no feriado conta no pregão anterior', () => {
    const dias: GiroDiaRow[] = ['2026-09-01', '2026-09-04', '2026-09-05', '2026-09-07'].map(dia => ({ dia, lotes: 10, receita: 20 })) // ter, sex, sáb e a segunda do feriado
    const [c] = curvasMensais(dias, '2026-10-01')
    expect(c.lotes[pregoesAte('2026-09-03')]).toBeCloseTo(1 / 4, 9)
    expect(c.lotes[pregoesAte('2026-09-04')]).toBeCloseTo(1, 9)
  })
})

describe('projeção do mês', () => {
  it('projeta pelo histórico quando o mês corrente está parcial', () => {
    // outubro/26: 21 pregões; 10 lançados a 10 lotes/dia; histórico uniforme → projeção = 210
    const dias = [...HIST, ...parcial('2026-10-01', 10, 10)]
    const ultima = pregoesDoMes('2026-10-01')[9]
    const p = projetarMes(dias, '2026-10-01', ultima, '2026-10-15')
    expect(p).toMatchObject({ parcial: true, metodo: 'historico', diasDecorridos: 10, diasTotal: 21, mesesHistorico: 3 })
    expect(p.fracao).toBeCloseTo(10 / 21, 9)
    expect(p.fracaoEsperada).toBeCloseTo(10 / 21, 9)
    expect(p.lotes.realizado).toBe(100)
    expect(p.lotes.projetado).toBeCloseTo(210, 6)
    expect(p.lotes.linear).toBeCloseTo(210, 6)
    expect(p.lotes.baixo).toBeCloseTo(210, 6)
    expect(p.lotes.alto).toBeCloseTo(210, 6)
    expect(p.receita.projetado).toBeCloseTo(420, 6)
    expect(p.fator.lotes).toBeCloseTo(2.1, 6)
    // mês anterior (set/26) no mesmo ponto: os 10 primeiros dias com giro × 10 lotes
    expect(p).toMatchObject({ diasComGiro: 10, diasComGiroAnterior: 21 })
    expect(p.lotes.anteriorMesmoPonto).toBe(100)
    expect(p.lotes.anteriorTotal).toBe(210)
  })
  it('histórico concentrado no começo do mês projeta abaixo do ritmo linear', () => {
    // três vezes mais lotes por dia na primeira metade de cada mês
    const frente = (i: number, n: number) => (i < n / 2 ? 30 : 10)
    const hist = [...mesUniforme('2026-07-01', frente), ...mesUniforme('2026-08-01', frente), ...mesUniforme('2026-09-01', frente)]
    const dias = [...hist, ...parcial('2026-10-01', 11, 30)]
    const p = projetarMes(dias, '2026-10-01', pregoesDoMes('2026-10-01')[10], '2026-10-16')
    expect(p.metodo).toBe('historico')
    expect(p.lotes.linear).toBeCloseTo(630, 6)
    // ago e set têm 21 pregões, como outubro: no 11º já fizeram 330 dos 430 lotes do mês, e julho quase o mesmo
    expect(p.lotes.projetado).toBeCloseTo(430, 6)
    expect(p.lotes.baixo).toBeLessThanOrEqual(p.lotes.projetado)
    expect(p.lotes.alto).toBeGreaterThanOrEqual(p.lotes.projetado)
  })
  it('cai no ritmo linear com menos de 3 meses de histórico', () => {
    const dias = [...mesUniforme('2026-09-01', 10), ...parcial('2026-10-01', 11, 10)]
    const p = projetarMes(dias, '2026-10-01', pregoesDoMes('2026-10-01')[10], '2026-10-16')
    expect(p).toMatchObject({ parcial: true, metodo: 'linear', mesesHistorico: 1 })
    expect(p.lotes.projetado).toBeCloseTo(210, 6)
    expect(p.lotes.baixo).toBe(p.lotes.projetado)
  })
  it('não projeta mês fechado, mês passado nem mês sem lotes', () => {
    const fechado = projetarMes(HIST, '2026-08-01', '2026-08-31', '2026-10-15')
    expect(fechado).toMatchObject({ parcial: false, metodo: 'fechado', fracao: 1 })
    expect(fechado.lotes.projetado).toBe(210)
    expect(fechado.lotes.anteriorTotal).toBe(230) // jul/26: 23 pregões
    expect(fechado.lotes.anteriorMesmoPonto).toBe(230)
    expect(fechado.fator.lotes).toBe(1)
    // mês corrente com todos os pregões lançados também está fechado
    const cheio = projetarMes([...HIST, ...mesUniforme('2026-10-01', 10)], '2026-10-01', '2026-10-30', '2026-10-30')
    expect(cheio.metodo).toBe('fechado')
    // sem lotes no mês
    const vazio = projetarMes(HIST, '2026-10-01', '2026-09-30', '2026-10-15')
    expect(vazio).toMatchObject({ parcial: false, metodo: 'sem-lotes', diasDecorridos: 0 })
    expect(vazio.lotes.realizado).toBe(0)
    expect(variacaoDe(vazio, vazio.lotes).anterior).toBeNull() // sem "−100 %" em vermelho
  })
  it('mesmo ponto do mês anterior: o mesmo número de dias com giro, com meses de tamanhos diferentes', () => {
    // nov/26 tem 19 pregões e out/26 tem 21: 7 dias com giro contra os 7 primeiros
    const dias = [...HIST, ...mesUniforme('2026-10-01', 10), ...parcial('2026-11-01', 7, 10)]
    const p = projetarMes(dias, '2026-11-01', pregoesDoMes('2026-11-01')[6], '2026-11-12')
    expect(p).toMatchObject({ diasDecorridos: 7, diasTotal: 19, parcial: true })
    expect(p.lotes.anteriorMesmoPonto).toBe(70)
    expect(p.lotes.anteriorTotal).toBe(210)
    expect(p.lotes.projetado).toBeCloseTo(190, 6)
  })
  it('última data em fim de semana conta até a sexta', () => {
    const dias = [...HIST, ...parcial('2026-10-01', 7, 10)] // até sex 09/10
    const p = projetarMes(dias, '2026-10-01', '2026-10-10', '2026-10-11') // sáb 10/10
    expect(p).toMatchObject({ diasDecorridos: 7, parcial: true, metodo: 'historico' })
    expect(p.lotes.projetado).toBeCloseTo(210, 6)
  })
  it('muito cedo no mês fica no linear', () => {
    // histórico sem nada nos 5 primeiros pregões; 1 dia lançado em outubro
    const tarde = (i: number) => (i < 5 ? 0 : 10)
    const hist = [...mesUniforme('2026-07-01', tarde), ...mesUniforme('2026-08-01', tarde), ...mesUniforme('2026-09-01', tarde)].filter(d => d.lotes > 0)
    const p = projetarMes([...hist, ...parcial('2026-10-01', 1, 10)], '2026-10-01', '2026-10-01', '2026-10-02')
    expect(p.metodo).toBe('linear')
    expect(p.lotes.projetado).toBeCloseTo(210, 6)
  })
  it('monta as variações', () => {
    const dias = [...HIST, ...parcial('2026-10-01', 10, 10)]
    const p = projetarMes(dias, '2026-10-01', pregoesDoMes('2026-10-01')[9], '2026-10-15')
    expect(variacaoDe(p, p.lotes)).toMatchObject({ atual: 100, anterior: 100, rotulo: 'vs mesmo ponto de set/26' })
    const f = projetarMes(HIST, '2026-08-01', '2026-08-31', '2026-10-15')
    expect(variacaoDe(f, f.lotes)).toMatchObject({ atual: 210, anterior: 230, rotulo: 'vs jul/26' })
    expect(variacaoMensal(50, 80, '2026-09-01', true)).toMatchObject({ atual: 50, anterior: 80, rotulo: 'vs set/26 (mês parcial)', neutro: true })
    expect(variacaoMensal(50, undefined, '2026-09-01', false)).toMatchObject({ anterior: null, neutro: false })
  })
})

// O caso que o Lucas pegou em 16/12/2026: dezembro até 15/12 tem 11 dias com giro. Novembro teve 19 (02/11 e 20/11
// são feriado): no mesmo ponto são os 11 primeiros, até 17/11. A fração dos dias úteis parava em 13/11, com 9 dias.
describe('mesmo ponto do mês anterior', () => {
  const novembro = mesUniforme('2026-11-01', 100)
  const ate = (dia: string) => mesUniforme('2026-12-01', 95).filter(d => d.dia <= dia)

  it('11 dias com giro contra os 11 primeiros do mês anterior, e o feriado não tira dias da conta', () => {
    const p = projetarMes([...novembro, ...ate('2026-12-15')], '2026-12-01', '2026-12-15', '2026-12-16')
    expect(p).toMatchObject({ parcial: true, diasDecorridos: 11, diasTotal: 20, diasComGiro: 11, diasComGiroAnterior: 19 })
    expect(mesmoPontoDoAnterior(ate('2026-12-15'), novembro).at(-1)?.dia).toBe('2026-11-17')
    expect(p.lotes.anteriorMesmoPonto).toBe(1100)     // com a conta antiga, 900: daria +16 % num mês que gira 5 % menos por dia
    expect(p.receita.anteriorMesmoPonto).toBe(2200)
    expect(p.lotes.anteriorTotal).toBe(1900)
    expect(variacaoDe(p, p.lotes)).toMatchObject({ atual: 1045, anterior: 1100, rotulo: 'vs mesmo ponto de nov/26' })
    expect(noMesmoPonto(p)).toBe(true)
    expect(explicaComparacao(p)).toBe('A comparação é com os 11 primeiros dias com giro de nov/26, o mesmo número deste mês.')
  })
  // Lucas, 16/12/2026: "Pode acertar isso". Com 23 dias a previsão ia a 2.185 lotes, 15 % acima de novembro, num mês
  // que gira 5 % menos por dia
  it('a previsão conta os pregões que faltam: sem 24, 25 e 31/12, dezembro vai a 20 dias, e não a 23', () => {
    const p = projetarMes([...novembro, ...ate('2026-12-15')], '2026-12-01', '2026-12-15', '2026-12-16')
    expect(p.metodo).toBe('linear')
    expect(p.lotes.projetado).toBeCloseTo(95 * 20, 6)
    // com histórico, o mesmo: meses uniformes levam ao número de pregões do mês
    const h = projetarMes([...HIST, ...mesUniforme('2026-10-01', 10), ...mesUniforme('2026-11-01', 10), ...parcial('2026-12-01', 11, 10)], '2026-12-01', '2026-12-15', '2026-12-16')
    expect(h.metodo).toBe('historico')
    expect(h.lotes.projetado).toBeCloseTo(200, 6)
  })
  it('depois do último pregão o mês está fechado, mesmo com dia útil pela frente', () => {
    const p = projetarMes([...novembro, ...ate('2026-12-30')], '2026-12-01', '2026-12-30', '2026-12-30')
    expect(p).toMatchObject({ parcial: false, metodo: 'fechado', diasDecorridos: 20, diasTotal: 20 })
    expect(p.lotes.projetado).toBe(1900)
    expect(variacaoDe(p, p.lotes)).toMatchObject({ atual: 1900, anterior: 1900, rotulo: 'vs nov/26' })
    // na véspera ainda falta um
    expect(projetarMes([...novembro, ...ate('2026-12-29')], '2026-12-01', '2026-12-29', '2026-12-29')).toMatchObject({ parcial: true, diasDecorridos: 19 })
  })
  it('no 1º dia com giro, compara com o 1º do mês anterior', () => {
    const p = projetarMes([...novembro, ...ate('2026-12-01')], '2026-12-01', '2026-12-01', '2026-12-01')
    expect(p.lotes.anteriorMesmoPonto).toBe(100)
    expect(explicaComparacao(p)).toBe('A comparação é com o primeiro dia com giro de nov/26, o mesmo número deste mês.')
  })
  it('com o mesmo total de dias com giro ainda é o mesmo ponto; com mais, é o mês anterior inteiro e o texto diz isso', () => {
    // fevereiro/26 teve 18 pregões (Carnaval) e março, 22: em 25/03 são 18 dias com giro e em 26/03, 19
    const fevereiro = mesUniforme('2026-02-01', 100)
    const igual = projetarMes([...fevereiro, ...parcial('2026-03-01', 18, 95)], '2026-03-01', '2026-03-25', '2026-03-25')
    expect(igual).toMatchObject({ parcial: true, diasComGiro: 18 })
    expect(variacaoDe(igual, igual.lotes)).toMatchObject({ anterior: 1800, rotulo: 'vs mesmo ponto de fev/26' })
    const mais = projetarMes([...fevereiro, ...parcial('2026-03-01', 19, 95)], '2026-03-01', '2026-03-26', '2026-03-26')
    expect(mais).toMatchObject({ parcial: true, diasComGiro: 19 })
    expect(noMesmoPonto(mais)).toBe(false)
    expect(variacaoDe(mais, mais.lotes)).toMatchObject({ atual: 1805, anterior: 1800, rotulo: 'vs fev/26 inteiro' })
    expect(explicaComparacao(mais)).toBe('Este mês já tem mais dias com giro (19) do que fev/26 teve (18): a comparação é com fev/26 inteiro.')
  })
  it('dia sem lotes não conta como dia com giro, e a receita dele dentro do período entra', () => {
    const dia = (d: string, lotes: number, receita = lotes * 2) => ({ dia: d, lotes, receita })
    const ant = [dia('2026-11-03', 10), dia('2026-11-04', 0, 7), dia('2026-11-05', 30), dia('2026-11-06', 40)]
    const doMes = [dia('2026-12-01', 5), dia('2026-12-02', 0), dia('2026-12-03', 5)]
    expect(mesmoPontoDoAnterior(doMes, ant).map(d => d.dia)).toEqual(['2026-11-03', '2026-11-04', '2026-11-05'])
    // a ordem em que os dias chegam não muda o resultado
    expect(mesmoPontoDoAnterior(doMes, [...ant].reverse()).map(d => d.dia).sort()).toEqual(['2026-11-03', '2026-11-04', '2026-11-05'])
    expect(mesmoPontoDoAnterior([], ant)).toEqual([])
    expect(mesmoPontoDoAnterior(doMes, [])).toEqual([])
  })
  it('mês fechado, sem lotes ou sem mês anterior: não há o que explicar', () => {
    expect(explicaComparacao(projetarMes(HIST, '2026-09-01', '2026-09-30', '2026-10-15'))).toBe('')
    expect(explicaComparacao(projetarMes(HIST, '2026-10-01', '2026-09-30', '2026-10-15'))).toBe('')
    const sozinho = projetarMes(ate('2026-12-15'), '2026-12-01', '2026-12-15', '2026-12-16')
    expect(sozinho.lotes.anteriorMesmoPonto).toBeNull()
    expect(explicaComparacao(sozinho)).toBe('')
  })
})

describe('projeção do incentivo', () => {
  const FAIXAS = [{ pontos_min: 1000, valor: 500 }, { pontos_min: 3000, valor: 1500 }]
  const linha = (nome: string, pontos: number): IncentivoRow => ({
    chave: nome, nome, cliente_id: null, contas: 1, lotes: pontos, pontos, pontos_win: pontos, pontos_wdo: 0, pontos_dol: 0, pontos_outros: 0,
    faixa_min: faixaDe(pontos, FAIXAS)?.pontos_min ?? 0, valor_incentivo: faixaDe(pontos, FAIXAS)?.valor ?? 0, proxima_faixa: null, pontos_faltantes: null,
  })
  it('faixa é o maior mínimo ultrapassado', () => {
    expect(faixaDe(1000, FAIXAS)).toBeNull()
    expect(faixaDe(1001, FAIXAS)?.valor).toBe(500)
    expect(faixaDe(5000, FAIXAS)?.valor).toBe(1500)
    expect(faixaDe(10, [])).toBeNull()
  })
  it('reenquadra cada cliente nos pontos projetados', () => {
    const r = projetarIncentivo([linha('A', 600), linha('B', 1200), linha('C', 2000)], 2, FAIXAS)
    expect(r.pontos).toBe(7600)
    expect(r.total).toBe(500 + 500 + 1500)
    expect(r.comFaixa).toBe(3)
    expect(r.sobem).toBe(2) // A ganha faixa, C sobe
    expect(r.itens[0]).toMatchObject({ nome: 'C', faixaAtual: 1000, faixaProjetada: 3000, valorProjetado: 1500 })
    // fator 1 (mês fechado) não muda nada
    const igual = projetarIncentivo([linha('A', 600), linha('B', 1200)], 1, FAIXAS)
    expect(igual.total).toBe(500)
    expect(igual.sobem).toBe(0)
  })
})
