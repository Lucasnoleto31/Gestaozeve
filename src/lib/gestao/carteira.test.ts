import { describe, expect, it } from 'vitest'
import {
  arquivosDoDia, brlComSinal, camposDaCarteira, carteiraDaLista, contaSemZeros, fraseDaBase, frasesDoCliente, graficoDaCarteira, posicaoDoCliente, resumoDaBase,
  type DiaCarteira, type LinhaCarteiraCliente, type ValorDoDia,
} from './carteira'

// Dado fictício. Espaço que não quebra (o toLocaleString põe um entre "R$" e o número) vira espaço comum.
const n = (s: string | null) => (s ?? '').replace(/ /g, ' ')
const dia = (data: string, classe: DiaCarteira['classe'], valor: number, p: Partial<DiaCarteira> = {}): DiaCarteira => ({
  data, classe, valor, contas: 10, positivos: 8, valorPositivo: valor, negativos: 0, semCliente: 0, valorSemCliente: 0, ...p,
})

describe('arquivos de um dia', () => {
  it('com a Base, o PL Total fica de fora; dois arquivos do mesmo tipo não se misturam', () => {
    const r = arquivosDoDia([{ nome: 'Base.xlsx', tipo: 'base' }, { nome: 'PL.xlsx', tipo: 'pl' }, { nome: 'D0.xlsx', tipo: 'saldo' }])
    expect(r.usar.map(a => a.nome)).toEqual(['Base.xlsx', 'D0.xlsx'])
    expect(r.ignorados).toEqual([{ nome: 'PL.xlsx', motivo: 'o PL já vem na Base BTG' }])
    expect(arquivosDoDia([{ nome: 'PL.xlsx', tipo: 'pl' }]).usar).toHaveLength(1)
    expect(arquivosDoDia([{ nome: 'a.xlsx', tipo: 'saldo' }, { nome: 'b.xlsx', tipo: 'saldo' }]).erro).toMatch(/um só por dia/)
  })
  it('a conta perde os zeros à esquerda e o que não é dígito', () => {
    expect(contaSemZeros('002757672')).toBe('2757672')
    expect(contaSemZeros('00.275-7')).toBe('2757')
    expect(contaSemZeros('000')).toBe('')
  })
})

