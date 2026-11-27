import { describe, expect, it } from 'vitest'
import {
  arquivosDoDia, brlComSinal, camposDaCarteira, carteiraDaLista, contaSemZeros, fraseDaBase, frasesDoCliente, graficoDaCarteira, posicaoDoCliente, resumoDaBase,
  ultimoDiaDeBase, type DiaCarteira, type LinhaCarteiraCliente, type ValorDoDia,
} from './carteira'

// Só dado inventado (contas, valores e contagens não vêm das planilhas). Espaço que não quebra (o toLocaleString
// põe um entre "R$" e o número) vira espaço comum.
const n = (s: string | null) => (s ?? '').replace(/ /g, ' ')
const dia = (data: string, classe: DiaCarteira['classe'], valor: number, p: Partial<DiaCarteira> = {}): DiaCarteira => ({
  data, classe, valor, contas: 10, positivos: 8, valorPositivo: valor, negativos: 0, semCliente: 0, valorSemCliente: 0, ...p,
})

describe('arquivos de um dia', () => {
  it('com a Base, o PL Total fica de fora; duas planilhas do mesmo tipo não se misturam', () => {
    const r = arquivosDoDia([{ nome: 'Base.xlsx', tipo: 'base' }, { nome: 'PL.xlsx', tipo: 'pl' }, { nome: 'D0.xlsx', tipo: 'saldo' }])
    expect(r.usar.map(a => a.nome)).toEqual(['Base.xlsx', 'D0.xlsx'])
    expect(r.ignorados).toEqual([{ nome: 'PL.xlsx', motivo: 'o PL já vem na Base BTG' }])
    expect(arquivosDoDia([{ nome: 'PL.xlsx', tipo: 'pl' }]).usar).toHaveLength(1)
    expect(arquivosDoDia([{ nome: 'a.xlsx', tipo: 'saldo' }, { nome: 'b.xlsx', tipo: 'saldo' }]).erro).toBe('Duas planilhas do tipo Saldo em CC (D0): a.xlsx e b.xlsx. Escolha uma só por dia.')
  })
  it('a conta perde os zeros à esquerda e o que não é dígito', () => {
    expect(contaSemZeros('000123456')).toBe('123456')
    expect(contaSemZeros('00.123-4')).toBe('1234')
    expect(contaSemZeros('000')).toBe('')
  })
})

describe('a base inteira', () => {
  const dias = [
    dia('2026-11-26', 'saldo', 240000), dia('2026-11-27', 'saldo', 252000, { positivos: 80, negativos: 3, semCliente: 2, valorSemCliente: 1500 }),
    dia('2026-11-20', 'pl', 1750000), dia('2026-11-27', 'pl', 1800000), dia('2026-11-27', 'renda_fixa', 900000),
    dia('2026-12-01', 'saldo', 999999),
  ]
  it('o último dia de saldo e de PL até a data pedida, com o dia anterior de cada um', () => {
    const r = resumoDaBase(dias, '2026-11-30')
    expect(r.saldo).toMatchObject({ data: '2026-11-27', valor: 252000, anterior: { data: '2026-11-26', valor: 240000 } })
    expect(r.pl).toMatchObject({ data: '2026-11-27', valor: 1800000, anterior: { data: '2026-11-20', valor: 1750000 } })
    // a série junta os dias de saldo e de PL (e não passa da data pedida)
    expect(r.serie).toEqual([
      { data: '2026-11-20', saldo: null, pl: 1750000 }, { data: '2026-11-26', saldo: 240000, pl: null }, { data: '2026-11-27', saldo: 252000, pl: 1800000 },
    ])
    expect(resumoDaBase(dias).saldo?.data).toBe('2026-12-01')
    expect(resumoDaBase([], '2026-11-30')).toEqual({ saldo: null, pl: null, serie: [] })
  })
  it('o último dia de Base é o último com alguma classe (o PL Total sozinho não conta)', () => {
    expect(ultimoDiaDeBase(dias)).toBe('2026-11-27')
    expect(ultimoDiaDeBase([...dias, dia('2026-11-28', 'pl', 1)])).toBe('2026-11-27')
    expect(ultimoDiaDeBase(dias, '2026-11-26')).toBeNull()
  })
  it('a frase diz o saldo contra o dia anterior, quem tem saldo, quem está no negativo e o que é de conta sem cliente', () => {
    expect(n(fraseDaBase(resumoDaBase(dias, '2026-11-30')))).toBe(
      'Saldo em conta da base: R$ 252.000 em 27/11, R$ 12.000 a mais que em 26/11 (+5,0%). 80 contas com saldo e 3 no negativo; 2 contas sem cliente no sistema (R$ 1.500). '
      + 'Patrimônio de R$ 1.800.000 em 27/11, R$ 50.000 a mais que em 20/11.')
    // um dia só: sem comparação; sem posição: sem frase
    expect(n(fraseDaBase(resumoDaBase([dia('2026-11-27', 'saldo', 1000, { positivos: 1 })])))).toBe('Saldo em conta da base: R$ 1.000 em 27/11. 1 conta com saldo.')
    expect(fraseDaBase(resumoDaBase([]))).toBeNull()
    // queda, empate e diferença que some sem os centavos
    expect(n(fraseDaBase(resumoDaBase([dia('2026-11-26', 'saldo', 1000), dia('2026-11-27', 'saldo', 800)])))).toContain('R$ 200 a menos que em 26/11 (−20,0%)')
    expect(n(fraseDaBase(resumoDaBase([dia('2026-11-26', 'saldo', 1000), dia('2026-11-27', 'saldo', 1000)])))).toContain('o mesmo que em 26/11.')
    expect(n(fraseDaBase(resumoDaBase([dia('2026-11-26', 'saldo', 5000.6), dia('2026-11-27', 'saldo', 5000.9)])))).toContain('o mesmo que em 26/11.')
  })
  it('a lista recebe os dias, a frase e o gráfico; sem posição, nada (a visão Carteira não aparece)', () => {
    const c = carteiraDaLista(resumoDaBase(dias, '2026-11-30'))!
    expect([c.saldo, c.saldoAnterior, c.pl]).toEqual(['2026-11-27', '2026-11-26', '2026-11-27'])
    expect(c.grafico?.dados).toEqual([{ label: '20/11', pl: 1750000 }, { label: '26/11', saldo: 240000 }, { label: '27/11', saldo: 252000, pl: 1800000 }])
    expect(carteiraDaLista(resumoDaBase([]))).toBeNull()
  })
})

