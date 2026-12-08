import { describe, expect, it } from 'vitest'
import type { LinhaParaChamar } from './ativacao'
import {
  APOIO_DO_GRUPO, CONTATOS_PARA_DECIDIR, DIAS_BASE_ANTIGA, DIAS_CONTA_NOVA, DIAS_PARA_DECIDIR, ESPERA_DO_RESULTADO, ROTULO_DO_GRUPO,
  apoioDoGrupo, aposContatoNaLista, aposResultadoNaLista, atalhosDeRetorno, atendidoPorOutro, avisoDaAutomacao, contaNovaSemResponsavel, diasSemOperar, ehPessoa, esperaDepoisDe, estadoDaLinha, fraseDaLista, linhasNaTela,
  listaDe, naListaDe, numerosDaLista, ondeFoi, planoDaLista, quandoChamar, somarDiasUteis, textoChamarDeNovo, ultimoRegistroEmLote,
} from './chamarHoje'
import { somarDias } from './meses'

const HOJE = '2026-11-30'   // segunda-feira

// Uma linha de Para chamar. Sem nada: migrou há 5 dias, nunca operou, sem contato e sem responsável.
const linha = (p: Partial<LinhaParaChamar> = {}): LinhaParaChamar => ({
  cliente_id: 'a', nome: 'Cliente A', telefone: null, tipo: 'nunca', data_migracao: '2026-11-25', ultimo_giro: null, dias_sem_giro: null, ativador: null,
  contatos: 0, ultimoContato: null, primeiroContato: null, proximo: null, foraUltimo: null, foraOnde: null, foraContatos: 0,
  resultado: null, resultadoEm: null, ultimoId: null, ultimoResultado: null, etapasMarcadas: [], semResposta: 0, ultimaTentativa: null, ...p,
})
// com N contatos, o último em `ultimo`
const chamado = (n: number, ultimo: string, p: Partial<LinhaParaChamar> = {}) => linha({ contatos: n, ultimoContato: ultimo, primeiroContato: somarDias(ultimo, -(n - 1)), ...p })
const parou = (dias: number, p: Partial<LinhaParaChamar> = {}) => linha({ tipo: 'parou', data_migracao: '2026-03-02', ultimo_giro: somarDias(HOJE, -dias), dias_sem_giro: dias, ...p })
// com contato feito fora desta lista (na outra corretora ou pelo lead)
const deFora = (ultimo: string, onde: string, p: Partial<LinhaParaChamar> = {}) => linha({ foraUltimo: ultimo, foraOnde: onde, foraContatos: 1, ...p })
const migradoHa = (dias: number) => somarDias(HOJE, -dias)

describe('a espera em dias úteis', () => {
  it('conta de segunda a sexta; sábado e domingo não contam', () => {
    expect(somarDiasUteis('2026-11-24', 3)).toBe('2026-11-27')   // ter → sex
    expect(somarDiasUteis('2026-11-25', 3)).toBe('2026-11-30')   // qua → seg
    expect(somarDiasUteis('2026-11-26', 3)).toBe('2026-12-01')   // qui → ter
    expect(somarDiasUteis('2026-11-27', 3)).toBe('2026-12-02')   // sex → qua
    expect(somarDiasUteis('2026-11-28', 3)).toBe('2026-12-02')   // sábado: conta a partir de segunda
    expect(somarDiasUteis('2026-11-25', 5)).toBe('2026-12-02')
    expect(somarDiasUteis('2026-11-25', 0)).toBe('2026-11-25')
    expect(somarDiasUteis('2026-12-30', 3)).toBe('2027-01-04')   // virada do ano
  })
  it('3 dias úteis até o terceiro contato, 5 do quarto em diante', () => {
    expect([0, 1, 2, 3].map(esperaDepoisDe)).toEqual([3, 3, 3, 3])
    expect([4, 5, 12].map(esperaDepoisDe)).toEqual([5, 5, 5])
  })
  it('data que não é data volta como veio, sem rodar para sempre (o campo da ficha aceita o ano com dois dígitos)', () => {
    for (const ruim of ['0026-11-27', '0202-11-27', '', '2026-13-45', 'ontem']) expect(somarDiasUteis(ruim, 3)).toBe(ruim)
    // a linha cai em Chamar hoje (o dia fica vencido) e a lista inteira continua abrindo
    expect(quandoChamar(chamado(1, '0026-11-27'), HOJE)).toMatchObject({ grupo: 'hoje', chamarEm: '0026-11-27' })
    expect(quandoChamar(linha({ foraUltimo: '0026-11-27', foraOnde: 'GENIAL', foraContatos: 1 }), HOJE).grupo).toBe('hoje')
    expect(planoDaLista([chamado(1, '0026-11-27'), linha({ cliente_id: 'b' })], HOJE)).toHaveLength(2)
    expect(numerosDaLista([chamado(1, '0026-11-27')], 'todos', HOJE).hoje).toBe(1)
    expect(estadoDaLinha(chamado(1, '0026-11-27'), HOJE, { grupoNaTela: 'hoje' }).feita).toBe(false)
  })
})

