import { describe, expect, it } from 'vitest'
import { contarPorParceiro, ehDoParceiro, parceiroEscolhido, parceirosDe, parceirosPorCliente, type ClienteComParceiro, type FontesDeParceiro } from './parceiroDoCliente'
import type { ParceiroDoCliente } from './parceirosCliente'

const NOV = '2026-11-01'
const cli = (cliente_id: string, parceiro: string | null = null, assessor_nome: string | null = null): ClienteComParceiro => ({ cliente_id, parceiro, assessor_nome })
const linha = (cliente_id: string, parceiro: string, desde = NOV, ate: string | null = null): ParceiroDoCliente => ({ id: `${cliente_id}-${parceiro}`, cliente_id, corretora: 'GENIAL', parceiro, pct: 50, desde, ate })
const fontes = (p: Partial<FontesDeParceiro> = {}): FontesDeParceiro => ({
  doCodigo: new Map([['ZEVE INVESTIMENTOS 5', 'Fabio Ferron'], ['ZEVE INVESTIMENTOS 23', 'Yallon']]), listas: [], mes: NOV, ...p,
})

describe('parceirosDe', () => {
  it('o parceiro da ficha e o do código do assessor; sem nenhum, lista vazia', () => {
    const de = parceirosDe(fontes())
    expect(de(cli('a', 'Atual Capital'))).toEqual(['Atual Capital'])
    expect(de(cli('b', null, 'Zeve Investimentos 5'))).toEqual(['Fabio Ferron'])
    expect(de(cli('c', '  ', 'ZEVE INVESTIMENTOS 99'))).toEqual([])
    expect(de(cli('d'))).toEqual([])
  })
  it('ficha de um parceiro em código de outro: o cliente é dos dois (como na carteira de Comissões)', () => {
    expect(parceirosDe(fontes())(cli('a', 'Yallon', 'ZEVE INVESTIMENTOS 5'))).toEqual(['Yallon', 'Fabio Ferron'])
  })
  it('o mesmo parceiro na ficha e no código não repete (sem acento nem caixa)', () => {
    expect(parceirosDe(fontes())(cli('a', 'FÁBIO FERRON', 'ZEVE INVESTIMENTOS 5'))).toEqual(['FÁBIO FERRON'])
  })
  it('com lista de parceiros em vigor no mês, vale só a lista', () => {
    const de = parceirosDe(fontes({ listas: [linha('a', 'Yallon'), linha('a', 'Gustavo Gott'), linha('a', 'yallon')] }))
    expect(de(cli('a', 'Atual Capital', 'ZEVE INVESTIMENTOS 5'))).toEqual(['Yallon', 'Gustavo Gott'])
    expect(de(cli('b', 'Atual Capital', 'ZEVE INVESTIMENTOS 5'))).toEqual(['Atual Capital', 'Fabio Ferron'])
  })
  it('lista que ainda não começou ou já terminou não conta', () => {
    const listas = [linha('a', 'Yallon', '2026-12-01'), linha('b', 'Yallon', '2026-08-01', '2026-10-01'), linha('c', 'Yallon', '2026-08-01', '2026-11-01')]
    const de = parceirosDe(fontes({ listas }))
    expect(de(cli('a', null, 'ZEVE INVESTIMENTOS 5'))).toEqual(['Fabio Ferron'])
    expect(de(cli('b', null, 'ZEVE INVESTIMENTOS 5'))).toEqual(['Fabio Ferron'])
    expect(de(cli('c', null, 'ZEVE INVESTIMENTOS 5'))).toEqual(['Yallon'])
  })
})

describe('parceirosPorCliente', () => {
  const clientes = [cli('a', 'fabio ferron'), cli('b', null, 'ZEVE INVESTIMENTOS 5'), cli('c', 'Direto'), cli('d', 'Instagram', 'ZEVE INVESTIMENTOS 23'), cli('e'), cli('f', 'Yallon', 'ZEVE INVESTIMENTOS 5')]
  const por = parceirosPorCliente(clientes, fontes(), ['Fabio Ferron', 'Yallon', 'Jean Carlo'])
  it('fica só quem tem parceiro com participação, com a grafia do cadastro; origem da ficha não é parceiro', () => {
    expect(por).toEqual({ a: ['Fabio Ferron'], b: ['Fabio Ferron'], d: ['Yallon'], f: ['Yallon', 'Fabio Ferron'] })
  })
  it('conta por parceiro, do maior para o menor; quem não tem cliente não aparece', () => {
    expect(contarPorParceiro(por)).toEqual([{ nome: 'Fabio Ferron', clientes: 3 }, { nome: 'Yallon', clientes: 2 }])
    expect(contarPorParceiro({})).toEqual([])
  })
  it('ehDoParceiro e o parceiro escolhido no endereço', () => {
    expect(ehDoParceiro(por.f, 'yallon')).toBe(true)
    expect(ehDoParceiro(por.a, 'Yallon')).toBe(false)
    expect(ehDoParceiro(undefined, 'Yallon')).toBe(false)
    const opcoes = contarPorParceiro(por)
    expect(parceiroEscolhido('fábio ferron', opcoes)).toBe('Fabio Ferron')
    expect(parceiroEscolhido('Jean Carlo', opcoes)).toBeNull()
    expect(parceiroEscolhido('', opcoes)).toBeNull()
    expect(parceiroEscolhido(undefined, opcoes)).toBeNull()
  })
})