describe('cada cliente na lista', () => {
  const r = resumoDaBase([dia('2026-11-26', 'saldo', 10), dia('2026-11-27', 'saldo', 20), dia('2026-11-27', 'pl', 100)])
  const linhas: LinhaCarteiraCliente[] = [
    { cliente_id: 'a', classe: 'saldo', data: '2026-11-27', valor: 1500, data_anterior: '2026-11-26', valor_anterior: 1000 },
    { cliente_id: 'a', classe: 'pl', data: '2026-11-27', valor: 50000, data_anterior: null, valor_anterior: null },
    { cliente_id: 'b', classe: 'saldo', data: '2026-11-27', valor: 0, data_anterior: '2026-11-26', valor_anterior: 300 },
  ]
  it('o saldo, a variação e o patrimônio; quem não está no arquivo do dia tem saldo zero e patrimônio vazio', () => {
    const de = camposDaCarteira(linhas, r)
    expect(de('a')).toEqual({ saldo_conta: 1500, saldo_variacao: 500, patrimonio: 50000 })
    expect(de('b')).toEqual({ saldo_conta: 0, saldo_variacao: -300, patrimonio: null })
    expect(de('c')).toEqual({ saldo_conta: 0, saldo_variacao: 0, patrimonio: null })
  })
  it('sem dia anterior não há variação; sem saldo ou sem Base na corretora, o campo fica vazio', () => {
    expect(camposDaCarteira(linhas, resumoDaBase([dia('2026-11-27', 'saldo', 20)]))('a')).toEqual({ saldo_conta: 1500, saldo_variacao: null, patrimonio: null })
    expect(camposDaCarteira(linhas, resumoDaBase([dia('2026-11-27', 'pl', 100)]))('a')).toEqual({ saldo_conta: null, saldo_variacao: null, patrimonio: 50000 })
  })
})

