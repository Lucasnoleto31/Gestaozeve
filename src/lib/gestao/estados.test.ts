import { describe, expect, it } from 'vitest'
import { NOME_UF, SEM_UF, UFS, clientesPorEstado, frasesDoMapa, passaNoEstado, resumoDoEstado, rotuloDoEstado, ufDe, ufDoFiltro, type ClienteDoEstado } from './estados'
import { CONTORNO_UF } from '@/lib/geo/contornoUf'

// o espaço que não quebra do "R$ 1.234" vira espaço comum, para comparar o texto
const n = (s: string) => s.replace(/ /g, ' ')
const cli = (uf: string | null, situacao = 'Nunca girou', receita_mes = 0): ClienteDoEstado => ({ uf, situacao, receita_mes })
const varios = (uf: string | null, quantos: number, situacao = 'Nunca girou', receita = 0) => Array.from({ length: quantos }, () => cli(uf, situacao, receita))

describe('ufDe', () => {
  it('aceita a sigla com espaço e em minúscula; o resto é nulo', () => {
    expect(ufDe('SP')).toBe('SP')
    expect(ufDe(' sp ')).toBe('SP')
    expect(ufDe('')).toBeNull()
    expect(ufDe(null)).toBeNull()
    expect(ufDe('São Paulo')).toBeNull()
    expect(ufDe('EX')).toBeNull()
    expect(ufDe('constructor')).toBeNull()
  })
  it('são 27, sem repetir, e o contorno do mapa tem os mesmos 27', () => {
    expect(UFS.length).toBe(27)
    expect(new Set(UFS.map(e => e.uf)).size).toBe(27)
    expect(CONTORNO_UF.map(e => e.uf).sort()).toEqual(UFS.map(e => e.uf).sort())
    for (const e of CONTORNO_UF) {
      expect(e.aneis.length).toBeGreaterThan(0)
      for (const a of e.aneis) { expect(a.length % 2).toBe(0); expect(a.length).toBeGreaterThanOrEqual(6) }
    }
  })
})

describe('filtro por estado', () => {
  it('o valor do endereço: uma sigla, "sem" ou nada', () => {
    expect(ufDoFiltro('sp')).toBe('SP')
    expect(ufDoFiltro(SEM_UF)).toBe('sem')
    expect(ufDoFiltro('xx')).toBe('')
    expect(ufDoFiltro(undefined)).toBe('')
  })
  it('passa quem é do estado; "sem" passa quem não tem estado válido', () => {
    expect(passaNoEstado('SP', '')).toBe(true)
    expect(passaNoEstado(null, '')).toBe(true)
    expect(passaNoEstado('sp', 'SP')).toBe(true)
    expect(passaNoEstado('MG', 'SP')).toBe(false)
    expect(passaNoEstado(null, 'SP')).toBe(false)
    expect(passaNoEstado(null, SEM_UF)).toBe(true)
    expect(passaNoEstado('', SEM_UF)).toBe(true)
    expect(passaNoEstado('XX', SEM_UF)).toBe(true)
    expect(passaNoEstado('SP', SEM_UF)).toBe(false)
  })
  it('o nome na etiqueta', () => {
    expect(rotuloDoEstado('SP')).toBe('São Paulo')
    expect(rotuloDoEstado(SEM_UF)).toBe('Sem estado no cadastro')
    expect(NOME_UF.MS).toBe('Mato Grosso do Sul')
  })
})

describe('clientesPorEstado', () => {
  const rows = [
    ...varios('SP', 3), cli('sp', 'Ativo', 100.5), cli('SP', 'Ativo', 50),
    ...varios('MG', 2), cli('MG', 'Ativo', 10),
    cli('GO', 'Inativo'), cli('GO', 'Ativo', 5), cli('RJ', 'Ativo', 7),
    cli(null, 'Ativo', 3), cli('', 'Nunca girou'), cli('XX', 'Em processamento'),
  ]
  const por = clientesPorEstado(rows)
  it('conta clientes, quem operou no mês (situação Ativo) e a receita do mês por estado', () => {
    expect(por.estados.slice(0, 4).map(e => `${e.uf} ${e.clientes} ${e.operaram} ${e.receita}`)).toEqual(['SP 5 2 150.5', 'MG 3 1 10', 'GO 2 1 5', 'RJ 1 1 7'])
    expect(por.estados[0].nome).toBe('São Paulo')
  })
  it('devolve sempre os 27 estados; quem não tem cliente fica no fim, por nome', () => {
    expect(por.estados.length).toBe(27)
    expect(por.comCliente).toBe(4)
    expect(por.estados.slice(4, 7).map(e => e.uf)).toEqual(['AC', 'AL', 'AP'])
    expect(por.estados.slice(4).every(e => e.clientes === 0)).toBe(true)
  })
  it('sem estado: UF vazia ou que não existe; o total é a base inteira', () => {
    expect(por.semEstado).toEqual({ clientes: 3, operaram: 1, receita: 3 })
    expect(por.total).toEqual({ clientes: 14, operaram: 6, receita: 175.5 })
    expect(por.estados.reduce((s, e) => s + e.clientes, 0) + por.semEstado.clientes).toBe(por.total.clientes)
  })
  it('no empate de clientes vem primeiro quem tem mais gente operando; depois o nome', () => {
    const p = clientesPorEstado([cli('PR'), cli('PR'), cli('BA'), cli('BA', 'Ativo'), cli('AL'), cli('AL')])
    expect(p.estados.slice(0, 3).map(e => e.uf)).toEqual(['BA', 'AL', 'PR'])
  })
  it('lista vazia', () => {
    const p = clientesPorEstado([])
    expect(p.total.clientes).toBe(0)
    expect(p.comCliente).toBe(0)
    expect(p.estados.length).toBe(27)
  })
})