describe('quando chamar', () => {
  it('sem nenhum contato: Chamar hoje; a base antiga fica à parte', () => {
    expect(quandoChamar(linha(), HOJE)).toMatchObject({ grupo: 'hoje', ultimo: null, chamarEm: null, retorno: null, deFora: false, idade: 5 })
    expect(quandoChamar(linha({ data_migracao: migradoHa(DIAS_BASE_ANTIGA.nunca) }), HOJE).grupo).toBe('hoje')
    expect(quandoChamar(linha({ data_migracao: migradoHa(DIAS_BASE_ANTIGA.nunca + 1) }), HOJE).grupo).toBe('antiga')
    expect(quandoChamar(linha({ data_migracao: null }), HOJE)).toMatchObject({ grupo: 'antiga', idade: null })   // migrado sem data: não é conta nova
    expect(quandoChamar(parou(DIAS_BASE_ANTIGA.parou), HOJE).grupo).toBe('hoje')
    expect(quandoChamar(parou(DIAS_BASE_ANTIGA.parou + 1), HOJE).grupo).toBe('antiga')
    expect(quandoChamar(parou(12), HOJE)).toMatchObject({ grupo: 'hoje', idade: 12 })
  })
  it('depois do contato, volta em 3 dias úteis (5 do quarto contato em diante)', () => {
    expect(quandoChamar(chamado(1, '2026-11-24'), HOJE)).toMatchObject({ grupo: 'hoje', chamarEm: '2026-11-27', ultimo: '2026-11-24' })
    expect(quandoChamar(chamado(2, '2026-11-25'), HOJE)).toMatchObject({ grupo: 'hoje', chamarEm: '2026-11-30' })
    expect(quandoChamar(chamado(3, '2026-11-26'), HOJE)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-01' })
    expect(quandoChamar(chamado(1, '2026-11-27'), HOJE)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-02' })
    expect(quandoChamar(chamado(4, '2026-11-23'), HOJE)).toMatchObject({ grupo: 'hoje', chamarEm: '2026-11-30' })
    expect(quandoChamar(chamado(4, '2026-11-24'), HOJE)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-01' })
    expect(quandoChamar(chamado(1, HOJE), HOJE)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-03' })
    // quem já foi chamado por aqui e migrou há muito tempo segue no ritmo: a base antiga é só de quem nunca foi chamado
    expect(quandoChamar(chamado(1, '2026-11-27', { data_migracao: migradoHa(400) }), HOJE).grupo).toBe('chamados')
    expect(quandoChamar(chamado(1, '2026-10-01', { data_migracao: migradoHa(400) }), HOJE).grupo).toBe('hoje')
  })
  it('Para decidir: 5 contatos ou mais e mais de 30 dias sem operar, qualquer que seja a data do último', () => {
    const velha = { data_migracao: migradoHa(DIAS_PARA_DECIDIR + 1) }
    expect(quandoChamar(chamado(CONTATOS_PARA_DECIDIR, '2026-11-27', velha), HOJE)).toMatchObject({ grupo: 'decidir', chamarEm: null, idade: 31 })
    expect(quandoChamar(chamado(CONTATOS_PARA_DECIDIR, '2026-10-01', velha), HOJE).grupo).toBe('decidir')
    expect(quandoChamar(chamado(CONTATOS_PARA_DECIDIR, HOJE, velha), HOJE).grupo).toBe('decidir')   // chamar de novo não tira do grupo
    // falta um dos dois: segue no ritmo
    expect(quandoChamar(chamado(CONTATOS_PARA_DECIDIR - 1, '2026-11-27', velha), HOJE).grupo).toBe('chamados')
    expect(quandoChamar(chamado(CONTATOS_PARA_DECIDIR, '2026-11-20', { data_migracao: migradoHa(DIAS_PARA_DECIDIR) }), HOJE).grupo).toBe('hoje')
  })
  it('os dias sem operar: da migração (ou do primeiro contato, sem data) para quem nunca operou; os da coluna Situação para quem parou', () => {
    expect(diasSemOperar(linha({ data_migracao: '2026-10-20' }), HOJE)).toBe(41)
    expect(diasSemOperar(linha({ data_migracao: null, primeiroContato: '2026-10-20' }), HOJE)).toBe(41)
    expect(diasSemOperar(linha({ data_migracao: null }), HOJE)).toBeNull()
    expect(diasSemOperar(parou(28), HOJE)).toBe(28)
    expect(diasSemOperar(parou(28, { dias_sem_giro: null }), HOJE)).toBe(28)     // sem o número, pelo último giro
    expect(diasSemOperar(parou(0, { dias_sem_giro: 0 }), HOJE)).toBe(0)
    expect(quandoChamar(chamado(6, '2026-11-26', { data_migracao: null }), HOJE).grupo).toBe('chamados')   // 6 contatos em 6 dias: ainda não
    expect(quandoChamar(linha({ data_migracao: null, contatos: 6, ultimoContato: '2026-11-26', primeiroContato: '2026-10-20' }), HOJE).grupo).toBe('decidir')
    expect(quandoChamar(chamado(5, '2026-11-26', { tipo: 'parou', ultimo_giro: '2026-10-20', dias_sem_giro: 38 }), HOJE).grupo).toBe('decidir')
  })
  it('retorno combinado na ficha manda no lugar da espera, até para quem estaria em Para decidir', () => {
    expect(quandoChamar(chamado(1, '2026-11-27', { proximo: '2026-12-04' }), HOJE)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-04', retorno: '2026-12-04' })
    expect(quandoChamar(chamado(1, '2026-11-27', { proximo: HOJE }), HOJE)).toMatchObject({ grupo: 'hoje', chamarEm: HOJE, retorno: HOJE })
    expect(quandoChamar(chamado(1, '2026-11-24', { proximo: '2026-11-26' }), HOJE)).toMatchObject({ grupo: 'hoje', retorno: '2026-11-26' })
    expect(quandoChamar(linha({ proximo: '2026-12-04' }), HOJE)).toMatchObject({ grupo: 'chamados', ultimo: null, retorno: '2026-12-04' })
    const velha = { data_migracao: migradoHa(60) }
    expect(quandoChamar(chamado(7, '2026-11-27', { ...velha, proximo: '2026-12-04' }), HOJE).grupo).toBe('chamados')
    expect(quandoChamar(chamado(7, '2026-11-20', { ...velha, proximo: '2026-11-27' }), HOJE).grupo).toBe('hoje')
    // retorno que ficou para trás de um contato já foi cumprido
    expect(quandoChamar(chamado(1, '2026-11-27', { proximo: '2026-11-27' }), HOJE)).toMatchObject({ retorno: null, chamarEm: '2026-12-02' })
    expect(quandoChamar(chamado(1, '2026-11-20', { proximo: '2026-11-25', foraUltimo: '2026-11-26', foraOnde: 'lead', foraContatos: 1 }), HOJE)).toMatchObject({ retorno: null, chamarEm: '2026-12-01' })
  })
  it('contato feito fora desta lista (outra corretora, tela de Leads) segura o cliente até o fim da espera', () => {
    expect(quandoChamar(deFora('2026-11-27', 'GENIAL'), HOJE)).toMatchObject({ grupo: 'chamados', ultimo: '2026-11-27', deFora: true, chamarEm: '2026-12-02' })
    expect(quandoChamar(chamado(1, '2026-11-24', { foraUltimo: '2026-11-27', foraOnde: 'lead', foraContatos: 1 }), HOJE)).toMatchObject({ grupo: 'chamados', deFora: true })
    // o daqui é mais novo (ou do mesmo dia): vale o daqui
    expect(quandoChamar(chamado(1, '2026-11-27', { foraUltimo: '2026-11-24', foraOnde: 'lead', foraContatos: 1 }), HOJE)).toMatchObject({ ultimo: '2026-11-27', deFora: false })
    expect(quandoChamar(chamado(1, '2026-11-27', { foraUltimo: '2026-11-27', foraOnde: 'lead', foraContatos: 1 }), HOJE).deFora).toBe(false)
    // não muda quem pede decisão: a contagem é só a da rodada nesta corretora
    expect(quandoChamar(chamado(4, '2026-11-20', { data_migracao: migradoHa(60), foraUltimo: '2026-11-27', foraOnde: 'GENIAL', foraContatos: 9 }), HOJE).grupo).toBe('chamados')
  })
  it('o contato de fora só segura: passada a espera, quem nunca foi chamado por aqui volta a ser "sem contato", e ninguém sai da base antiga por ele', () => {
    // conta nova com conversa pelo lead na terça: a espera venceu na sexta, volta para Chamar hoje sem data
    expect(quandoChamar(deFora('2026-11-24', 'lead'), HOJE)).toMatchObject({ grupo: 'hoje', chamarEm: null, ultimo: '2026-11-24', deFora: true })
    // base antiga: o contato de fora, novo ou velho, pelo lead ou na outra corretora, não muda o grupo
    const antiga = { data_migracao: migradoHa(200) }
    for (const l of [deFora('2026-11-27', 'BTG', antiga), deFora(migradoHa(15), 'lead', antiga), deFora(migradoHa(33), 'BTG', antiga), linha(antiga)]) {
      expect(quandoChamar(l, HOJE).grupo).toBe('antiga')
    }
    expect(quandoChamar(parou(120, { foraUltimo: '2026-11-27', foraOnde: 'GENIAL', foraContatos: 1 }), HOJE).grupo).toBe('antiga')
    expect(quandoChamar(linha({ data_migracao: null, foraUltimo: '2026-11-27', foraOnde: 'GENIAL', foraContatos: 1 }), HOJE).grupo).toBe('antiga')
  })
})

describe('a ordem da lista', () => {
  const ids = (linhas: LinhaParaChamar[]) => planoDaLista(linhas, HOJE).map(i => `${i.grupo}:${i.id}`)
  it('os grupos um embaixo do outro: Chamar hoje, Já chamados, Para decidir, Base antiga', () => {
    expect(ids([
      linha({ cliente_id: 'antiga', data_migracao: migradoHa(400) }),
      chamado(6, '2026-11-27', { cliente_id: 'decidir', data_migracao: migradoHa(45) }),
      chamado(1, '2026-11-27', { cliente_id: 'chamado' }),
      linha({ cliente_id: 'novo' }),
    ])).toEqual(['hoje:novo', 'chamados:chamado', 'decidir:decidir', 'antiga:antiga'])
  })
  it('Chamar hoje: retorno combinado primeiro; depois quem nunca operou, da conta mais nova para a mais antiga; quem parou por último; o atraso só desempata', () => {
    expect(ids([
      parou(40, { cliente_id: 'parou-40' }),
      chamado(1, '2026-11-24', { cliente_id: 'migrou-10', data_migracao: migradoHa(10) }),
      linha({ cliente_id: 'migrou-2', data_migracao: migradoHa(2) }),
      chamado(2, '2026-11-20', { cliente_id: 'retorno-hoje', data_migracao: migradoHa(50), proximo: HOJE }),
      parou(12, { cliente_id: 'parou-12' }),
      chamado(1, '2026-11-20', { cliente_id: 'retorno-vencido', tipo: 'parou', ultimo_giro: '2026-11-01', dias_sem_giro: 29, proximo: '2026-11-26' }),
      linha({ cliente_id: 'migrou-10-sem-contato', data_migracao: migradoHa(10), nome: 'Cliente Z' }),
      chamado(2, '2026-11-25', { cliente_id: 'migrou-10-menos-atrasado', data_migracao: migradoHa(10) }),
      chamado(1, '2026-10-01', { cliente_id: 'sem-data', data_migracao: null }),
    ])).toEqual([
      'hoje:retorno-vencido', 'hoje:retorno-hoje',
      'hoje:migrou-2', 'hoje:migrou-10-sem-contato', 'hoje:migrou-10', 'hoje:migrou-10-menos-atrasado', 'hoje:sem-data',
      'hoje:parou-12', 'hoje:parou-40',
    ])
  })
  it('Já chamados: quem volta antes vem primeiro; Para decidir: quem está há mais tempo sem contato em cima (quem acabou de ser chamado desce)', () => {
    const velha = { data_migracao: migradoHa(45) }
    expect(ids([
      chamado(1, '2026-11-27', { cliente_id: 'volta-qua' }),
      chamado(1, '2026-11-26', { cliente_id: 'volta-ter', nome: 'Cliente B' }),
      chamado(1, '2026-11-26', { cliente_id: 'volta-ter-a', nome: 'Cliente A' }),
      chamado(5, '2026-11-27', { cliente_id: 'ultimo-27-cinco', ...velha }),
      chamado(9, '2026-11-27', { cliente_id: 'ultimo-27-nove', ...velha }),
      chamado(5, '2026-11-20', { cliente_id: 'ultimo-20', ...velha }),
      chamado(7, HOJE, { cliente_id: 'chamado-hoje', ...velha }),
      chamado(6, '2026-11-24', { cliente_id: 'ultimo-24', ...velha }),
    ])).toEqual([
      'chamados:volta-ter-a', 'chamados:volta-ter', 'chamados:volta-qua',
      'decidir:ultimo-20', 'decidir:ultimo-24', 'decidir:ultimo-27-nove', 'decidir:ultimo-27-cinco', 'decidir:chamado-hoje',
    ])
  })
  it('não mexe na lista que recebeu, não repete ninguém e dá a mesma ordem em qualquer embaralhamento, mesmo com nomes iguais', () => {
    const linhas = [linha({ cliente_id: '1' }), chamado(1, '2026-11-27', { cliente_id: '2' }), linha({ cliente_id: '3', data_migracao: migradoHa(400) }), linha({ cliente_id: '0' })]
    const plano = planoDaLista(linhas, HOJE)
    expect(linhas.map(l => l.cliente_id)).toEqual(['1', '2', '3', '0'])
    expect(plano.map(i => i.id)).toEqual(['0', '1', '2', '3'])   // "0" e "1" têm o mesmo nome e a mesma data: desempata o cadastro
    expect(planoDaLista([...linhas].reverse(), HOJE)).toEqual(plano)
  })
})

describe('quem aparece na lista de quem', () => {
  it('conta nova sem responsável: migrou há até 14 dias, nunca operou e não tem ninguém no campo', () => {
    expect(contaNovaSemResponsavel(linha(), HOJE)).toBe(true)
    expect(contaNovaSemResponsavel(linha({ data_migracao: migradoHa(DIAS_CONTA_NOVA) }), HOJE)).toBe(true)
    expect(contaNovaSemResponsavel(linha({ data_migracao: migradoHa(DIAS_CONTA_NOVA + 1) }), HOJE)).toBe(false)
    expect(contaNovaSemResponsavel(linha({ data_migracao: null }), HOJE)).toBe(false)
    expect(contaNovaSemResponsavel(linha({ ativador: 'Milena' }), HOJE)).toBe(false)
    expect(contaNovaSemResponsavel(parou(3), HOJE)).toBe(false)
    // já ter sido chamada não tira da lista: é nos primeiros dias que o contato rende
    expect(contaNovaSemResponsavel(chamado(2, '2026-11-27'), HOJE)).toBe(true)
  })
  it('a lista de uma pessoa leva os clientes dela e as contas novas sem responsável; "todos" e "sem" ficam como eram', () => {
    const linhas = [
      linha({ cliente_id: 'dela', ativador: 'Milena' }), linha({ cliente_id: 'nova' }), linha({ cliente_id: 'sem-antiga', data_migracao: migradoHa(40) }),
      linha({ cliente_id: 'de-outro', ativador: 'Aikon' }),
    ]
    const de = (filtro: string) => listaDe(linhas, filtro, HOJE).map(l => l.cliente_id)
    expect(de('Milena')).toEqual(['dela', 'nova'])
    expect(de('milena')).toEqual(['dela', 'nova'])
    expect(de('Aikon')).toEqual(['nova', 'de-outro'])
    expect(de('sem')).toEqual(['nova', 'sem-antiga'])
    expect(de('todos')).toEqual(['dela', 'nova', 'sem-antiga', 'de-outro'])
    expect(naListaDe(linhas[1], 'Karen', HOJE)).toBe(true)
    expect([ehPessoa('Milena'), ehPessoa('todos'), ehPessoa('sem'), ehPessoa('')]).toEqual([true, false, false, false])
  })
})

describe('os cartões e a frase', () => {
  const lista = [
    linha({ cliente_id: '1', ativador: 'Milena' }), linha({ cliente_id: '2', ativador: 'Milena' }), linha({ cliente_id: '3' }),
    chamado(1, '2026-11-27', { cliente_id: '4', ativador: 'Milena' }),
    chamado(6, '2026-11-27', { cliente_id: '5', ativador: 'Milena', data_migracao: migradoHa(45) }),
    chamado(7, '2026-11-26', { cliente_id: '6', ativador: 'Milena', data_migracao: migradoHa(50) }),
  ]
  it('contam cada cliente da lista em um grupo só, e as contas novas sem responsável à parte', () => {
    expect(numerosDaLista(lista, 'Milena', HOJE)).toEqual({ hoje: 3, chamados: 1, decidir: 2, antiga: 0, total: 6, novasSemResponsavel: 1 })
    expect(numerosDaLista(lista, 'todos', HOJE)).toMatchObject({ hoje: 3, total: 6, novasSemResponsavel: 0 })
    expect(numerosDaLista([], 'Milena', HOJE)).toEqual({ hoje: 0, chamados: 0, decidir: 0, antiga: 0, total: 0, novasSemResponsavel: 0 })
    const n = numerosDaLista(lista, 'Milena', HOJE)
    expect(n.hoje + n.chamados + n.decidir + n.antiga).toBe(n.total)
  })
  it('a frase diz de quem é a lista e quantos são para hoje; o apoio, onde estão os outros', () => {
    expect(fraseDaLista({ numeros: numerosDaLista(lista, 'Milena', HOJE), filtro: 'Milena', corretora: 'BTG' })).toEqual({
      frase: 'Milena tem 5 clientes na lista do BTG, mais 1 conta nova sem responsável: 3 para chamar hoje.',
      apoio: '1 já teve contato e tem dia de chamar de novo. 2 esperam decisão: encerrar ou combinar um retorno.',
    })
    expect(fraseDaLista({ numeros: { hoje: 34, chamados: 38, decidir: 32, antiga: 0, total: 104, novasSemResponsavel: 9 }, filtro: 'Milena', corretora: 'BTG' }).frase)
      .toBe('Milena tem 95 clientes na lista do BTG, mais 9 contas novas sem responsável: 34 para chamar hoje.')
    // sem pessoa no filtro não há "dela": a lista é uma só
    expect(fraseDaLista({ numeros: numerosDaLista(lista, 'todos', HOJE), filtro: 'todos', corretora: 'BTG' }).frase).toBe('A lista do BTG tem 6 clientes: 3 para chamar hoje.')
    const n = { hoje: 178, chamados: 12, decidir: 1, antiga: 1205, total: 1396, novasSemResponsavel: 0 }
    expect(fraseDaLista({ numeros: n, filtro: 'todos', corretora: 'GENIAL' })).toEqual({
      frase: 'A lista da Genial tem 1.396 clientes: 178 para chamar hoje.',
      apoio: '12 já tiveram contato e têm dia de chamar de novo. 1 espera decisão: encerrar ou combinar um retorno. 1.205 são da base antiga, sem contato registrado.',
    })
    expect(fraseDaLista({ numeros: { hoje: 9, chamados: 0, decidir: 0, antiga: 0, total: 9, novasSemResponsavel: 0 }, filtro: 'sem', corretora: 'BTG' })).toEqual({
      frase: 'A lista do BTG tem 9 clientes sem responsável pela ativação: todos para chamar hoje.', apoio: null,
    })
    expect(fraseDaLista({ numeros: { hoje: 0, chamados: 3, decidir: 0, antiga: 1, total: 4, novasSemResponsavel: 2 }, filtro: 'Aikon', corretora: 'XP' })).toEqual({
      frase: 'Aikon tem 2 clientes na lista da XP, mais 2 contas novas sem responsável: ninguém para chamar hoje.',
      apoio: '3 já tiveram contato e têm dia de chamar de novo. 1 é da base antiga, sem contato registrado.',
    })
    // quem não tem cliente próprio vê só as contas novas sem responsável (o apoio serve a "contas" e a "clientes")
    expect(fraseDaLista({ numeros: { hoje: 2, chamados: 0, decidir: 0, antiga: 0, total: 2, novasSemResponsavel: 2 }, filtro: 'Karen', corretora: 'BTG' })).toEqual({
      frase: 'Karen tem 2 contas novas sem responsável na lista do BTG: todas para chamar hoje.', apoio: null,
    })
    expect(fraseDaLista({ numeros: { hoje: 3, chamados: 6, decidir: 0, antiga: 0, total: 9, novasSemResponsavel: 9 }, filtro: 'Aikon', corretora: 'BTG' })).toEqual({
      frase: 'Aikon tem 9 contas novas sem responsável na lista do BTG: 3 para chamar hoje.', apoio: '6 já tiveram contato e têm dia de chamar de novo.',
    })
    expect(fraseDaLista({ numeros: { hoje: 0, chamados: 1, decidir: 0, antiga: 0, total: 1, novasSemResponsavel: 1 }, filtro: 'Karen', corretora: 'BTG' }).frase)
      .toBe('Karen tem 1 conta nova sem responsável na lista do BTG: ninguém para chamar hoje.')
    expect(fraseDaLista({ numeros: { hoje: 1, chamados: 0, decidir: 0, antiga: 0, total: 1, novasSemResponsavel: 0 }, filtro: 'Milena', corretora: 'BTG' }).frase)
      .toBe('Milena tem 1 cliente na lista do BTG: é para chamar hoje.')
  })
  it('lista vazia', () => {
    const vazio = { hoje: 0, chamados: 0, decidir: 0, antiga: 0, total: 0, novasSemResponsavel: 0 }
    expect(fraseDaLista({ numeros: vazio, filtro: 'todos', corretora: 'BTG' })).toEqual({ frase: 'Ninguém para chamar no BTG.', apoio: null })
    expect(fraseDaLista({ numeros: vazio, filtro: 'Milena', corretora: 'GENIAL' })).toEqual({ frase: 'Milena não tem ninguém para chamar na Genial.', apoio: null })
    expect(fraseDaLista({ numeros: vazio, filtro: 'sem', corretora: 'BTG' })).toEqual({ frase: 'Ninguém sem responsável pela ativação para chamar no BTG.', apoio: null })
  })
  it('os textos dos grupos não dizem "sem resposta" nem "fila" e não repetem o nome exato dos botões da linha', () => {
    const todos = [...Object.values(ROTULO_DO_GRUPO), ...Object.values(APOIO_DO_GRUPO), ...Object.values(fraseDaLista({ numeros: { hoje: 2, chamados: 2, decidir: 2, antiga: 2, total: 8, novasSemResponsavel: 2 }, filtro: 'Milena', corretora: 'BTG' }))]
    for (const texto of todos) {
      expect(texto).not.toMatch(/sem resposta|\bfila\b/i)
      expect(texto).not.toMatch(/Registrar contato|\bPerdido\b/)
    }
  })
})

describe('a linha', () => {
  const avisos = (l: LinhaParaChamar, d?: Parameters<typeof estadoDaLinha>[2]) => estadoDaLinha(l, HOJE, d).avisos.map(a => `${a.tom}:${a.texto}`)
  it('registrar contato atualiza a linha na hora: conta mais um, vira o primeiro e derruba o retorno vencido', () => {
    const antes = linha({ proximo: '2026-11-27' })
    const depois = aposContatoNaLista(antes, HOJE)
    expect(depois).toMatchObject({ contatos: 1, ultimoContato: HOJE, primeiroContato: HOJE, proximo: null })
    expect(antes.contatos).toBe(0)
    expect(aposContatoNaLista(chamado(2, '2026-11-25', { proximo: '2026-12-04' }), HOJE)).toMatchObject({ contatos: 3, primeiroContato: '2026-11-24', proximo: '2026-12-04' })
    expect(quandoChamar(depois, HOJE)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-03' })
    expect(textoChamarDeNovo(depois, HOJE)).toBe('Chamar de novo qui 03/12.')
    expect(textoChamarDeNovo(linha(), HOJE)).toBe('')
    expect(textoChamarDeNovo(chamado(1, HOJE, { proximo: '2026-12-04' }), HOJE)).toBe('')   // quem manda é o retorno combinado
  })
  it('quem foi chamado hoje fica apagado, no lugar, com o dia de chamar de novo', () => {
    const l = aposContatoNaLista(chamado(1, '2026-11-24'), HOJE)
    expect(estadoDaLinha(l, HOJE, { grupoNaTela: 'hoje' })).toMatchObject({ feita: true })
    expect(avisos(l, { grupoNaTela: 'hoje' })).toEqual(['feito:✓ chamado hoje', 'neutro:chamar de novo qui 03/12'])
    // em Para decidir não há dia de chamar de novo
    expect(avisos(aposContatoNaLista(chamado(6, '2026-11-20', { data_migracao: migradoHa(45) }), HOJE), { grupoNaTela: 'decidir' })).toEqual(['feito:✓ chamado hoje'])
    // o WhatsApp aberto não aparece mais depois do registro
    expect(avisos(l, { grupoNaTela: 'hoje', whatsAbertoAs: '10:12' })).toEqual(['feito:✓ chamado hoje', 'neutro:chamar de novo qui 03/12'])
  })
  it('o registro que chega com a tela aberta apaga a linha sem tirá-la do lugar', () => {
    const l = chamado(2, '2026-11-27')
    expect(estadoDaLinha(l, HOJE, { grupoNaTela: 'hoje' }).feita).toBe(true)
    expect(avisos(l, { grupoNaTela: 'hoje' })).toEqual(['feito:✓ chamado sex 27/11', 'neutro:chamar de novo qua 02/12'])
    expect(avisos(deFora('2026-11-29', 'lead'), { grupoNaTela: 'hoje' })).toEqual(['feito:✓ chamado ontem pelo lead', 'neutro:chamar de novo qua 02/12'])
    // retorno combinado marcado na ficha enquanto a tela estava aberta: sai de hoje sem ter sido chamado
    expect(estadoDaLinha(chamado(1, '2026-11-24', { proximo: '2026-12-04' }), HOJE, { grupoNaTela: 'hoje' })).toMatchObject({ feita: true, avisos: [{ texto: 'retorno combinado: sex 04/12', tom: 'neutro' }] })
    // o quinto contato chega (em lote, com data de sexta) e o cliente passa a pedir decisão: também sai de hoje, e a linha diz para onde foi
    expect(estadoDaLinha(chamado(5, '2026-11-27', { data_migracao: migradoHa(45) }), HOJE, { grupoNaTela: 'hoje' })).toMatchObject({ feita: true, avisos: [{ texto: 'agora em Para decidir', tom: 'neutro' }] })
    expect(avisos(aposContatoNaLista(chamado(4, '2026-11-20', { data_migracao: migradoHa(45) }), HOJE), { grupoNaTela: 'hoje' })).toEqual(['feito:✓ chamado hoje', 'neutro:agora em Para decidir'])
  })
  it('Já chamados: o dia de chamar de novo, ou o retorno combinado', () => {
    expect(estadoDaLinha(chamado(1, '2026-11-27'), HOJE, { grupoNaTela: 'chamados' })).toMatchObject({ feita: false, avisos: [{ texto: 'chamar de novo qua 02/12', tom: 'neutro' }] })
    expect(avisos(chamado(1, '2026-11-27', { proximo: '2026-12-04' }), { grupoNaTela: 'chamados' })).toEqual(['neutro:retorno combinado: sex 04/12'])
    expect(avisos(chamado(1, '2026-11-27'), { grupoNaTela: 'chamados', whatsAbertoAs: '09:05' })).toEqual(['alerta:WhatsApp aberto às 09:05 · falta registrar', 'neutro:chamar de novo qua 02/12'])
  })
  it('Chamar hoje: conta nova, retorno combinado e o WhatsApp aberto sem registro', () => {
    expect(estadoDaLinha(linha(), HOJE, { grupoNaTela: 'hoje' })).toMatchObject({ feita: false, avisos: [{ texto: 'conta nova', tom: 'neutro' }] })
    expect(avisos(linha({ data_migracao: migradoHa(40) }), { grupoNaTela: 'hoje' })).toEqual([])
    expect(avisos(parou(12), { grupoNaTela: 'hoje' })).toEqual([])
    expect(avisos(chamado(2, '2026-11-24'), { grupoNaTela: 'hoje' })).toEqual([])
    // o dia vem por extenso: "hoje" nesta coluna quer dizer "já foi chamado hoje"
    expect(avisos(chamado(1, '2026-11-20', { proximo: HOJE }), { grupoNaTela: 'hoje' })).toEqual(['alerta:retorno combinado: seg 30/11'])
    expect(avisos(chamado(1, '2026-11-20', { proximo: '2026-11-27' }), { grupoNaTela: 'hoje' })).toEqual(['alerta:retorno combinado venceu sex 27/11'])
    expect(avisos(linha(), { grupoNaTela: 'hoje', whatsAbertoAs: '10:12' })).toEqual(['alerta:WhatsApp aberto às 10:12 · falta registrar', 'neutro:conta nova'])
  })
  it('o WhatsApp aberto sem registro continua na linha enquanto não houver contato de hoje nesta corretora, mesmo com a linha apagada', () => {
    // chegou um registro em lote com data de sexta: a linha apaga, mas a mensagem de hoje continua sem registro
    expect(avisos(chamado(2, '2026-11-27'), { grupoNaTela: 'hoje', whatsAbertoAs: '10:12' }))
      .toEqual(['feito:✓ chamado sex 27/11', 'alerta:WhatsApp aberto às 10:12 · falta registrar', 'neutro:chamar de novo qua 02/12'])
    // chamado hoje por outro caminho (pelo lead): idem
    expect(avisos(deFora(HOJE, 'lead'), { grupoNaTela: 'hoje', whatsAbertoAs: '10:12' }))
      .toEqual(['feito:✓ chamado hoje pelo lead', 'alerta:WhatsApp aberto às 10:12 · falta registrar', 'neutro:chamar de novo qui 03/12'])
  })
  it('o contato de fora aparece na linha: o último, quantos são, e em alerta quando já são muitos', () => {
    expect(avisos(deFora('2026-11-27', 'GENIAL'), { grupoNaTela: 'chamados' })).toEqual(['neutro:chamar de novo qua 02/12', 'neutro:último contato na Genial em 27/11'])
    expect(avisos(chamado(1, '2026-11-20', { foraUltimo: '2026-11-24', foraOnde: 'BTG', foraContatos: 1 }), { grupoNaTela: 'hoje' })).toEqual(['neutro:último contato no BTG em 24/11'])
    expect(avisos(deFora('2026-11-24', 'lead', { foraContatos: 2 }), { grupoNaTela: 'hoje' })).toEqual(['neutro:conta nova', 'neutro:2 contatos pelo lead, o último em 24/11'])
    // o cadastro que tem 7 contatos no BTG (lá, pede decisão) não chega à Genial como se fosse novo
    expect(avisos(deFora('2026-11-27', 'BTG', { foraContatos: 7 }), { grupoNaTela: 'chamados' })).toEqual(['neutro:chamar de novo qua 02/12', 'alerta:7 contatos no BTG, o último em 27/11'])
    expect(avisos(deFora('2026-11-27', 'BTG', { foraContatos: 7, data_migracao: migradoHa(200) }), { grupoNaTela: 'antiga' })).toEqual(['alerta:7 contatos no BTG, o último em 27/11'])
    // mesmo quando o último contato é o daqui, muitos contatos de fora continuam à vista
    expect(avisos(chamado(1, '2026-11-27', { foraUltimo: '2026-11-25', foraOnde: 'BTG', foraContatos: 6 }), { grupoNaTela: 'chamados' }))
      .toEqual(['neutro:chamar de novo qua 02/12', 'alerta:6 contatos no BTG, o último em 25/11'])
    expect(avisos(chamado(1, '2026-11-27', { foraUltimo: '2026-11-25', foraOnde: 'BTG', foraContatos: 2 }), { grupoNaTela: 'chamados' })).toEqual(['neutro:chamar de novo qua 02/12'])
    // de outro ano leva o ano
    expect(avisos(deFora('2025-12-20', 'GENIAL', { data_migracao: migradoHa(40) }), { grupoNaTela: 'hoje' })).toEqual(['neutro:último contato na Genial em 20/12/25'])
  })
  it('a conta nova sem responsável avisa antes de sair da lista da pessoa (15º dia), no lugar de prometer um dia em que já não estará nela', () => {
    const d = { grupoNaTela: 'hoje' as const, porContaNova: true }
    // migrou há 13 dias e foi chamada hoje: o dia de chamar de novo (qui 03/12) cai depois de ela sair (qua 02/12)
    expect(avisos(aposContatoNaLista(linha({ data_migracao: migradoHa(13) }), HOJE), d)).toEqual(['feito:✓ chamado hoje', 'alerta:sem responsável: sai desta lista qua 02/12'])
    // migrou há 12 dias, ainda sem contato: faltam 3 dias
    expect(avisos(linha({ data_migracao: migradoHa(12) }), d)).toEqual(['neutro:conta nova', 'alerta:sem responsável: sai desta lista qui 03/12'])
    // migrou há 5 dias: longe da saída, nada a avisar
    expect(avisos(linha(), d)).toEqual(['neutro:conta nova'])
    expect(avisos(aposContatoNaLista(linha(), HOJE), d)).toEqual(['feito:✓ chamado hoje', 'neutro:chamar de novo qui 03/12'])
    // faltam poucos dias, mas o dia de chamar de novo ainda cai dentro: os dois avisos
    expect(avisos(chamado(1, '2026-11-25', { data_migracao: migradoHa(12) }), { grupoNaTela: 'hoje', porContaNova: true })).toEqual(['alerta:sem responsável: sai desta lista qui 03/12'])
    expect(avisos(chamado(1, '2026-11-26', { data_migracao: migradoHa(12) }), { grupoNaTela: 'chamados', porContaNova: true }))
      .toEqual(['neutro:chamar de novo ter 01/12', 'alerta:sem responsável: sai desta lista qui 03/12'])
    // fora da lista de uma pessoa (Todos, Sem responsável) a conta não sai: sem aviso
    expect(avisos(linha({ data_migracao: migradoHa(12) }), { grupoNaTela: 'hoje' })).toEqual(['neutro:conta nova'])
  })
  it('quem saiu da lista com a tela aberta fica desenhado, apagado', () => {
    expect(estadoDaLinha(linha(), HOJE, { grupoNaTela: 'hoje', saiu: true })).toMatchObject({ feita: true, avisos: [{ texto: 'saiu da lista: operou, foi marcado como perdido ou mudou de responsável', tom: 'neutro' }] })
  })
  it('onde foi o contato de fora', () => {
    expect([ondeFoi('lead'), ondeFoi('BTG'), ondeFoi('GENIAL'), ondeFoi('XP'), ondeFoi(null)]).toEqual(['pelo lead', 'no BTG', 'na Genial', 'na XP', ''])
  })
  it('nenhum aviso usa "hoje" para dizer outra coisa que não "já foi chamado hoje", e nenhum fala em "sem resposta"', () => {
    const casos: [LinhaParaChamar, Parameters<typeof estadoDaLinha>[2]][] = [
      [linha(), { grupoNaTela: 'hoje' }], [chamado(1, '2026-11-20', { proximo: HOJE }), { grupoNaTela: 'hoje' }], [chamado(1, HOJE), { grupoNaTela: 'hoje' }],
      [chamado(1, '2026-11-27'), { grupoNaTela: 'chamados' }], [chamado(9, '2026-11-27', { data_migracao: migradoHa(50) }), { grupoNaTela: 'decidir' }],
      [deFora(HOJE, 'GENIAL'), { grupoNaTela: 'hoje' }], [linha({ data_migracao: migradoHa(13) }), { grupoNaTela: 'hoje', porContaNova: true, whatsAbertoAs: '08:00' }],
    ]
    for (const [l, d] of casos) for (const a of estadoDaLinha(l, HOJE, d).avisos) {
      if (/hoje/.test(a.texto)) expect(a.texto).toMatch(/^✓ chamado hoje/)
      expect(a.texto).not.toMatch(/sem resposta|\bfila\b/i)
    }
  })
})

describe('o resultado do contato (S69)', () => {
  // o resultado `r`, informado em `em`, no último contato da rodada (o de id "c1")
  const com = (r: NonNullable<LinhaParaChamar['resultado']>, em: string, p: Partial<LinhaParaChamar> = {}): Partial<LinhaParaChamar> => ({ resultado: r, resultadoEm: em, ultimoId: 'c1', ultimoResultado: r, ...p })
  const avisos = (l: LinhaParaChamar, grupoNaTela: 'hoje' | 'chamados' | 'decidir') => estadoDaLinha(l, HOJE, { grupoNaTela }).avisos.map(a => `${a.acao ?? a.tom}:${a.texto}`)
  it('"sem resposta" não muda nada: a espera é a de sempre, contada do último contato', () => {
    expect(quandoChamar(chamado(1, '2026-11-27', com('sem_resposta', '2026-11-27')), HOJE)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-02', porResultado: null })
    expect(quandoChamar(chamado(1, '2026-11-24', com('sem_resposta', HOJE)), HOJE)).toMatchObject({ grupo: 'hoje', chamarEm: '2026-11-27', porResultado: null })
    expect(quandoChamar(chamado(4, '2026-11-24', com('sem_resposta', '2026-11-24')), HOJE)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-01' })
  })
  it('vai operar 2, dúvida 1, sem margem e prejuízo 10 dias úteis, contados do dia em que o resultado foi informado', () => {
    expect(quandoChamar(chamado(1, '2026-11-27', com('vai_operar', '2026-11-27')), HOJE)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-01', porResultado: 'vai_operar' })
    expect(quandoChamar(chamado(1, '2026-11-27', com('duvida', HOJE)), HOJE)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-01', porResultado: 'duvida' })
    expect(quandoChamar(chamado(1, '2026-11-24', com('sem_margem', '2026-11-24')), HOJE)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-08', porResultado: 'sem_margem' })
    // a espera do resultado já venceu: volta para Chamar hoje (aqui um dia antes do que voltaria sem resultado)
    expect(quandoChamar(chamado(1, '2026-11-25', com('vai_operar', '2026-11-25')), HOJE)).toMatchObject({ grupo: 'hoje', chamarEm: '2026-11-27' })
  })
  it('com contato mais novo que o dia do resultado, vale a data mais distante; contato posterior sem resultado não apaga o resultado', () => {
    const prejuizo = com('prejuizo', '2026-11-17', { ultimoId: 'c2', ultimoResultado: null })   // 17/11 + 10 dias úteis = 01/12
    expect(quandoChamar(chamado(2, '2026-11-24', prejuizo), HOJE)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-01', porResultado: 'prejuizo' })
    expect(quandoChamar(chamado(2, '2026-11-27', prejuizo), HOJE)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-02', porResultado: null })
    // o contato de fora continua só segurando: mais novo que o resultado, entra na mesma conta
    expect(quandoChamar(chamado(1, '2026-11-17', { ...com('prejuizo', '2026-11-17'), foraUltimo: '2026-11-27', foraOnde: 'GENIAL', foraContatos: 1 }), HOJE)).toMatchObject({ deFora: true, chamarEm: '2026-12-02' })
  })
  it('"não quer operar" e "número incorreto" vão para Para decidir, seja qual for a contagem; o retorno combinado continua mandando', () => {
    expect(quandoChamar(chamado(1, '2026-11-27', com('nao_quer', '2026-11-27')), HOJE)).toMatchObject({ grupo: 'decidir', chamarEm: null, porResultado: 'nao_quer' })
    expect(quandoChamar(chamado(2, HOJE, com('numero_incorreto', '2026-11-26', { ultimoId: null, ultimoResultado: null })), HOJE).grupo).toBe('decidir')
    expect(quandoChamar(chamado(1, '2026-11-27', com('nao_quer', '2026-11-27', { proximo: '2026-12-04' })), HOJE)).toMatchObject({ grupo: 'chamados', retorno: '2026-12-04', porResultado: null })
    expect(numerosDaLista([chamado(1, '2026-11-27', com('nao_quer', '2026-11-27')), chamado(1, '2026-11-27')], 'todos', HOJE)).toMatchObject({ chamados: 1, decidir: 1 })
    expect(apoioDoGrupo('decidir', false)).toBe(APOIO_DO_GRUPO.decidir)
    expect(apoioDoGrupo('decidir', true)).toMatch(/não quer operar.*número está incorreto/)
    expect(apoioDoGrupo('decidir', true)).not.toMatch(/sem resposta|\bfila\b|atribuir|trocar/i)
    expect(apoioDoGrupo('decidir', true)).not.toMatch(/Registrar contato|\bPerdido\b/)
    expect(apoioDoGrupo('chamados', true)).toBe(APOIO_DO_GRUPO.chamados)
  })
  it('a linha: o botão do resultado do último contato vem por último e já diz o porquê; o resultado de um contato anterior aparece por extenso', () => {
    expect(avisos(chamado(1, '2026-11-27', { ultimoId: 'c1' }), 'chamados')).toEqual(['neutro:chamar de novo qua 02/12', 'resultado:informar resultado'])
    expect(avisos(chamado(1, '2026-11-24', com('sem_margem', '2026-11-24')), 'chamados')).toEqual(['neutro:chamar de novo ter 08/12', 'resultado:sem margem agora'])
    expect(avisos(chamado(2, '2026-11-25', com('sem_margem', '2026-11-24', { ultimoId: 'c2', ultimoResultado: null })), 'chamados'))
      .toEqual(['neutro:chamar de novo ter 08/12', 'neutro:sem margem agora em 24/11', 'resultado:informar resultado'])
    expect(avisos(chamado(1, '2026-11-27', com('nao_quer', '2026-11-27')), 'decidir')).toEqual(['resultado:não quer operar'])
    // quem está para chamar e já tem contato na rodada também pode ter o resultado informado; sem contato, não há botão
    expect(avisos(chamado(2, '2026-11-24', { ultimoId: 'c2' }), 'hoje')).toEqual(['resultado:informar resultado'])
    expect(avisos(linha(), 'hoje')).toEqual(['neutro:conta nova'])
  })
  it('a linha atualiza na hora: o resultado que vai junto no registro, o informado depois e o tirado', () => {
    // registrado com resultado: passa a valer hoje; o id do contato novo só chega com a lista seguinte
    expect(aposContatoNaLista(chamado(1, '2026-11-24', { ultimoId: 'c1' }), HOJE, 'vai_operar')).toMatchObject({ contatos: 2, ultimoId: null, ultimoResultado: 'vai_operar', resultado: 'vai_operar', resultadoEm: HOJE })
    expect(aposContatoNaLista(chamado(1, '2026-11-24', com('sem_margem', '2026-11-24')), HOJE)).toMatchObject({ ultimoId: null, ultimoResultado: null, resultado: 'sem_margem', resultadoEm: '2026-11-24' })
    // informado depois, na linha que está em Chamar hoje: fica no lugar e diz para onde foi
    const informado = aposResultadoNaLista(chamado(1, HOJE, { ultimoId: 'c1' }), 'nao_quer', HOJE)
    expect(informado).toMatchObject({ resultado: 'nao_quer', resultadoEm: HOJE, ultimoResultado: 'nao_quer', ultimoId: 'c1' })
    expect(avisos(informado, 'hoje')).toEqual(['feito:✓ chamado hoje', 'neutro:agora em Para decidir', 'resultado:não quer operar'])
    expect(aposResultadoNaLista(informado, null, HOJE)).toMatchObject({ resultado: null, resultadoEm: null, ultimoResultado: null })
    expect(aposResultadoNaLista(informado, 'nao_quer', HOJE)).toBe(informado)   // o mesmo de novo não muda o dia
  })
  it('os atalhos de "Chamar de novo": o próximo dia útil, 3 dias úteis e 7 dias corridos caindo em dia útil', () => {
    expect(atalhosDeRetorno(HOJE)).toEqual([{ rotulo: 'amanhã', dia: '2026-12-01' }, { rotulo: 'em 3 dias', dia: '2026-12-03' }, { rotulo: 'em 1 semana', dia: '2026-12-07' }])
    expect(atalhosDeRetorno('2026-11-27').map(a => a.dia)).toEqual(['2026-11-30', '2026-12-02', '2026-12-04'])   // sexta
    expect(atalhosDeRetorno('2026-11-28').map(a => a.dia)).toEqual(['2026-11-30', '2026-12-02', '2026-12-07'])   // sábado
  })
})

describe('a ordem guardada', () => {
  const a = linha({ cliente_id: 'a' }), b = linha({ cliente_id: 'b', data_migracao: migradoHa(8) }), c = chamado(1, '2026-11-27', { cliente_id: 'c' })
  const plano = planoDaLista([a, b, c], HOJE)
  const guardadas = new Map([a, b, c].map(l => [l.cliente_id, l]))
  it('sem nada mudar, a tela é o plano', () => {
    expect(linhasNaTela({ plano, atuais: guardadas }).map(x => [x.linha.cliente_id, x.grupo, x.saiu])).toEqual([['a', 'hoje', false], ['b', 'hoje', false], ['c', 'chamados', false]])
  })
  it('a linha que recebeu contato continua no lugar e no grupo em que estava, com o dado novo', () => {
    const depois = aposContatoNaLista(a, HOJE)
    const tela = linhasNaTela({ plano, atuais: new Map([[depois.cliente_id, depois], ['b', b], ['c', c]]), guardadas })
    expect(tela.map(x => x.linha.cliente_id)).toEqual(['a', 'b', 'c'])
    expect(tela[0]).toMatchObject({ grupo: 'hoje', saiu: false, linha: { contatos: 1, ultimoContato: HOJE } })
    // a ordem de agora já o poria em Já chamados: é o que o "Atualizar a lista" mostra
    expect(planoDaLista([depois, b, c], HOJE).map(i => `${i.grupo}:${i.id}`)).toEqual(['hoje:b', 'chamados:c', 'chamados:a'])
  })
  it('quem saiu da lista do servidor fica desenhado; quem entrou espera o "Atualizar a lista"; quem a pessoa tirou some na hora', () => {
    const novo = linha({ cliente_id: 'novo' })
    const atuais = new Map([['a', a], ['c', c], ['novo', novo]])   // b saiu (operou) e entrou um novo
    const tela = linhasNaTela({ plano, atuais, guardadas })
    expect(tela.map(x => [x.linha.cliente_id, x.saiu])).toEqual([['a', false], ['b', true], ['c', false]])
    expect(linhasNaTela({ plano, atuais, guardadas, tiradas: new Set(['a', 'b']) }).map(x => x.linha.cliente_id)).toEqual(['c'])
    // sem as linhas guardadas (ordem de agora), quem não está na lista não tem o que desenhar
    expect(linhasNaTela({ plano, atuais }).map(x => x.linha.cliente_id)).toEqual(['a', 'c'])
  })
})

describe('os registros da automação', () => {
  const equipe = ['Milena', 'Lucas', 'Aikon']
  it('é registro em nome de outra pessoa quando a nota traz alguém da equipe que não é quem estava logado', () => {
    expect(atendidoPorOutro({ nota: 'WhatsApp (Milena)', criado_por_nome: 'LUCAS GOMES' }, equipe)).toBe('Milena')
    expect(atendidoPorOutro({ nota: 'WhatsApp (milena)', criado_por_nome: 'Lucas' }, equipe)).toBe('Milena')
    expect(atendidoPorOutro({ nota: 'WhatsApp (Milena)', criado_por_nome: 'Milena Souza' }, equipe)).toBeNull()   // ela mesma
    expect(atendidoPorOutro({ nota: 'WhatsApp', criado_por_nome: 'Lucas' }, equipe)).toBeNull()
    expect(atendidoPorOutro({ nota: null, criado_por_nome: 'Lucas' }, equipe)).toBeNull()
    expect(atendidoPorOutro({ nota: 'ligou (não atendeu)', criado_por_nome: 'Lucas' }, equipe)).toBeNull()        // o parêntese não é de ninguém da equipe
  })
  it('o mais recente, de todos ou só da pessoa do filtro; quem ela mesma registrou não conta', () => {
    const contatos = [
      { nota: 'WhatsApp (Milena)', criado_por_nome: 'Lucas', created_at: '2026-11-26T23:43:10+00:00' },
      { nota: 'WhatsApp (Milena)', criado_por_nome: 'Lucas', created_at: '2026-11-26T23:41:00+00:00' },
      { nota: 'WhatsApp (Aikon)', criado_por_nome: 'Lucas', created_at: '2026-11-27T12:00:00+00:00' },
      { nota: null, criado_por_nome: 'Milena', created_at: '2026-11-28T15:00:00+00:00' },
      { nota: 'WhatsApp (Milena)', criado_por_nome: 'Lucas', created_at: null },
    ]
    expect(ultimoRegistroEmLote(contatos, equipe, 'Milena')).toBe('2026-11-26T23:43:10+00:00')
    expect(ultimoRegistroEmLote(contatos, equipe, 'todos')).toBe('2026-11-27T12:00:00+00:00')
    expect(ultimoRegistroEmLote(contatos, equipe, 'sem')).toBe('2026-11-27T12:00:00+00:00')
    expect(ultimoRegistroEmLote(contatos, equipe, 'Karen')).toBeNull()
    expect(ultimoRegistroEmLote([], equipe, 'todos')).toBeNull()
  })
  it('a frase só informa quando o último registro está em dia e vira alerta com 2 a 10 dias úteis sem registro', () => {
    const neutro = (quando: string) => ({ alerta: false, texto: `Último registro da automação: ${quando}. Conversa que ela ainda não gravou, mesmo de dias anteriores, não aparece aqui.` })
    const alerta = (quando: string) => ({ alerta: true, texto: `A automação não registra desde ${quando}: parte de Chamar hoje pode já ter sido chamada por ela.` })
    expect(avisoDaAutomacao({ dia: HOJE, hora: '10:05' }, HOJE)).toEqual(neutro('hoje às 10:05'))
    expect(avisoDaAutomacao({ dia: '2026-11-29', hora: '21:00' }, HOJE)).toEqual(neutro('ontem às 21:00'))          // domingo: só um dia útil depois
    expect(avisoDaAutomacao({ dia: '2026-11-27', hora: '20:50' }, HOJE)).toEqual(neutro('sex 27/11 às 20:50'))      // sexta, lido na segunda: em dia
    expect(avisoDaAutomacao({ dia: '2026-11-26', hora: '20:50' }, HOJE)).toEqual(alerta('qui 26/11 às 20:50'))      // quinta, lido na segunda: 2 dias úteis
    expect(avisoDaAutomacao({ dia: '2026-11-26', hora: '20:50' }, '2026-11-29').alerta).toBe(false)                // o mesmo registro, lido no domingo
    expect(avisoDaAutomacao({ dia: '2026-11-16', hora: '11:22' }, HOJE).alerta).toBe(true)                         // 10 dias úteis
    expect(avisoDaAutomacao({ dia: '2026-11-13', hora: '11:22' }, HOJE)).toEqual(neutro('sex 13/11 às 11:22'))      // 11: ela parou de gravar assim
    expect(avisoDaAutomacao({ dia: 'x', hora: '' }, HOJE).alerta).toBe(false)
  })
})

describe('em queda (S73) na lista de hoje', () => {
  const queda = (p: Partial<LinhaParaChamar> = {}) => linha({ tipo: 'queda', data_migracao: '2024-01-10', ultimo_giro: somarDias(HOJE, -3), dias_sem_giro: 3, ...p })
  it('em Chamar hoje vem depois de quem nunca operou e de quem parou', () => {
    const q = queda({ cliente_id: 'q', nome: 'Q' }), p = parou(12, { cliente_id: 'p', nome: 'P' }), n = linha({ cliente_id: 'n', nome: 'N' })
    expect(planoDaLista([q, p, n], HOJE).map(i => i.id)).toEqual(['n', 'p', 'q'])
    expect(planoDaLista([p, q, n], HOJE).map(i => i.id)).toEqual(['n', 'p', 'q'])
  })
  it('os dias sem operar contam do último giro, e quem está em queda nunca é base antiga', () => {
    expect(diasSemOperar(queda(), HOJE)).toBe(3)
    expect(quandoChamar(queda(), HOJE).grupo).toBe('hoje')
  })
})

describe('a cadência de não resposta (S73)', () => {
  const H = '2026-12-08'   // terça-feira
  // `n` tentativas sem resposta seguidas, a última em `dia` (o contato "c1", com o resultado)
  const cad = (n: number, dia: string, p: Partial<LinhaParaChamar> = {}): Partial<LinhaParaChamar> => ({
    contatos: n, ultimoContato: dia, primeiroContato: somarDias(dia, -7 * (n - 1)), resultado: 'sem_resposta', resultadoEm: dia, ultimoId: 'c1', ultimoResultado: 'sem_resposta',
    semResposta: n, ultimaTentativa: { dia, em: `${dia}T13:14:00+00:00`, resultado: 'sem_resposta' }, ...p,
  })
  const avisos = (l: LinhaParaChamar, hoje: string, grupoNaTela: 'hoje' | 'chamados' | 'decidir') => estadoDaLinha(l, hoje, { grupoNaTela }).avisos.map(a => `${a.acao ?? a.tom}:${a.texto}`)

  it('o dia é o da cadência, contado da última tentativa: vencido ou de hoje, Chamar hoje; futuro, Já chamados', () => {
    // os do BTG com "sem resposta" de ter 01/12: 2ª tentativa, vencida desde sex 04/12
    expect(quandoChamar(linha(cad(1, '2026-12-01')), H)).toMatchObject({ grupo: 'hoje', chamarEm: '2026-12-04', cadencia: 1 })
    expect(quandoChamar(linha(cad(1, '2026-12-01')), '2026-12-03')).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-04' })
    expect(quandoChamar(linha(cad(1, '2026-12-01')), '2026-12-04').grupo).toBe('hoje')
    expect(quandoChamar(linha(cad(2, '2026-12-03')), H)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-10', cadencia: 2 })
    expect(quandoChamar(linha(cad(3, '2026-12-03')), H).chamarEm).toBe('2026-12-17')
    expect(quandoChamar(linha(cad(8, '2026-12-03')), H).chamarEm).toBe('2027-01-21')   // 8ª: 49 dias
    expect(quandoChamar(linha(cad(1, '2026-12-03')), H).chamarEm).toBe('2026-12-07')   // dom 06/12 → seg
    expect(numerosDaLista([linha(cad(1, '2026-12-01')), linha({ ...cad(2, '2026-12-03'), cliente_id: 'b' })], 'todos', H)).toMatchObject({ hoje: 1, chamados: 1 })
    // sem a S73 (a linha chega sem cadência), o "sem resposta" segue a espera de sempre
    expect(quandoChamar(linha(cad(2, '2026-12-03', { semResposta: 0, ultimaTentativa: null })), H)).toMatchObject({ grupo: 'hoje', chamarEm: '2026-12-08', cadencia: 0 })
  })
  it('quem está na cadência não vai para Para decidir pela contagem; o retorno combinado e "não quer operar" continuam mandando', () => {
    // 6 tentativas sem resposta e 60 dias sem operar: sem a cadência seria Para decidir
    expect(quandoChamar(parou(60, cad(6, '2026-12-03')), H)).toMatchObject({ grupo: 'chamados', chamarEm: '2027-01-07', cadencia: 6 })
    expect(quandoChamar(parou(60, cad(6, '2026-12-03', { semResposta: 0, ultimaTentativa: null })), H).grupo).toBe('decidir')
    expect(quandoChamar(linha(cad(2, '2026-12-03', { proximo: '2026-12-15' })), H)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-15', retorno: '2026-12-15', cadencia: 0 })
    expect(quandoChamar(linha(cad(2, '2026-12-03', { proximo: '2026-12-07' })), H)).toMatchObject({ grupo: 'hoje', chamarEm: '2026-12-07', retorno: '2026-12-07', cadencia: 0 })
    expect(quandoChamar(linha(cad(2, '2026-12-03', { resultado: 'nao_quer', ultimoResultado: 'nao_quer' })), H).grupo).toBe('decidir')
  })
  it('contato sem resultado (a automação) ou de fora depois da última tentativa não conta, mas segura o cliente pela espera de sempre', () => {
    // a automação chamou na sex 04/12, o dia da 2ª: continua sendo a 2ª, e volta na qua 09/12 (3 dias úteis)
    const automacao = linha(cad(1, '2026-12-01', { contatos: 2, ultimoContato: '2026-12-04', ultimoId: 'c2', ultimoResultado: null }))
    expect(quandoChamar(automacao, H)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-09', cadencia: 1 })
    expect(quandoChamar(automacao, '2026-12-09')).toMatchObject({ grupo: 'hoje', chamarEm: '2026-12-09', cadencia: 1 })
    // no mesmo dia da tentativa não segura
    expect(quandoChamar(linha(cad(1, '2026-12-01', { contatos: 2 })), H)).toMatchObject({ grupo: 'hoje', chamarEm: '2026-12-04' })
    // a espera que acaba antes do dia da cadência não muda nada
    expect(quandoChamar(linha(cad(3, '2026-12-01', { contatos: 4, ultimoContato: '2026-12-02' })), H)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-15', cadencia: 3 })
    // o contato de fora também só segura
    expect(quandoChamar(linha(cad(1, '2026-12-01', { foraUltimo: '2026-12-07', foraOnde: 'GENIAL', foraContatos: 1 })), H))
      .toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-10', deFora: true, cadencia: 1 })
  })
  it('"Respondeu" sai da cadência: volta em 3 dias úteis (o detalhe, quando informado, tem a espera dele), ou no retorno combinado', () => {
    expect(ESPERA_DO_RESULTADO.respondeu).toBe(3)
    const respondeu = (r: NonNullable<LinhaParaChamar['resultado']>, p: Partial<LinhaParaChamar> = {}) =>
      linha(cad(2, '2026-12-03', { resultado: r, ultimoResultado: r, semResposta: 0, ultimaTentativa: { dia: '2026-12-03', em: null, resultado: r }, ...p }))
    expect(quandoChamar(respondeu('respondeu'), '2026-12-07')).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-08', cadencia: 0 })
    expect(quandoChamar(respondeu('vai_operar'), '2026-12-04')).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-07', porResultado: 'vai_operar' })
    expect(quandoChamar(respondeu('respondeu', { proximo: '2026-12-21' }), H)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-21', retorno: '2026-12-21' })
  })
  it('a linha diz qual tentativa vem; em Chamar hoje, a vencida fica em alerta com o dia', () => {
    expect(avisos(linha(cad(1, '2026-12-01')), H, 'hoje')).toEqual(['alerta:tentativa 2 · venceu sex 04/12', 'resultado:sem resposta'])
    expect(avisos(linha(cad(1, '2026-12-01')), '2026-12-04', 'hoje')).toEqual(['neutro:tentativa 2', 'resultado:sem resposta'])
    expect(avisos(linha(cad(2, '2026-12-03')), H, 'chamados')).toEqual(['neutro:chamar de novo qui 10/12', 'neutro:tentativa 3', 'resultado:sem resposta'])
    // com retorno combinado, a linha fala do retorno e não da tentativa
    expect(avisos(linha(cad(2, '2026-12-03', { proximo: '2026-12-15' })), H, 'chamados')).toEqual(['neutro:retorno combinado: ter 15/12', 'resultado:sem resposta'])
    for (const a of estadoDaLinha(linha(cad(1, '2026-12-01')), H, { grupoNaTela: 'hoje' }).avisos) if (!a.acao) expect(a.texto).not.toMatch(/hoje|sem resposta|\bfila\b/i)
  })
  it('a linha atualiza na hora: "não respondeu" soma uma tentativa e leva ao dia seguinte da cadência; "respondeu" zera; sem resultado só segura', () => {
    const l = linha(cad(1, '2026-12-01'))
    const naoRespondeu = aposContatoNaLista(l, H, 'sem_resposta', '2026-12-08T13:32:00Z')
    expect(naoRespondeu).toMatchObject({ contatos: 2, semResposta: 2, ultimaTentativa: { dia: H, em: '2026-12-08T13:32:00Z', resultado: 'sem_resposta' } })
    expect(quandoChamar(naoRespondeu, H)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-15', cadencia: 2 })
    expect(textoChamarDeNovo(naoRespondeu, H)).toBe('Chamar de novo ter 15/12.')
    const respondeu = aposContatoNaLista(l, H, 'respondeu')
    expect(respondeu).toMatchObject({ semResposta: 0, resultado: 'respondeu', resultadoEm: H })
    expect(quandoChamar(respondeu, H)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-11', cadencia: 0 })
    expect(quandoChamar(aposContatoNaLista(l, H), H)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-11', cadencia: 1 })
    // o resultado informado depois, no contato de hoje, vira a tentativa de hoje
    const semResultado = linha(cad(1, '2026-12-01', { contatos: 2, ultimoContato: H, ultimoId: 'c2', ultimoResultado: null }))
    expect(quandoChamar(aposResultadoNaLista(semResultado, 'sem_resposta', H), H)).toMatchObject({ grupo: 'chamados', chamarEm: '2026-12-15', cadencia: 2 })
  })
})