describe('a base inteira', () => {
  const dias = [
    dia('2026-11-26', 'saldo', 350000), dia('2026-11-27', 'saldo', 364000, { positivos: 114, negativos: 10, semCliente: 4, valorSemCliente: 4200 }),
    dia('2026-11-20', 'pl', 2400000), dia('2026-11-27', 'pl', 2500000), dia('2026-11-27', 'renda_fixa', 1200000),
    dia('2026-12-01', 'saldo', 999999),
  ]
  it('o último dia de saldo e de PL até a data pedida, com o dia anterior de cada um', () => {
    const r = resumoDaBase(dias, '2026-11-30')
    expect(r.saldo).toMatchObject({ data: '2026-11-27', valor: 364000, anterior: { data: '2026-11-26', valor: 350000 } })
    expect(r.pl).toMatchObject({ data: '2026-11-27', valor: 2500000, anterior: { data: '2026-11-20', valor: 2400000 } })
    // a série junta os dias de saldo e de PL (e não passa da data pedida)
    expect(r.serie).toEqual([
      { data: '2026-11-20', saldo: null, pl: 2400000 }, { data: '2026-11-26', saldo: 350000, pl: null }, { data: '2026-11-27', saldo: 364000, pl: 2500000 },
    ])
    expect(resumoDaBase(dias).saldo?.data).toBe('2026-12-01')
    expect(resumoDaBase([], '2026-11-30')).toEqual({ saldo: null, pl: null, serie: [] })
  })
  it('a frase diz o saldo contra o dia anterior, quem tem saldo, quem está no negativo e o que é de conta sem cliente', () => {
    expect(n(fraseDaBase(resumoDaBase(dias, '2026-11-30')))).toBe(
      'Saldo em conta da base: R$ 364.000 em 27/11, R$ 14.000 a mais que em 26/11 (+4,0%). 114 contas com saldo e 10 no negativo; 4 contas sem cliente no sistema (R$ 4.200). '
      + 'Patrimônio de R$ 2.500.000 na Base de 27/11, R$ 100.000 a mais que na de 20/11.')
    // um dia só: sem comparação; sem posição: sem frase
    expect(n(fraseDaBase(resumoDaBase([dia('2026-11-27', 'saldo', 1000, { positivos: 1 })])))).toBe('Saldo em conta da base: R$ 1.000 em 27/11. 1 conta com saldo.')
    expect(fraseDaBase(resumoDaBase([]))).toBeNull()
    // queda e empate
    expect(n(fraseDaBase(resumoDaBase([dia('2026-11-26', 'saldo', 1000), dia('2026-11-27', 'saldo', 800)])))).toContain('R$ 200 a menos que em 26/11 (−20,0%)')
    expect(n(fraseDaBase(resumoDaBase([dia('2026-11-26', 'saldo', 1000), dia('2026-11-27', 'saldo', 1000)])))).toContain('o mesmo que em 26/11.')
  })
  it('a lista recebe os dias, a frase e o gráfico; sem posição, nada (a visão Carteira não aparece)', () => {
    const c = carteiraDaLista(resumoDaBase(dias, '2026-11-30'))!
    expect([c.saldo, c.saldoAnterior, c.pl]).toEqual(['2026-11-27', '2026-11-26', '2026-11-27'])
    expect(c.grafico?.dados).toEqual([{ label: '20/11', pl: 2400000 }, { label: '26/11', saldo: 350000 }, { label: '27/11', saldo: 364000, pl: 2500000 }])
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
    expect(p.pl?.classes.map(c => [c.classe, c.valor])).toEqual([['renda_fixa', 6000], ['renda_variavel', 2000], ['conta_corrente', 1500], ['outros', 500]])
    expect(p.pl?.classes.reduce((s, c) => s + (c.pct ?? 0), 0)).toBeCloseTo(100, 9)
    expect(p.saldo).toEqual({ data: '2026-11-27', valor: 1500, anterior: { data: '2026-11-26', valor: 1000 } })
    expect(p.pl?.anterior).toEqual({ data: '2026-11-20', valor: 9000 })
  })
  it('PL zero ou negativo: sem percentual; nada importado: null', () => {
    const p = posicaoDoCliente([v('2026-11-27', 'pl', -50), v('2026-11-27', 'conta_corrente', -50)])!
    expect(p.pl?.classes).toEqual([{ classe: 'conta_corrente', valor: -50, pct: null }])
    expect(posicaoDoCliente([])).toBeNull()
  })
  it('as frases do saldo e do patrimônio, contra o dia anterior', () => {
    expect(frasesDoCliente(posicaoDoCliente(valores)!).map(n)).toEqual([
      'Saldo em conta de R$ 1.500,00 em 27/11, R$ 500,00 a mais que em 26/11.',
      'Patrimônio de R$ 10.000,00 na Base de 27/11, R$ 1.000,00 a mais que na de 20/11.',
    ])
    expect(frasesDoCliente(posicaoDoCliente([v('2026-11-26', 'saldo', 300), v('2026-11-27', 'saldo', 0)])!).map(n)).toEqual(['Sem saldo em conta em 27/11 (tinha R$ 300,00 em 26/11).'])
  })
  it('o gráfico só com dois dias ou mais, e sem chave onde falta o dado', () => {
    expect(graficoDaCarteira([{ data: '2026-11-27', saldo: 1, pl: null }])).toBeNull()
    const g = graficoDaCarteira(posicaoDoCliente(valores)!.serie)!
    expect(g.dados[0]).toEqual({ label: '20/11', pl: 9000 })
    expect([g.saldo, g.pl]).toEqual([true, true])
  })
  it('a variação com sinal, sem centavos', () => {
    expect(n(brlComSinal(1234.4))).toBe('+R$ 1.234')
    expect(n(brlComSinal(-500))).toBe('−R$ 500')
    expect(brlComSinal(0.3)).toBe('R$ 0')
  })
})