describe('frasesDoMapa', () => {
  const frases = (rows: ClienteDoEstado[], deQuem = 'da Genial') => frasesDoMapa({ por: clientesPorEstado(rows), deQuem, mes: 'nov/26' })
  it('o maior estado, a parte dele e os três maiores juntos', () => {
    const f = frases([...varios('SP', 438), ...varios('SP', 47, 'Ativo'), ...varios('MG', 153), ...varios('MG', 15, 'Ativo'), ...varios('GO', 146), ...varios('GO', 21, 'Ativo'), ...varios('RJ', 106), ...varios(null, 741)])
    expect(n(f.frase)).toBe('São Paulo tem 485 dos 1.667 clientes da Genial (29%). Com Minas Gerais e Goiás, são 820 (49%).')
    expect(n(f.apoio!)).toBe('Há clientes em 4 dos 27 estados. Em nov/26 operaram 83, e São Paulo lidera com 47.')
  })
  it('só dois estados; empate no topo; um estado só', () => {
    expect(frases([...varios('SP', 3), cli('PR')], 'do BTG').frase).toBe('São Paulo tem 3 dos 4 clientes do BTG (75%). Com Paraná, são 4 (100%).')
    expect(frases([...varios('SP', 2), ...varios('PR', 2), cli('BA')]).frase).toBe('Paraná e São Paulo têm 2 clientes cada, dos 5 da Genial.')
    const um = frases([...varios('SP', 2), cli(null)])
    expect(um.frase).toBe('São Paulo é o único estado com cliente da Genial: 2 de 3.')
    expect(um.apoio).toBe('Ninguém operou em nov/26.')
  })
  it('quem operou: ninguém, um só, empate e ninguém com estado', () => {
    expect(frases([cli('SP'), cli('MG')]).apoio).toBe('Há clientes em 2 dos 27 estados. Ninguém operou em nov/26.')
    expect(frases([cli('SP', 'Ativo'), cli('MG')]).apoio).toBe('Há clientes em 2 dos 27 estados. Em nov/26 operou 1 cliente (São Paulo).')
    expect(frases([cli('SP', 'Ativo'), cli('MG', 'Ativo'), cli('MG')]).apoio).toBe('Há clientes em 2 dos 27 estados. Em nov/26 operaram 2; Minas Gerais e São Paulo lideram com 1 cada.')
    expect(frases([cli('SP'), cli('MG'), cli(null, 'Ativo'), cli(null, 'Ativo')]).apoio).toBe('Há clientes em 2 dos 27 estados. Em nov/26 operaram 2, nenhum com estado no cadastro.')
  })
  it('base vazia e base sem nenhum estado no cadastro', () => {
    expect(frases([], 'da XP')).toEqual({ frase: 'Ainda não há clientes da XP.', apoio: null })
    expect(frases(varios(null, 12)).frase).toBe('Nenhum dos 12 clientes da Genial tem o estado no cadastro.')
    expect(frases([cli('')]).frase).toBe('O único cliente da Genial está sem estado no cadastro.')
  })
  it('com um parceiro escolhido, a frase diz de quem são os clientes', () => {
    const f = frases([...varios('SP', 41), ...varios('MG', 12), ...varios('GO', 7), ...varios('PR', 40), cli(null), cli(null), cli(null)], 'de Fabio Ferron na Genial')
    expect(f.frase).toBe('São Paulo tem 41 dos 103 clientes de Fabio Ferron na Genial (40%). Com Paraná e Minas Gerais, são 93 (90%).')
    expect(frases([], 'de Jean Carlo no BTG').frase).toBe('Ainda não há clientes de Jean Carlo no BTG.')
    expect(frases([cli('SP'), cli('SP'), cli('RJ'), cli('RJ')], 'de Atual Capital no BTG').frase).toBe('Rio de Janeiro e São Paulo têm 2 clientes cada, dos 4 de Atual Capital no BTG.')
  })
})

describe('resumoDoEstado', () => {
  const total = { clientes: 1667, operaram: 166, receita: 80000 }
  it('clientes, parte da base, quem operou e a receita', () => {
    expect(n(resumoDoEstado({ clientes: 485, operaram: 47, receita: 26659.4 }, total, 'nov/26'))).toBe('485 clientes (29% da base) · 47 operaram em nov/26 · R$ 26.659 de receita')
    expect(n(resumoDoEstado({ clientes: 1, operaram: 1, receita: 0 }, total, 'nov/26'))).toBe('1 cliente (0,1% da base) · 1 operou em nov/26')
    expect(resumoDoEstado({ clientes: 36, operaram: 0, receita: 0 }, total, 'nov/26')).toBe('36 clientes (2,2% da base) · nenhum operou em nov/26')
    expect(resumoDoEstado({ clientes: 0, operaram: 0, receita: 0 }, total, 'nov/26')).toBe('Nenhum cliente.')
  })
  it('com um parceiro escolhido, a parte é dos clientes dele', () => {
    expect(resumoDoEstado({ clientes: 41, operaram: 4, receita: 0 }, { clientes: 103, operaram: 9, receita: 0 }, 'nov/26', 'do parceiro')).toBe('41 clientes (40% do parceiro) · 4 operaram em nov/26')
  })
})