describe('um cliente (ficha)', () => {
  const v = (data: string, classe: ValorDoDia['classe'], valor: number): ValorDoDia => ({ data, classe, valor })
  const valores = [
    v('2026-11-26', 'saldo', 1000), v('2026-11-27', 'saldo', 1500),
    v('2026-11-20', 'pl', 9000), v('2026-11-27', 'pl', 10000),
    v('2026-11-27', 'conta_corrente', 1500), v('2026-11-27', 'renda_fixa', 6000), v('2026-11-27', 'renda_variavel', 2000),
    v('2026-11-20', 'renda_fixa', 9000),
  ]
  it('as classes da última Base, da maior para a menor, com "Outros" fechando o PL e o percentual somando 100', () => {
    const p = posicaoDoCliente(valores)!
    expect(p.composicao?.data).toBe('2026-11-27')
    expect(p.composicao?.classes.map(c => [c.classe, c.valor])).toEqual([['renda_fixa', 6000], ['renda_variavel', 2000], ['conta_corrente', 1500], ['outros', 500]])
    expect(p.composicao?.classes.reduce((s, c) => s + (c.pct ?? 0), 0)).toBeCloseTo(100, 9)
    expect(p.saldo).toEqual({ data: '2026-11-27', valor: 1500, anterior: { data: '2026-11-26', valor: 1000 } })
    expect(p.pl?.anterior).toEqual({ data: '2026-11-20', valor: 9000 })
  })
  it('um dia só com o PL Total depois da Base: o patrimônio é o do PL Total, e as classes continuam as da Base', () => {
    const comPlTotal = [...valores, v('2026-11-28', 'pl', 10100)]
    for (const p of [posicaoDoCliente(comPlTotal, '2026-11-27')!, posicaoDoCliente(comPlTotal)!]) {
      expect(p.pl).toMatchObject({ data: '2026-11-28', valor: 10100 })
      expect(p.composicao).toMatchObject({ data: '2026-11-27', pl: 10000 })
      expect(p.composicao?.classes.map(c => c.classe)).toEqual(['renda_fixa', 'renda_variavel', 'conta_corrente', 'outros'])
    }
  })
  it('PL zero ou negativo: sem percentual; fora da última Base: composição vazia; nada importado: null', () => {
    const p = posicaoDoCliente([v('2026-11-27', 'pl', -50), v('2026-11-27', 'conta_corrente', -50)])!
    expect(p.composicao?.classes).toEqual([{ classe: 'conta_corrente', valor: -50, pct: null }])
    expect(posicaoDoCliente([v('2026-11-27', 'saldo', 300), v('2026-11-27', 'pl', 0)], '2026-11-27')?.composicao).toEqual({ data: '2026-11-27', pl: 0, classes: [] })
    expect(posicaoDoCliente([])).toBeNull()
  })
  it('as frases do saldo e do patrimônio, contra o dia anterior', () => {
    expect(frasesDoCliente(posicaoDoCliente(valores)!).map(n)).toEqual([
      'Saldo em conta de R$ 1.500,00 em 27/11, R$ 500,00 a mais que em 26/11.',
      'Patrimônio de R$ 10.000,00 em 27/11, R$ 1.000,00 a mais que em 20/11.',
    ])
    expect(frasesDoCliente(posicaoDoCliente([v('2026-11-26', 'saldo', 300), v('2026-11-27', 'saldo', 0)])!).map(n)).toEqual(['Sem saldo em conta em 27/11 (tinha R$ 300,00 em 26/11).'])
  })
  it('o gráfico só com uma linha de dois dias ou mais, e sem chave onde falta o dado', () => {
    expect(graficoDaCarteira([{ data: '2026-11-27', saldo: 1, pl: null }])).toBeNull()
    const g = graficoDaCarteira(posicaoDoCliente(valores)!.serie)!
    expect(g.dados[0]).toEqual({ label: '20/11', pl: 9000 })
    expect([g.saldo, g.pl]).toEqual([true, true])
    // a Base uma vez só e o saldo todo dia: o patrimônio (um ponto) fica fora do gráfico
    const umaBase = graficoDaCarteira([{ data: '2026-11-26', saldo: 10, pl: 100 }, { data: '2026-11-27', saldo: 12, pl: null }])!
    expect([umaBase.saldo, umaBase.pl]).toEqual([true, false])
    expect(umaBase.dados).toEqual([{ label: '26/11', saldo: 10 }, { label: '27/11', saldo: 12 }])
    // primeira Base e primeiro saldo em dias diferentes: um ponto em cada linha, sem gráfico
    expect(graficoDaCarteira([{ data: '2026-11-26', saldo: null, pl: 100 }, { data: '2026-11-27', saldo: 12, pl: null }])).toBeNull()
  })
  it('a variação com sinal, sem centavos', () => {
    expect(n(brlComSinal(1234.4))).toBe('+R$ 1.234')
    expect(n(brlComSinal(-500))).toBe('−R$ 500')
    expect(brlComSinal(0.3)).toBe('R$ 0')
  })
})
