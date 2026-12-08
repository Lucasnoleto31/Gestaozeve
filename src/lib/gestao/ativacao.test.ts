import { describe, expect, it } from 'vitest'
import {
  CAMPOS_ATIVADO, CAMPOS_PARA_CHAMAR, CAMPOS_PERDIDO, ONDE_LEAD, RECUSA_FORA_DA_LISTA, abaAtivacao, aposContato, ativacaoPadrao, ativadoNoFiltro, ativadosNoMes,
  comissoesPorGiro, contatosAteOGiro, contatosDaRodada, corteDaRodada, datasPorCliente, decidirTroca, diasParadoDe, eventosDoCliente, filtrarAtivados, giroRefDaMarca, inicioDaRodada,
  filtrarParaChamar, filtrarPerdidos, filtroAtivacao, fraseAtivados, frasePerdidos, girosPorCliente, grupoAtivacao, grupoDoResponsavel, historicoPorCliente,
  hrefAtivacao, marcasValidas, montarAtivados, montarParaChamar, motivoMaisComum, naListaDeAtivacao, nomeNoFiltro, oQueFoi, opcoesDeAtivacao, ordenarParaChamar,
  perdidoValido, primeiroContatoDaRodada, quemConferirNaTroca, relacaoAusente, responsavelNaData, resultadoDaRodada, resumoPorPessoa, situacaoAtivacao, situacaoDaLinha, temContatoHoje,
  textoComissao, textoContatos, textoResponsavel, textoResponsavelNaData, tipoNaLista, ultimoDeFora,
  type ClienteDaAtivacao, type ContatoComResultado, type EventoDeComissao, type LinhaAtivado, type LinhaParaChamar, type LinhaPerdido, type MarcaPerdido, type PeriodoAtivador, type ResponsavelNaData,
} from './ativacao'
import { somarDias } from './meses'
import { contarPorMomento } from './momentoCliente'
import { MOTIVOS_PERDA, MOTIVOS_PERDIDO_CLIENTE, OUTRO_MOTIVO, motivoEntre } from './origens'

const HOJE = '2026-11-23'   // segunda-feira
const NOV = '2026-11-01'

// Um cliente como a clientes_lista devolve. Sem nada: migrou e nunca operou.
const cliente = (p: Partial<ClienteDaAtivacao> = {}): ClienteDaAtivacao => ({
  cliente_id: 'a', nome: 'Cliente A', telefone: null, status: 'Migrado', situacao: 'Nunca girou', risco: null, lotes_media_3m: 0,
  dias_sem_giro: null, data_migracao: '2026-11-03', ultimo_giro: null, ativador: null, ...p,
})
const nunca = (p: Partial<ClienteDaAtivacao> = {}) => cliente(p)
const parou = (ultimoGiro: string, p: Partial<ClienteDaAtivacao> = {}) => cliente({ situacao: 'Ativo', risco: 'parou', lotes_media_3m: 40, ultimo_giro: ultimoGiro, dias_sem_giro: 12, ...p })
const inativo = (ultimoGiro: string, p: Partial<ClienteDaAtivacao> = {}) => cliente({ situacao: 'Inativo', ultimo_giro: ultimoGiro, dias_sem_giro: 143, ...p })
const operando = (ultimoGiro: string, p: Partial<ClienteDaAtivacao> = {}) => cliente({ situacao: 'Ativo', lotes_media_3m: 40, ultimo_giro: ultimoGiro, dias_sem_giro: 0, ...p })

const linha = (p: Partial<LinhaParaChamar> = {}): LinhaParaChamar => ({
  cliente_id: 'a', nome: 'Cliente A', telefone: null, tipo: 'nunca', data_migracao: '2026-11-03', ultimo_giro: null, dias_sem_giro: null, ativador: null, contatos: 0, ultimoContato: null,
  primeiroContato: null, proximo: null, foraUltimo: null, foraOnde: null, foraContatos: 0, resultado: null, resultadoEm: null, ultimoId: null, ultimoResultado: null,
  etapasMarcadas: [], semResposta: 0, ultimaTentativa: null, ...p,
})
const perdido =(p: Partial<LinhaPerdido> = {}): LinhaPerdido => ({
  cliente_id: 'a', nome: 'Cliente A', telefone: null, tipo: 'nunca', data_migracao: '2026-11-03', ultimo_giro: null, dias_sem_giro: null, responsavel: null, contatos: 0, ultimoContato: null,
  motivo: null, marcado_em: '2026-11-20', marcado_por_nome: 'Lucas', ...p,
})
const ativado = (p: Partial<LinhaAtivado> = {}): LinhaAtivado => ({
  cliente_id: 'a', nome: 'Cliente A', telefone: null, dia: '2026-11-10', lotes: 5, tipo: 'primeira', giroAnterior: null, diasParado: null, responsavel: null, contatos: 0, comissao: [],
  diasAteGiro: null, ...p,
})
const vezes = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i))

// Dias úteis de um intervalo: os dias lançados de uma corretora que sobe o relatório todo dia de pregão
const uteis = (de: string, ate: string): string[] => {
  const out: string[] = []
  for (let d = de; d <= ate; d = somarDias(d, 1)) { const s = new Date(d + 'T12:00:00').getDay(); if (s >= 1 && s <= 5) out.push(d) }
  return out
}
const LANCADOS = uteis('2026-09-15', HOJE)

describe('quem entra na lista (R1)', () => {
  it('nunca operou, parou e inativo entram; o resto fica de fora', () => {
    expect(tipoNaLista(nunca())).toBe('nunca')
    expect(tipoNaLista(parou('2026-11-11'))).toBe('parou')
    expect(tipoNaLista(parou('2026-10-20', { situacao: 'Inativo' }))).toBe('parou')   // mês virou e ele ainda não operou nele
    expect(tipoNaLista(inativo('2026-06-19'))).toBe('parou')
    expect(tipoNaLista(operando('2026-11-23'))).toBeNull()
    expect(tipoNaLista(operando('2026-11-23', { risco: 'em queda' }))).toBeNull()      // em queda ainda gira
    expect(tipoNaLista(cliente({ situacao: 'Inativo', lotes_media_3m: 800, ultimo_giro: '2026-10-30' }))).toBeNull()   // começo do mês: segue operando
    expect(tipoNaLista(cliente({ status: 'Em processamento', situacao: 'Em processamento' }))).toBeNull()
    expect(tipoNaLista(cliente({ status: 'Recusou', situacao: 'Recusou' }))).toBeNull()
    expect(naListaDeAtivacao(nunca())).toBe(true)
    expect(naListaDeAtivacao(operando('2026-11-23'))).toBe(false)
  })
  it('os números batem com os cartões de Clientes: nunca = "Nunca operaram"; parou = pararam + "Inativos"', () => {
    const base = [nunca(), nunca(), parou('2026-11-11'), inativo('2026-06-19'), inativo('2026-05-04'), operando('2026-11-23'), operando('2026-11-20', { risco: 'em queda' }), cliente({ situacao: 'Em processamento' })]
    const cartoes = contarPorMomento(base)
    const tipos = base.map(c => tipoNaLista(c))
    expect(tipos.filter(t => t === 'nunca').length).toBe(cartoes.por.nunca)
    expect(tipos.filter(t => t === 'parou').length).toBe(cartoes.pararam + cartoes.por.inativo)
  })
})

describe('situação (R2)', () => {
  it('nunca operou: há quantos dias a conta migrou, contados até hoje', () => {
    expect(situacaoDaLinha(linha({ data_migracao: '2026-11-03' }), HOJE)).toEqual({ texto: 'Nunca operou', apoio: 'migrou há 20 dias' })
    expect(situacaoDaLinha(linha({ data_migracao: '2026-11-22' }), HOJE).apoio).toBe('migrou há 1 dia')
    expect(situacaoDaLinha(linha({ data_migracao: HOJE }), HOJE).apoio).toBe('migrou hoje')
    expect(situacaoDaLinha(linha({ data_migracao: null }), HOJE)).toEqual({ texto: 'Nunca operou', apoio: 'migrado sem data' })
    expect(situacaoDaLinha(linha({ data_migracao: '2023-07-07' }), HOJE).apoio).toBe('migrou há 1.235 dias')
  })
  it('parou: os dias sem giro da tela Clientes e a data do último giro; o inativo usa o mesmo texto, em dias', () => {
    expect(situacaoDaLinha(linha({ tipo: 'parou', ultimo_giro: '2026-11-11', dias_sem_giro: 12 }), HOJE)).toEqual({ texto: 'Parou há 12 dias', apoio: 'último giro 11/11/26' })
    expect(situacaoDaLinha(linha({ tipo: 'parou', ultimo_giro: '2026-07-03', dias_sem_giro: 143 }), HOJE)).toEqual({ texto: 'Parou há 143 dias', apoio: 'último giro 03/07/26' })
    expect(situacaoDaLinha(linha({ tipo: 'parou', ultimo_giro: '2026-11-22', dias_sem_giro: 1 }), HOJE).texto).toBe('Parou há 1 dia')
    expect(situacaoDaLinha(linha({ tipo: 'parou', ultimo_giro: '2026-11-23', dias_sem_giro: 0 }), HOJE).texto).toBe('Parou')
    expect(situacaoDaLinha(linha({ tipo: 'parou', ultimo_giro: null, dias_sem_giro: null }), HOJE)).toEqual({ texto: 'Parou', apoio: '' })
  })
})

describe('contatos da rodada (R3)', () => {
  const datas = ['2026-10-02', '2026-11-05', '2026-11-11', '2026-11-12', '2026-11-20']
  it('nunca operou: valem todos os contatos do cliente na corretora', () => {
    expect(contatosDaRodada('nunca', null, datas)).toEqual({ contatos: 5, ultimoContato: '2026-11-20' })
    expect(contatosDaRodada('nunca', null, [])).toEqual({ contatos: 0, ultimoContato: null })
  })
  it('parou: só os de depois do último giro; o do mesmo dia do giro fica na rodada antiga', () => {
    expect(contatosDaRodada('parou', '2026-11-11', datas)).toEqual({ contatos: 2, ultimoContato: '2026-11-20' })
    expect(contatosDaRodada('parou', '2026-11-20', datas)).toEqual({ contatos: 0, ultimoContato: null })
    expect(contatosDaRodada('parou', '2026-09-30', datas)).toEqual({ contatos: 5, ultimoContato: '2026-11-20' })
  })
  it('a ordem em que as datas chegam não muda a conta', () => {
    expect(contatosDaRodada('parou', '2026-11-11', [...datas].reverse())).toEqual({ contatos: 2, ultimoContato: '2026-11-20' })
  })
  it('junta as datas de contato por cliente, em ordem', () => {
    const m = datasPorCliente([{ cliente_id: 'a', data: '2026-11-20' }, { cliente_id: 'b', data: '2026-11-01' }, { cliente_id: 'a', data: '2026-11-05' }])
    expect(m.get('a')).toEqual(['2026-11-05', '2026-11-20'])
    expect(m.get('b')).toEqual(['2026-11-01'])
    expect(m.get('c')).toBeUndefined()
  })
  it('rodada nova: quem voltou a operar e parou de novo começa com a contagem zerada', () => {
    // 3 contatos na rodada antiga; operou em 18/11 e parou de novo
    expect(contatosDaRodada('parou', '2026-11-18', ['2026-11-05', '2026-11-11', '2026-11-12'])).toEqual({ contatos: 0, ultimoContato: null })
  })
  it('o primeiro contato da rodada segue a mesma regra, olhando para o começo', () => {
    expect(primeiroContatoDaRodada('nunca', null, datas)).toBe('2026-10-02')
    expect(primeiroContatoDaRodada('nunca', null, [...datas].reverse())).toBe('2026-10-02')
    expect(primeiroContatoDaRodada('parou', '2026-11-11', datas)).toBe('2026-11-12')
    expect(primeiroContatoDaRodada('parou', '2026-11-20', datas)).toBeNull()
    expect(primeiroContatoDaRodada('nunca', null, [])).toBeNull()
  })
})

describe('contato feito fora desta lista', () => {
  const fora = [{ data: '2026-10-20', onde: ONDE_LEAD }, { data: '2026-11-12', onde: 'GENIAL' }, { data: '2026-11-19', onde: ONDE_LEAD }]
  it('quem nunca operou: o da outra corretora vale sempre; o do lead, só o de depois do dia da migração', () => {
    expect(ultimoDeFora(linha({ data_migracao: '2026-11-03' }), fora)).toEqual({ data: '2026-11-19', onde: ONDE_LEAD, contatos: 1 })
    expect(ultimoDeFora(linha({ data_migracao: '2026-11-20' }), fora)).toEqual({ data: '2026-11-12', onde: 'GENIAL', contatos: 1 })
    // no dia da migração o contato do lead ainda é a conversa de quem vendeu: não segura a conta nova
    expect(ultimoDeFora(linha({ data_migracao: '2026-11-19' }), fora)).toEqual({ data: '2026-11-12', onde: 'GENIAL', contatos: 1 })
    expect(ultimoDeFora(linha({ data_migracao: '2026-11-18' }), fora)).toEqual({ data: '2026-11-19', onde: ONDE_LEAD, contatos: 1 })
    expect(ultimoDeFora(linha({ data_migracao: null }), fora)).toEqual({ data: '2026-11-19', onde: ONDE_LEAD, contatos: 2 })
    expect(ultimoDeFora(linha({ data_migracao: '2026-11-20' }), [fora[0]])).toBeNull()
    expect(ultimoDeFora(linha(), [])).toBeNull()
  })
  it('quem parou: só o que veio depois do último giro, de qualquer lugar; e o do lead continua valendo só depois da migração', () => {
    expect(ultimoDeFora(linha({ tipo: 'parou', ultimo_giro: '2026-11-11' }), fora)).toEqual({ data: '2026-11-19', onde: ONDE_LEAD, contatos: 1 })
    expect(ultimoDeFora(linha({ tipo: 'parou', ultimo_giro: '2026-11-12' }), [fora[0], fora[1]])).toBeNull()   // o do dia do giro é da rodada antiga
    expect(ultimoDeFora(linha({ tipo: 'parou', ultimo_giro: '2026-11-19' }), fora)).toBeNull()
    // a conta migrou depois do último giro (o giro era de outra conta do cadastro): o contato do lead de antes da migração é a venda
    expect(ultimoDeFora(linha({ tipo: 'parou', ultimo_giro: '2026-10-25', data_migracao: '2026-11-20' }), fora)).toEqual({ data: '2026-11-12', onde: 'GENIAL', contatos: 1 })
  })
  it('no mesmo dia em dois lugares, fica o que veio primeiro na lista; data com hora vale pelo dia', () => {
    expect(ultimoDeFora(linha(), [{ data: '2026-11-19', onde: 'GENIAL' }, { data: '2026-11-19', onde: ONDE_LEAD }])).toEqual({ data: '2026-11-19', onde: 'GENIAL', contatos: 1 })
    expect(ultimoDeFora(linha(), [{ data: '2026-11-19T00:00:00', onde: 'GENIAL' }])).toEqual({ data: '2026-11-19', onde: 'GENIAL', contatos: 1 })
  })
  it('conta quantos contatos da rodada há no mesmo lugar do último', () => {
    const muitos = [...['2026-11-05', '2026-11-09', '2026-11-12', '2026-11-16'].map(data => ({ data, onde: 'BTG' })), { data: '2026-11-10', onde: ONDE_LEAD }, { data: '2026-10-01', onde: 'BTG' }]
    expect(ultimoDeFora(linha(), muitos)).toEqual({ data: '2026-11-16', onde: 'BTG', contatos: 5 })
    // para quem parou em 08/11, só os três de depois
    expect(ultimoDeFora(linha({ tipo: 'parou', ultimo_giro: '2026-11-08' }), muitos)).toEqual({ data: '2026-11-16', onde: 'BTG', contatos: 3 })
  })
})

describe('ordem padrão (R4)', () => {
  it('sem nenhum contato primeiro (a rodada mais antiga na frente, sem data antes de todos); depois, o último contato mais antigo; empate por nome', () => {
    const linhas = [
      linha({ cliente_id: '1', nome: 'Cliente H', contatos: 2, ultimoContato: '2026-11-20' }),
      linha({ cliente_id: '2', nome: 'Cliente G', contatos: 1, ultimoContato: '2026-11-05' }),
      linha({ cliente_id: '3', nome: 'Cliente F', data_migracao: '2026-11-10' }),
      linha({ cliente_id: '4', nome: 'Cliente E', tipo: 'parou', ultimo_giro: '2026-10-01', data_migracao: '2026-01-05' }),   // parou: a rodada começa no último giro
      linha({ cliente_id: '5', nome: 'Cliente D', data_migracao: null }),
      linha({ cliente_id: '6', nome: 'Cliente C', data_migracao: '2026-11-10' }),
      linha({ cliente_id: '7', nome: 'Cliente B', contatos: 4, ultimoContato: '2026-11-05' }),
      linha({ cliente_id: '8', nome: 'Cliente A', data_migracao: '2026-08-01' }),
    ]
    expect(ordenarParaChamar(linhas).map(l => l.nome)).toEqual(['Cliente D', 'Cliente A', 'Cliente E', 'Cliente C', 'Cliente F', 'Cliente B', 'Cliente G', 'Cliente H'])
    // não mexe na lista que recebeu
    expect(linhas[0].nome).toBe('Cliente H')
  })
})

describe('Perdido (R5)', () => {
  it('quem parou: um dia operado depois da marca acaba com ela; se esse lote some, ela volta a valer', () => {
    const marca = { giro_ref: '2026-11-05' }
    expect(perdidoValido(marca, parou('2026-11-05'))).toBe(true)
    // operou em 20/11: sai da lista, conta como ativado e sai de Perdidos
    expect(perdidoValido(marca, operando('2026-11-20'))).toBe(false)
    // parou de novo depois desse giro: volta para a lista numa rodada nova, e a marca antiga não vale
    expect(perdidoValido(marca, parou('2026-11-20'))).toBe(false)
    // a importação de 20/11 foi desfeita: o último giro volta a 05/11 e a marca vale de novo
    expect(perdidoValido(marca, parou('2026-11-05'))).toBe(true)
  })
  it('quem nunca tinha operado: a primeira operação acaba com a marca; desfeita a importação, ela volta', () => {
    const marca = { giro_ref: null }
    expect(perdidoValido(marca, nunca())).toBe(true)
    expect(perdidoValido(marca, operando('2026-11-20'))).toBe(false)
    expect(perdidoValido(marca, parou('2026-11-20'))).toBe(false)   // operou, parou: rodada nova
    expect(perdidoValido(marca, nunca())).toBe(true)                // o lote sumiu
  })
  it('o último giro voltar para um dia anterior mantém a marca (o lote do dia marcado foi substituído)', () => {
    expect(perdidoValido({ giro_ref: '2026-11-05' }, parou('2026-11-03'))).toBe(true)
    expect(perdidoValido({ giro_ref: '2026-11-05' }, nunca())).toBe(true)   // todos os lotes dele sumiram
  })
  it('cliente fora da lista não tem marca valendo, mesmo sem giro novo', () => {
    expect(perdidoValido({ giro_ref: null }, cliente({ status: 'Recusou', situacao: 'Recusou' }))).toBe(false)
    expect(perdidoValido({ giro_ref: '2026-11-05' }, operando('2026-11-05', { risco: 'em queda' }))).toBe(false)
    expect(perdidoValido({ giro_ref: null }, undefined)).toBe(false)   // cadastro removido da corretora
    expect(perdidoValido({ giro_ref: null }, null)).toBe(false)
  })
  it('as marcas que valem, por cliente', () => {
    const marcas = [{ cliente_id: 'a', giro_ref: null }, { cliente_id: 'b', giro_ref: '2026-11-05' }, { cliente_id: 'c', giro_ref: '2026-11-05' }, { cliente_id: 'z', giro_ref: null }]
    const validas = marcasValidas(marcas, [nunca({ cliente_id: 'a' }), parou('2026-11-20', { cliente_id: 'b' }), parou('2026-11-05', { cliente_id: 'c' })])
    expect([...validas.keys()]).toEqual(['a', 'c'])
    expect(validas.get('c')).toBe(marcas[2])
  })
})

describe('a lista da corretora (montarParaChamar)', () => {
  const marca = (p: Partial<MarcaPerdido> & { cliente_id: string }): MarcaPerdido => ({ marcado_em: '2026-11-20', motivo: 'Sem resposta', marcado_por_nome: 'Lucas', responsavel: 'Milena', giro_ref: null, ...p })
  const clientes = [
    nunca({ cliente_id: 'a', nome: 'Cliente A', ativador: ' Milena ' }),
    parou('2026-11-11', { cliente_id: 'b', nome: 'Cliente B', telefone: '(62) 99999-0000' }),
    operando('2026-11-23', { cliente_id: 'c', nome: 'Cliente C' }),
    nunca({ cliente_id: 'd', nome: 'Cliente D', ativador: 'Aikon' }),
    parou('2026-11-12', { cliente_id: 'e', nome: 'Cliente E', ativador: 'Milena' }),
    inativo('2026-06-19', { cliente_id: 'f', nome: 'Cliente F' }),
  ]
  const contatos = datasPorCliente([
    { cliente_id: 'b', data: '2026-11-05' }, { cliente_id: 'b', data: '2026-11-18' }, { cliente_id: 'b', data: '2026-11-20' },
    { cliente_id: 'd', data: '2026-11-19' }, { cliente_id: 'f', data: '2026-11-21' }, { cliente_id: 'c', data: '2026-11-21' },
  ])
  const marcas = [
    marca({ cliente_id: 'd', marcado_em: '2026-11-19' }),
    marca({ cliente_id: 'e', giro_ref: '2026-11-05', responsavel: null, motivo: '  ' }),   // operou em 12/11, depois da marca: não vale mais
    marca({ cliente_id: 'f', giro_ref: '2026-06-19', marcado_em: '2026-11-22', motivo: 'Número incorreto', responsavel: 'Aikon' }),
    marca({ cliente_id: 'c' }),                                                            // já opera: fora da lista
  ]
  const { paraChamar, perdidos } = montarParaChamar(clientes, contatos, marcas)

  it('Para chamar = quem está na lista menos as marcas que valem, na ordem padrão e com os contatos da rodada', () => {
    expect(paraChamar.map(l => l.cliente_id)).toEqual(['a', 'e', 'b'])
    expect(paraChamar[0]).toEqual({
      cliente_id: 'a', nome: 'Cliente A', telefone: null, tipo: 'nunca', data_migracao: '2026-11-03', ultimo_giro: null, dias_sem_giro: null, ativador: 'Milena', contatos: 0, ultimoContato: null,
      primeiroContato: null, proximo: null, foraUltimo: null, foraOnde: null, foraContatos: 0, resultado: null, resultadoEm: null, ultimoId: null, ultimoResultado: null,
      etapasMarcadas: [], semResposta: 0, ultimaTentativa: null,
    })
    // de três contatos, dois são de depois do último giro (11/11)
    expect(paraChamar[2]).toMatchObject({ cliente_id: 'b', tipo: 'parou', telefone: '(62) 99999-0000', ativador: null, contatos: 2, ultimoContato: '2026-11-20', primeiroContato: '2026-11-18' })
  })
  it('o que a lista de hoje lê a mais (retorno combinado e contato de fora) entra na linha sem mexer nos contatos da rodada', () => {
    const extras = {
      // "e" operou em 12/11: o retorno de 10/11 era de uma rodada que já acabou; o de "b" (parou em 11/11) é desta rodada
      retornos: new Map([['a', '2026-11-27'], ['c', '2026-11-27'], ['e', '2026-11-10'], ['b', '2026-11-27']]),
      deFora: new Map([
        ['a', [{ data: '2026-11-01', onde: ONDE_LEAD }, { data: '2026-11-19', onde: ONDE_LEAD }, { data: '2026-11-21', onde: 'GENIAL' }]],
        ['b', [{ data: '2026-11-10', onde: 'GENIAL' }, { data: '2026-11-22', onde: ONDE_LEAD }]],
      ]),
    }
    const comExtras = montarParaChamar(clientes, contatos, marcas, extras)
    expect(comExtras.paraChamar.map(l => l.cliente_id)).toEqual(paraChamar.map(l => l.cliente_id))
    expect(comExtras.paraChamar[0]).toMatchObject({ cliente_id: 'a', contatos: 0, ultimoContato: null, proximo: '2026-11-27', foraUltimo: '2026-11-21', foraOnde: 'GENIAL', foraContatos: 1 })
    expect(comExtras.paraChamar[1]).toMatchObject({ cliente_id: 'e', proximo: null, foraUltimo: null, foraOnde: null, foraContatos: 0 })
    expect(comExtras.paraChamar[2]).toMatchObject({ cliente_id: 'b', contatos: 2, ultimoContato: '2026-11-20', proximo: '2026-11-27', foraUltimo: '2026-11-22', foraOnde: ONDE_LEAD, foraContatos: 1 })
    expect(comExtras.perdidos).toEqual(perdidos)
  })
  it('Perdidos = as marcas que valem, da mais nova para a mais antiga, com motivo, data e quem marcou', () => {
    expect(perdidos.map(l => [l.cliente_id, l.marcado_em, l.motivo, l.responsavel, l.contatos])).toEqual([
      ['f', '2026-11-22', 'Número incorreto', 'Aikon', 1],
      ['d', '2026-11-19', 'Sem resposta', 'Milena', 1],
    ])
    expect(perdidos[0]).toMatchObject({ tipo: 'parou', dias_sem_giro: 143, marcado_por_nome: 'Lucas' })
  })
  it('sem marcas (antes da S63) a lista é a base inteira', () => {
    expect(montarParaChamar(clientes, contatos).paraChamar.map(l => l.cliente_id).sort()).toEqual(['a', 'b', 'd', 'e', 'f'])
    expect(montarParaChamar(clientes, new Map()).perdidos).toEqual([])
  })
  it('os campos que vão para o navegador são todos os da linha', () => {
    expect(Object.keys(paraChamar[0]).sort()).toEqual([...CAMPOS_PARA_CHAMAR].sort())
    expect(Object.keys(perdidos[0]).sort()).toEqual([...CAMPOS_PERDIDO].sort())
  })
  it('o resultado do contato (S69): vale o informado por último na rodada; a linha leva o id e o resultado do último contato', () => {
    const c = (id: string, data: string, resultado: ContatoComResultado['resultado'] = null, resultadoEm: string | null = resultado ? data : null): ContatoComResultado => ({ id, data, resultado, resultadoEm })
    // contato posterior sem resultado não apaga o resultado
    expect(resultadoDaRodada('nunca', null, [c('1', '2026-11-10', 'sem_margem'), c('2', '2026-11-18')]))
      .toEqual({ resultado: 'sem_margem', resultadoEm: '2026-11-10', ultimoId: '2', ultimoResultado: null })
    // informado depois num contato mais antigo: vale o que foi informado por último
    expect(resultadoDaRodada('nunca', null, [c('1', '2026-11-10', 'vai_operar', '2026-11-20'), c('2', '2026-11-18', 'sem_resposta')]))
      .toMatchObject({ resultado: 'vai_operar', resultadoEm: '2026-11-20', ultimoId: '2', ultimoResultado: 'sem_resposta' })
    // quem parou: só os contatos de depois do último giro (a rodada de contatosDaRodada)
    expect(resultadoDaRodada('parou', '2026-11-11', [c('1', '2026-11-11', 'nao_quer'), c('2', '2026-11-12')]))
      .toEqual({ resultado: null, resultadoEm: null, ultimoId: '2', ultimoResultado: null })
    expect(resultadoDaRodada('nunca', null, [])).toEqual({ resultado: null, resultadoEm: null, ultimoId: null, ultimoResultado: null })
    // na lista: "b" parou em 11/11 e tem dois contatos na rodada (18/11 e 20/11); a contagem não muda
    const resultados = new Map([['b', [c('x', '2026-11-05', 'nao_quer'), c('y', '2026-11-18', 'duvida'), c('z', '2026-11-20')]]])
    const b = montarParaChamar(clientes, contatos, marcas, { resultados }).paraChamar[2]
    expect(b).toMatchObject({ cliente_id: 'b', contatos: 2, ultimoContato: '2026-11-20', resultado: 'duvida', resultadoEm: '2026-11-18', ultimoId: 'z', ultimoResultado: null })
  })
})

describe('ativados do mês (R6)', () => {
  const X = 10
  const giro = (...dias: string[]) => dias.map(dia => ({ dia, lotes: 5 }))

  it('primeira operação: o primeiro dia operado da vida; os dias seguintes não são evento', () => {
    expect(eventosDoCliente(giro('2026-11-10', '2026-11-11', '2026-11-12'), null, LANCADOS, X)).toEqual([
      { dia: '2026-11-10', lotes: 5, tipo: 'primeira', giroAnterior: null, diasParado: null },
    ])
  })
  it('volta exatamente X dias depois, com fim de semana no meio: no último dia lançado antes ele estava a 7 dias, não é evento', () => {
    // giro anterior na sexta 06/11, volta na segunda 16/11 (10 dias corridos); o último dia lançado antes é a sexta 13/11
    expect(eventosDoCliente(giro('2026-11-06', '2026-11-16'), '2026-11-05', LANCADOS, X)).toEqual([])
  })
  it('volta quando o último dia lançado antes do giro já está a X dias ou mais do giro anterior', () => {
    // giro anterior na terça 03/11; na sexta 13/11 a tela mostrava "Parou há 10 dias"; operou na segunda 16/11
    expect(eventosDoCliente(giro('2026-11-03', '2026-11-16'), '2026-11-02', LANCADOS, X)).toEqual([
      { dia: '2026-11-16', lotes: 5, tipo: 'volta', giroAnterior: '2026-11-03', diasParado: 13 },
    ])
    // um dia a menos (quarta 04/11): na sexta estava a 9 dias
    expect(eventosDoCliente(giro('2026-11-04', '2026-11-16'), '2026-11-03', LANCADOS, X)).toEqual([])
  })
  it('a parcial do dia não inventa ativado: quem completa X dias no próprio dia em que opera não chegou a entrar na lista', () => {
    // giro anterior na terça 03/11, operou na sexta 13/11; na quinta 12/11 estava a 9 dias
    expect(eventosDoCliente(giro('2026-11-13'), '2026-11-03', LANCADOS, X)).toEqual([])
  })
  it('dois eventos do mesmo cliente no mês: primeira operação, parou e voltou', () => {
    expect(eventosDoCliente(giro('2026-11-02', '2026-11-17'), null, LANCADOS, X)).toEqual([
      { dia: '2026-11-02', lotes: 5, tipo: 'primeira', giroAnterior: null, diasParado: null },
      { dia: '2026-11-17', lotes: 5, tipo: 'volta', giroAnterior: '2026-11-02', diasParado: 15 },
    ])
  })
  it('pregões seguidos não são evento', () => {
    expect(eventosDoCliente(giro('2026-11-12', '2026-11-13', '2026-11-16'), '2026-11-11', LANCADOS, X)).toEqual([])
  })
  it('giro anterior no mês passado', () => {
    // último giro na terça 20/10; em 03/11 estava a 14 dias; voltou na quarta 04/11
    expect(eventosDoCliente(giro('2026-11-04'), '2026-10-20', LANCADOS, X)).toEqual([
      { dia: '2026-11-04', lotes: 5, tipo: 'volta', giroAnterior: '2026-10-20', diasParado: 15 },
    ])
    // último giro na sexta 30/10, voltou na terça 03/11: nunca passou de 3 dias
    expect(eventosDoCliente(giro('2026-11-03'), '2026-10-30', LANCADOS, X)).toEqual([])
  })
  it('sem dia lançado entre o giro anterior e o giro, o cliente não chegou a aparecer como parado', () => {
    expect(eventosDoCliente(giro('2026-11-20'), '2026-10-01', ['2026-10-01', '2026-11-20'], X)).toEqual([])
    expect(eventosDoCliente(giro('2026-11-20'), '2026-10-01', [], X)).toEqual([])
  })
  it('o parâmetro muda o corte; a ordem dos dias e dia repetido não mudam a conta', () => {
    // parado 7 dias no último dia lançado: com X = 7 é volta, com X = 10 não
    expect(eventosDoCliente(giro('2026-11-16'), '2026-11-06', LANCADOS, 7)).toEqual([{ dia: '2026-11-16', lotes: 5, tipo: 'volta', giroAnterior: '2026-11-06', diasParado: 10 }])
    expect(eventosDoCliente(giro('2026-11-16'), '2026-11-06', LANCADOS, 10)).toEqual([])
    const baguncado = [{ dia: '2026-11-17', lotes: 3 }, { dia: '2026-11-02', lotes: 1 }, { dia: '2026-11-17', lotes: 4 }]
    expect(eventosDoCliente(baguncado, null, [...LANCADOS].reverse(), X).map(e => [e.dia, e.lotes, e.tipo])).toEqual([['2026-11-02', 1, 'primeira'], ['2026-11-17', 7, 'volta']])
  })
  it('se a importação é desfeita e o lote some, o evento some junto (nada fica gravado)', () => {
    const com = eventosDoCliente(giro('2026-11-16'), '2026-11-03', LANCADOS, X)
    const sem = eventosDoCliente([], '2026-11-03', LANCADOS.filter(d => d !== '2026-11-16'), X)
    expect(com).toHaveLength(1)
    expect(sem).toEqual([])
  })
  it('soma os lotes do dia em todas as contas do cliente; linha sem cliente ou sem lote não é giro', () => {
    const m = girosPorCliente([
      { cliente_id: 'a', data: '2026-11-10', qtd: 4 }, { cliente_id: 'a', data: '2026-11-10', qtd: 6 }, { cliente_id: 'a', data: '2026-11-03', qtd: 1 },
      { cliente_id: 'b', data: '2026-11-10T00:00:00', qtd: 2 }, { cliente_id: null, data: '2026-11-10', qtd: 9 }, { cliente_id: 'c', data: '2026-11-10', qtd: 0 },
    ])
    expect(m.get('a')).toEqual([{ dia: '2026-11-03', lotes: 1 }, { dia: '2026-11-10', lotes: 10 }])
    expect(m.get('b')).toEqual([{ dia: '2026-11-10', lotes: 2 }])
    expect(m.has('c')).toBe(false)
    expect(m.size).toBe(2)
  })
  it('dia com negócio em ações é giro, com 0 lotes (S66); no mesmo dia dos lotes, soma só os lotes', () => {
    const m = girosPorCliente([
      { cliente_id: 'a', data: '2026-11-10', qtd: 0, bolsa: true },
      { cliente_id: 'b', data: '2026-11-12', qtd: 0, bolsa: true }, { cliente_id: 'b', data: '2026-11-12', qtd: 5 },
      { cliente_id: 'c', data: '2026-11-12', qtd: 0 },
    ])
    expect(m.get('a')).toEqual([{ dia: '2026-11-10', lotes: 0 }])
    expect(m.get('b')).toEqual([{ dia: '2026-11-12', lotes: 5 }])
    expect(m.has('c')).toBe(false)
  })
  it('lê o parâmetro Risco "parou" como a lista de clientes lê: vazio ou inválido vale 10', () => {
    expect(diasParadoDe('10')).toBe(10)
    expect(diasParadoDe('7')).toBe(7)
    expect(diasParadoDe('7,5')).toBe(7.5)
    expect(diasParadoDe('0')).toBe(0)
    expect(diasParadoDe('')).toBe(10)
    expect(diasParadoDe(null)).toBe(10)
    expect(diasParadoDe('abc')).toBe(10)
  })
})

describe('responsável na data (R7)', () => {
  const D = '2026-11-10'
  it('sem histórico, vale o par de hoje: os quatro casos', () => {
    expect(responsavelNaData(D, { ativador: null, ativador_desde: null })).toBeNull()
    expect(responsavelNaData(D, undefined)).toBeNull()
    expect(responsavelNaData(D, { ativador: '  ', ativador_desde: '2026-11-01' })).toBeNull()
    // atribuída pela ficha: está no campo, sem data de entrada
    expect(responsavelNaData(D, { ativador: 'Milena', ativador_desde: null })).toEqual({ nome: 'Milena', semData: true })
    // entrou antes do giro, ou no dia dele (o lote não tem hora; é a regra do motor de comissões)
    expect(responsavelNaData(D, { ativador: 'Milena', ativador_desde: '2026-11-03' })).toEqual({ nome: 'Milena' })
    expect(responsavelNaData(D, { ativador: 'Milena', ativador_desde: D })).toEqual({ nome: 'Milena' })
    // entrou depois do giro: não dá para saber quem estava antes
    expect(responsavelNaData(D, { ativador: 'Milena', ativador_desde: '2026-11-11' })).toEqual({ naoRegistrado: true })
  })
  const historico: Omit<PeriodoAtivador, 'cliente_id'>[] = [
    { ativador: 'Aikon', desde: '2026-11-01T14:00:00.123456+00:00', ate: '2026-11-10T18:30:00.5+00:00' },
    { ativador: 'Milena', desde: '2026-11-10T18:30:00.5+00:00', ate: null },
  ]
  it('com histórico, vale o período que cobre o dia, e não quem está no campo hoje', () => {
    const hoje = { ativador: 'Milena', ativador_desde: '2026-11-10' }
    expect(responsavelNaData('2026-11-05', hoje, historico)).toEqual({ nome: 'Aikon' })
    expect(responsavelNaData('2026-11-01', hoje, historico)).toEqual({ nome: 'Aikon' })
    // no dia da troca vale quem entrou
    expect(responsavelNaData('2026-11-10', hoje, historico)).toEqual({ nome: 'Milena' })
    expect(responsavelNaData('2026-11-20', hoje, historico)).toEqual({ nome: 'Milena' })
    // antes do primeiro registro não dá para saber
    expect(responsavelNaData('2026-10-25', hoje, historico)).toEqual({ naoRegistrado: true })
  })
  it('com histórico, intervalo sem ninguém é "sem responsável", mesmo com alguém no campo hoje', () => {
    const comBuraco = [{ ativador: 'Aikon', desde: '2026-11-01T14:00:00.1+00:00', ate: '2026-11-05T14:00:00.1+00:00' }, { ativador: 'Milena', desde: '2026-11-15T14:00:00.1+00:00', ate: null }]
    expect(responsavelNaData('2026-11-08', { ativador: 'Milena', ativador_desde: '2026-11-15' }, comBuraco)).toBeNull()
    // tirada da campanha: o período fechou e ninguém entrou
    expect(responsavelNaData('2026-11-08', { ativador: null, ativador_desde: null }, [comBuraco[0]])).toBeNull()
  })
  it('período inicial da S64: sem data conhecida continua "sem data de entrada"; com data, vale o dia de Brasília', () => {
    expect(responsavelNaData(D, null, [{ ativador: 'Milena', desde: null, ate: null }])).toEqual({ nome: 'Milena', semData: true })
    // a data de entrada gravada como meia-noite UTC é o próprio dia, não a véspera em Brasília
    const inicial = [{ ativador: 'Milena', desde: '2026-11-10T00:00:00+00:00', ate: null }]
    expect(responsavelNaData('2026-11-10', null, inicial)).toEqual({ nome: 'Milena' })
    expect(responsavelNaData('2026-11-09', null, inicial)).toEqual({ naoRegistrado: true })
    // a mesma meia-noite UTC escrita no fuso de Brasília (21h da véspera), com Z ou sem os minutos do fuso:
    // continua sendo o dia 10, e o giro da véspera não vai para quem entrou depois
    for (const desde of ['2026-11-09T21:00:00-03:00', '2026-11-10T00:00:00Z', '2026-11-10T00:00:00.000000+00', '2026-11-09 21:00:00-0300', '2026-11-10T03:00:00+03:00']) {
      expect(responsavelNaData('2026-11-10', null, [{ ativador: 'Milena', desde, ate: null }])).toEqual({ nome: 'Milena' })
      expect(responsavelNaData('2026-11-09', null, [{ ativador: 'Milena', desde, ate: null }])).toEqual({ naoRegistrado: true })
    }
    // meia-noite de Brasília não é a data sem hora (é 03h UTC): vale o dia de Brasília, o próprio dia 10
    expect(responsavelNaData('2026-11-10', null, [{ ativador: 'Milena', desde: '2026-11-10T00:00:00-03:00', ate: null }])).toEqual({ nome: 'Milena' })
    expect(responsavelNaData('2026-11-09', null, [{ ativador: 'Milena', desde: '2026-11-10T00:00:00-03:00', ate: null }])).toEqual({ naoRegistrado: true })
    // um segundo depois da meia-noite UTC já é hora de verdade: 21h00m01 de Brasília do dia 9
    expect(responsavelNaData('2026-11-09', null, [{ ativador: 'Milena', desde: '2026-11-10T00:00:01+00:00', ate: null }])).toEqual({ nome: 'Milena' })
    // troca feita às 22h30 de Brasília do dia 10 (01h30 UTC do dia 11): vale desde o dia 10
    expect(responsavelNaData('2026-11-10', null, [{ ativador: 'Karen', desde: '2026-11-11T01:30:00.25+00:00', ate: null }])).toEqual({ nome: 'Karen' })
  })
  it('dois períodos cobrindo o dia: o mais recente ganha', () => {
    const dois = [{ ativador: 'Aikon', desde: null, ate: null }, { ativador: 'Milena', desde: '2026-11-03', ate: null }]
    expect(responsavelNaData(D, null, dois)).toEqual({ nome: 'Milena' })
    expect(responsavelNaData('2026-11-02', null, dois)).toEqual({ nome: 'Aikon', semData: true })
  })
  it('separa o histórico por cliente', () => {
    const m = historicoPorCliente([{ cliente_id: 'a', ...historico[0] }, { cliente_id: 'b', ...historico[1] }, { cliente_id: 'a', ...historico[1] }])
    expect(m.get('a')).toHaveLength(2)
    expect(m.get('b')?.[0].ativador).toBe('Milena')
  })
  it('o texto da célula e o grupo do resumo', () => {
    const casos: [ResponsavelNaData, string, string][] = [
      [{ nome: 'Milena' }, 'Milena', 'nome'], [{ nome: 'Milena', semData: true }, 'Milena · sem data de entrada', 'nome'],
      [{ naoRegistrado: true }, 'não registrado', 'nao_registrado'], [null, 'sem responsável', 'sem'],
    ]
    for (const [r, texto, tipo] of casos) {
      expect(textoResponsavelNaData(r)).toBe(texto)
      expect(grupoDoResponsavel(r).tipo).toBe(tipo)
    }
    expect(grupoDoResponsavel({ nome: 'Milena', semData: true }).grupo).toBe('Milena')
  })
})

describe('contatos até o giro (R8)', () => {
  const datas = ['2026-10-02', '2026-11-03', '2026-11-05', '2026-11-16', '2026-11-18']
  it('primeira operação: todos os contatos até o dia do giro, inclusive o do dia', () => {
    expect(contatosAteOGiro({ tipo: 'primeira', dia: '2026-11-16', giroAnterior: null }, datas)).toBe(4)
    expect(contatosAteOGiro({ tipo: 'primeira', dia: '2026-10-01', giroAnterior: null }, datas)).toBe(0)
  })
  it('volta: só os de depois do giro anterior até o dia do giro', () => {
    expect(contatosAteOGiro({ tipo: 'volta', dia: '2026-11-16', giroAnterior: '2026-11-03' }, datas)).toBe(2)
    expect(contatosAteOGiro({ tipo: 'volta', dia: '2026-11-17', giroAnterior: '2026-11-05' }, datas)).toBe(1)
    expect(contatosAteOGiro({ tipo: 'volta', dia: '2026-11-16', giroAnterior: '2026-11-03' }, [])).toBe(0)
  })
})

describe('comissão do evento (R9)', () => {
  const eventos = [
    { pessoa: 'Milena', cliente_id: 'a', tipo: 'ativacao', data: '2026-11-10' },
    { pessoa: 'Aikon', cliente_id: 'a', tipo: 'reativacao', data: '2026-11-10' },
    { pessoa: 'Aikon', cliente_id: 'a', tipo: 'abertura', data: '2026-11-10' },      // abertura não é do giro
    { pessoa: 'Milena', cliente_id: 'a', tipo: 'ativacao', data: '2026-11-10' },     // repetido
    { pessoa: 'Karen', cliente_id: 'a', tipo: 'reativacao', data: '2026-11-17' },    // outro dia
    { pessoa: 'Karen', cliente_id: 'b', tipo: 'ativacao', data: '2026-11-10' },      // outro cliente
  ]
  const m = comissoesPorGiro(eventos)
  it('junta os eventos de ativação e reativação do mesmo cliente no mesmo dia, de qualquer pessoa', () => {
    expect(m.get('a|2026-11-10')).toEqual([{ tipo: 'ativacao', pessoa: 'Milena' }, { tipo: 'reativacao', pessoa: 'Aikon' }])
    expect(m.get('a|2026-11-17')).toEqual([{ tipo: 'reativacao', pessoa: 'Karen' }])
    expect(m.get('b|2026-11-10')).toEqual([{ tipo: 'ativacao', pessoa: 'Karen' }])
    expect(m.get('b|2026-11-17')).toBeUndefined()
  })
  it('o texto da célula: tipo e pessoa, vários com "e", ou "sem evento"', () => {
    expect(textoComissao(m.get('b|2026-11-10')!)).toBe('Ativação · Karen')
    expect(textoComissao(m.get('a|2026-11-17')!)).toBe('Reativação · Karen')
    expect(textoComissao(m.get('a|2026-11-10')!)).toBe('Ativação · Milena e Reativação · Aikon')
    expect(textoComissao([])).toBe('sem evento')
  })
})

describe('a aba Ativados (montarAtivados)', () => {
  const clientes = [
    cliente({ cliente_id: 'a', nome: 'Cliente A', telefone: '(62) 99999-0000' }),
    cliente({ cliente_id: 'b', nome: 'Cliente B' }),
    cliente({ cliente_id: 'c', nome: 'Cliente C', status: 'Em processamento' }),   // conta em abertura que girou: não é ativação
    cliente({ cliente_id: 'd', nome: 'Cliente D' }),                               // gira todo dia: carteira
    cliente({ cliente_id: 'e', nome: 'Cliente E' }),                               // não operou no mês
  ]
  const lotes = [
    { cliente_id: 'a', data: '2026-11-10', qtd: 4 }, { cliente_id: 'a', data: '2026-11-10', qtd: 6 }, { cliente_id: 'a', data: '2026-11-11', qtd: 3 },
    { cliente_id: 'b', data: '2026-11-16', qtd: 20 },
    { cliente_id: 'c', data: '2026-11-10', qtd: 1 },
    ...uteis('2026-11-02', '2026-11-20').map(data => ({ cliente_id: 'd', data, qtd: 50 })),
  ]
  const dados = {
    clientes, giros: girosPorCliente(lotes), diasLancados: LANCADOS, diasParado: 10,
    giroAntes: new Map<string, string | null>([['a', null], ['b', '2026-10-20'], ['c', null], ['d', '2026-10-30'], ['e', '2026-06-19']]),
    vinculos: new Map([['a', { ativador: 'Milena', ativador_desde: '2026-11-03' }], ['b', { ativador: 'Aikon', ativador_desde: '2026-11-18' }]]),
    contatos: datasPorCliente([
      { cliente_id: 'a', data: '2026-11-04' }, { cliente_id: 'a', data: '2026-11-09' }, { cliente_id: 'a', data: '2026-11-12' },
      { cliente_id: 'b', data: '2026-10-19' }, { cliente_id: 'b', data: '2026-11-13' },
    ]),
    comissoes: [{ pessoa: 'Milena', cliente_id: 'a', tipo: 'ativacao', data: '2026-11-10' }],
    inicioDosLotes: '2026-01-02',
  }
  const linhas = montarAtivados(dados)

  it('uma linha por evento, do giro mais novo para o mais antigo, só de cliente migrado', () => {
    expect(linhas.map(l => [l.cliente_id, l.dia, l.tipo])).toEqual([['b', '2026-11-16', 'volta'], ['a', '2026-11-10', 'primeira']])
  })
  it('cada linha leva os lotes do dia, quem era o responsável, os contatos até o giro e a comissão', () => {
    expect(linhas[1]).toEqual({
      cliente_id: 'a', nome: 'Cliente A', telefone: '(62) 99999-0000', dia: '2026-11-10', lotes: 10, tipo: 'primeira', giroAnterior: null, diasParado: null,
      responsavel: { nome: 'Milena' }, contatos: 2, comissao: [{ tipo: 'ativacao', pessoa: 'Milena' }], diasAteGiro: { dias: 7, migracao: '2026-11-03' },
    })
    // Aikon entrou em 18/11, depois do giro de 16/11: não registrado; o contato de antes do giro anterior não conta; sem
    // evento; a volta não tem dias até o giro
    expect(linhas[0]).toMatchObject({ lotes: 20, giroAnterior: '2026-10-20', diasParado: 27, responsavel: { naoRegistrado: true }, contatos: 1, comissao: [], diasAteGiro: null })
    expect(Object.keys(linhas[0]).sort()).toEqual([...CAMPOS_ATIVADO].sort())
  })
  it('com o histórico da S64, o responsável é o do período; o cartão do mês não precisa da comissão nem dos contatos', () => {
    const comHistorico = montarAtivados({ ...dados, comissoes: undefined, contatos: undefined, historico: [
      { cliente_id: 'b', ativador: 'Karen', desde: '2026-11-02T13:00:00.1+00:00', ate: '2026-11-18T13:00:00.1+00:00' },
      { cliente_id: 'b', ativador: 'Aikon', desde: '2026-11-18T13:00:00.1+00:00', ate: null },
    ] })
    expect(comHistorico.map(l => [l.cliente_id, l.responsavel, l.contatos, l.comissao])).toEqual([['b', { nome: 'Karen' }, 0, []], ['a', { nome: 'Milena' }, 0, []]])
  })
  it('desfeita a importação do dia 16, o cliente sai de Ativados', () => {
    const semDia16 = montarAtivados({ ...dados, giros: girosPorCliente(lotes.filter(l => l.data !== '2026-11-16')) })
    expect(semDia16.map(l => l.cliente_id)).toEqual(['a'])
  })
})

describe('resultado por pessoa (R10)', () => {
  it('agrupa por quem era o responsável na data; sem data de entrada conta no nome; a média é de todas as linhas do grupo', () => {
    const com = [{ tipo: 'ativacao' as const, pessoa: 'Milena' }]
    const r = resumoPorPessoa([
      ativado({ responsavel: { nome: 'Milena' }, contatos: 3, comissao: com }),
      ativado({ responsavel: { nome: 'Milena', semData: true }, contatos: 0 }),
      ativado({ responsavel: { nome: 'MILENA' }, contatos: 1, comissao: com }),
      ativado({ responsavel: { nome: 'Aikon' }, contatos: 2 }),
      ativado({ responsavel: null, contatos: 0 }),
      ativado({ responsavel: null, contatos: 1 }),
      ativado({ responsavel: null, contatos: 0 }),
      ativado({ responsavel: null, contatos: 0 }),
      ativado({ responsavel: { naoRegistrado: true }, contatos: 5, comissao: [{ tipo: 'reativacao', pessoa: 'Karen' }] }),
    ])
    const semDias = { medianaDias: null, comDias: 0 }
    expect(r.pessoas).toEqual([
      { grupo: 'Milena', tipo: 'nome', ativados: 3, mediaContatos: 1.3, comEvento: 2, ...semDias },
      { grupo: 'Aikon', tipo: 'nome', ativados: 1, mediaContatos: 2, comEvento: 0, ...semDias },
      { grupo: 'sem responsável', tipo: 'sem', ativados: 4, mediaContatos: 0.3, comEvento: 0, ...semDias },
      { grupo: 'não registrado', tipo: 'nao_registrado', ativados: 1, mediaContatos: 5, comEvento: 1, ...semDias },
    ])
    expect(r.total).toEqual({ ativados: 9, mediaContatos: 1.3, comEvento: 3, ...semDias })
  })
  it('a mediana de dias até o giro conta só as primeiras operações na conta, com 5 ou mais', () => {
    const dias = (n: number, nome = 'Milena') => ativado({ responsavel: { nome }, diasAteGiro: { dias: n, migracao: '2026-11-03' } })
    const r = resumoPorPessoa([
      dias(2), dias(9), dias(4), dias(1), dias(30),
      ativado({ responsavel: { nome: 'Milena' }, diasAteGiro: { motivo: 'operava_antes', migracao: '2026-11-03', data: '2026-10-20' } }),
      ativado({ responsavel: { nome: 'Milena' }, tipo: 'volta', diasAteGiro: null }),
      dias(3, 'Aikon'),
    ])
    expect(r.pessoas.map(p => [p.grupo, p.medianaDias, p.comDias])).toEqual([['Milena', 4, 5], ['Aikon', null, 1]])
    expect(r.total).toMatchObject({ medianaDias: 4, comDias: 6 })
  })
  it('sem ativados não há grupo nem divisão por zero', () => {
    expect(resumoPorPessoa([])).toEqual({ pessoas: [], total: { ativados: 0, mediaContatos: 0, comEvento: 0, medianaDias: null, comDias: 0 } })
  })
})

describe('filtro por responsável pela ativação', () => {
  it('nome, "sem" e "todos"; o nome é comparado sem acento nem caixa, e inteiro', () => {
    expect(nomeNoFiltro('Milena', 'todos')).toBe(true)
    expect(nomeNoFiltro(null, 'todos')).toBe(true)
    expect(nomeNoFiltro(null, 'sem')).toBe(true)
    expect(nomeNoFiltro('  ', 'sem')).toBe(true)
    expect(nomeNoFiltro('Milena', 'sem')).toBe(false)
    expect(nomeNoFiltro('Milena', 'Milena')).toBe(true)
    expect(nomeNoFiltro(' MILENA ', 'Milena')).toBe(true)
    expect(nomeNoFiltro('Milena Souza', 'Milena')).toBe(false)
    expect(nomeNoFiltro('Aikon', 'Milena')).toBe(false)
    expect(nomeNoFiltro(null, 'Milena')).toBe(false)
  })
  it('linhas de Para chamar: por responsável e por situação', () => {
    const linhas = [linha({ cliente_id: '1', ativador: 'Milena' }), linha({ cliente_id: '2', ativador: 'Milena', tipo: 'parou' }), linha({ cliente_id: '3' }), linha({ cliente_id: '4', ativador: 'Aikon', tipo: 'parou' })]
    expect(filtrarParaChamar(linhas, 'Milena').map(l => l.cliente_id)).toEqual(['1', '2'])
    expect(filtrarParaChamar(linhas, 'Milena', 'parou').map(l => l.cliente_id)).toEqual(['2'])
    expect(filtrarParaChamar(linhas, 'sem').map(l => l.cliente_id)).toEqual(['3'])
    expect(filtrarParaChamar(linhas, 'todos', 'nunca').map(l => l.cliente_id)).toEqual(['1', '3'])
    expect(filtrarParaChamar(linhas, 'todos')).toHaveLength(4)
  })
  it('eventos de Ativados: por quem era o responsável na data; "não registrado" só entra em todos', () => {
    const linhas = [
      ativado({ cliente_id: '1', responsavel: { nome: 'Milena' } }), ativado({ cliente_id: '2', responsavel: { nome: 'Milena', semData: true } }),
      ativado({ cliente_id: '3', responsavel: null }), ativado({ cliente_id: '4', responsavel: { naoRegistrado: true } }), ativado({ cliente_id: '5', responsavel: { nome: 'Aikon' } }),
    ]
    expect(filtrarAtivados(linhas, 'Milena').map(l => l.cliente_id)).toEqual(['1', '2'])
    expect(filtrarAtivados(linhas, 'sem').map(l => l.cliente_id)).toEqual(['3'])
    expect(filtrarAtivados(linhas, 'todos')).toHaveLength(5)
    expect(ativadoNoFiltro({ naoRegistrado: true }, 'sem')).toBe(false)
    expect(ativadoNoFiltro({ naoRegistrado: true }, 'Milena')).toBe(false)
    expect(ativadoNoFiltro({ nome: 'sem' }, 'sem')).toBe(false)
  })
  it('marcas de Perdido: pelo responsável de quando foi marcado e, com mês, pelo dia da marca', () => {
    const linhas = [
      perdido({ cliente_id: '1', responsavel: 'Milena', marcado_em: '2026-11-20' }), perdido({ cliente_id: '2', responsavel: 'Milena', marcado_em: '2026-10-28' }),
      perdido({ cliente_id: '3', responsavel: null, marcado_em: '2026-11-02' }), perdido({ cliente_id: '4', responsavel: 'Aikon', marcado_em: '2026-11-21' }),
    ]
    expect(filtrarPerdidos(linhas, 'Milena').map(l => l.cliente_id)).toEqual(['1', '2'])
    expect(filtrarPerdidos(linhas, 'Milena', NOV).map(l => l.cliente_id)).toEqual(['1'])
    expect(filtrarPerdidos(linhas, 'sem', NOV).map(l => l.cliente_id)).toEqual(['3'])
    expect(filtrarPerdidos(linhas, 'todos', '2026-10-01').map(l => l.cliente_id)).toEqual(['2'])
    expect(filtrarPerdidos(linhas, 'todos')).toHaveLength(4)
  })
  it('abre em quem está logado só quando ela tem cliente na lista; senão, em todos', () => {
    const responsaveis = ['Aikon', 'Karen', 'Lucas', 'Milena']
    const linhas = [linha({ ativador: 'Milena' }), linha({ ativador: null }), linha({ ativador: 'aikon' })]
    expect(ativacaoPadrao('MILENA SOUZA', responsaveis, linhas)).toBe('Milena')
    expect(ativacaoPadrao('Aikon', responsaveis, linhas)).toBe('Aikon')
    expect(ativacaoPadrao('Lucas Lopes', responsaveis, linhas)).toBe('todos')      // não tem cliente atribuído
    expect(ativacaoPadrao('Karen', responsaveis, [])).toBe('todos')
    expect(ativacaoPadrao('Fulano de Tal', responsaveis, linhas)).toBe('todos')    // não é responsável
    expect(ativacaoPadrao(null, responsaveis, linhas)).toBe('todos')
  })
  it('as opções do seletor: Todos, os atendentes, quem ainda aparece em algum cliente e Sem responsável', () => {
    expect(opcoesDeAtivacao(['Milena', 'Aikon'], ['Milena', null, 'Karen', ' aikon ', ''])).toEqual([
      { valor: 'todos', label: 'Todos' }, { valor: 'Aikon', label: 'Aikon' }, { valor: 'Karen', label: 'Karen' }, { valor: 'Milena', label: 'Milena' }, { valor: 'sem', label: 'Sem responsável' },
    ])
    expect(opcoesDeAtivacao([]).map(o => o.valor)).toEqual(['todos', 'sem'])
  })
})

describe('o que vem do endereço', () => {
  it('aba, situação e responsável, com os padrões', () => {
    expect(abaAtivacao(undefined)).toBe('chamar')
    expect(abaAtivacao('chamar')).toBe('chamar')
    expect(abaAtivacao('ativados')).toBe('ativados')
    expect(abaAtivacao('perdidos')).toBe('perdidos')
    expect(abaAtivacao('outra')).toBe('chamar')
    expect([abaAtivacao('fila'), abaAtivacao('retornos'), abaAtivacao(undefined, 'fila'), abaAtivacao('chamar', 'fila')]).toEqual(['fila', 'retornos', 'fila', 'chamar'])
    expect(situacaoAtivacao('nunca')).toBe('nunca')
    expect(situacaoAtivacao('parou')).toBe('parou')
    expect(situacaoAtivacao('')).toBe('')
    expect(situacaoAtivacao('Inativo')).toBe('')
    expect(situacaoAtivacao(null)).toBe('')
    expect(filtroAtivacao(undefined, 'Milena')).toBe('Milena')
    expect(filtroAtivacao('', 'todos')).toBe('todos')
    expect(filtroAtivacao(' todos ', 'Milena')).toBe('todos')
    expect(filtroAtivacao('sem', 'Milena')).toBe('sem')
    expect(filtroAtivacao('Aikon', 'Milena')).toBe('Aikon')
  })
  it('o endereço de cada aba leva o responsável; situação e busca só em Para chamar; o mês só em Ativados e Perdidos', () => {
    expect(hrefAtivacao('/btg')).toBe('/btg/ativacao')
    expect(hrefAtivacao('/btg', { ativacao: 'todos' })).toBe('/btg/ativacao?ativacao=todos')
    expect(hrefAtivacao('/btg', { aba: 'chamar', ativacao: 'Milena', situacao: 'parou', busca: ' cliente a ', mes: '2026-10' })).toBe('/btg/ativacao?ativacao=Milena&situacao=parou&busca=cliente+a')
    expect(hrefAtivacao('/genial', { aba: 'ativados', ativacao: 'Milena', situacao: 'parou', busca: 'x', mes: '2026-10-01' })).toBe('/genial/ativacao?ativacao=Milena&mes=2026-10&aba=ativados')
    expect(hrefAtivacao('/genial', { aba: 'perdidos', ativacao: 'sem' })).toBe('/genial/ativacao?ativacao=sem&aba=perdidos')
    expect(hrefAtivacao('/genial', { aba: 'perdidos' })).toBe('/genial/ativacao?aba=perdidos')
  })
  it('S73: com a Fila do dia abrindo primeiro, Para chamar vai com ?aba=chamar e a fila sem a aba; a fila e os retornos não levam filtro da lista nem mês', () => {
    expect(hrefAtivacao('/btg', { padrao: 'fila' })).toBe('/btg/ativacao?aba=chamar')
    expect(hrefAtivacao('/btg', { aba: 'fila', padrao: 'fila' })).toBe('/btg/ativacao')
    expect(hrefAtivacao('/btg', { aba: 'chamar', padrao: null, grupo: 'hoje' })).toBe('/btg/ativacao?grupo=hoje&aba=chamar')
    expect(hrefAtivacao('/btg', { aba: 'fila', ativacao: 'Milena', situacao: 'parou', grupo: 'hoje', mes: '2026-10' })).toBe('/btg/ativacao?ativacao=Milena&aba=fila')
    expect(hrefAtivacao('/btg', { aba: 'retornos', ativacao: 'Milena', mes: '2026-10' })).toBe('/btg/ativacao?ativacao=Milena&aba=retornos')
  })
  it('o grupo da lista de hoje: só em Para chamar, e só os que existem', () => {
    expect(['hoje', 'chamados', 'decidir', 'antiga'].map(grupoAtivacao)).toEqual(['hoje', 'chamados', 'decidir', 'antiga'])
    expect([grupoAtivacao(undefined), grupoAtivacao(''), grupoAtivacao('todos'), grupoAtivacao('Hoje')]).toEqual(['', '', '', ''])
    expect(hrefAtivacao('/btg', { ativacao: 'Milena', grupo: 'hoje' })).toBe('/btg/ativacao?ativacao=Milena&grupo=hoje')
    expect(hrefAtivacao('/btg', { ativacao: 'todos', situacao: 'nunca', busca: 'ana', grupo: 'decidir' })).toBe('/btg/ativacao?ativacao=todos&situacao=nunca&busca=ana&grupo=decidir')
    expect(hrefAtivacao('/btg', { grupo: '' })).toBe('/btg/ativacao')
    expect(hrefAtivacao('/btg', { aba: 'ativados', ativacao: 'Milena', grupo: 'hoje' })).toBe('/btg/ativacao?ativacao=Milena&aba=ativados')
  })
})

describe('textos da linha', () => {
  it('contatos: quantos e o último, "hoje" quando foi hoje, "nenhum" quando não houve', () => {
    expect(textoContatos(linha({ contatos: 3, ultimoContato: '2026-11-20' }), HOJE)).toBe('3 · último 20/11')
    expect(textoContatos(linha({ contatos: 3, ultimoContato: HOJE }), HOJE)).toBe('3 · hoje')
    expect(textoContatos(linha({ contatos: 3, ultimoContato: HOJE }))).toBe('3 · último 23/11')
    expect(textoContatos(linha(), HOJE)).toBe('nenhum')
    // contato de outro ano leva o ano: para quem nunca operou valem todos, e sem o ano o de dezembro passado pareceria recente
    expect(textoContatos(linha({ contatos: 1, ultimoContato: '2025-12-15' }), HOJE)).toBe('1 · último 15/12/25')
    expect(textoContatos(linha({ contatos: 2, ultimoContato: '2026-01-02' }), HOJE)).toBe('2 · último 02/01')
    expect(textoContatos(linha({ contatos: 1234, ultimoContato: '2026-11-20' }), HOJE)).toBe('1.234 · último 20/11')
  })
  it('registrar contato atualiza a linha na hora e avisa se já houve contato hoje', () => {
    const antes = linha({ contatos: 2, ultimoContato: '2026-11-20' })
    expect(temContatoHoje(antes, HOJE)).toBe(false)
    const depois = aposContato(antes, HOJE)
    expect(depois).toMatchObject({ cliente_id: 'a', contatos: 3, ultimoContato: HOJE })
    expect(antes.contatos).toBe(2)
    expect(textoContatos(depois, HOJE)).toBe('3 · hoje')
    expect(temContatoHoje(depois, HOJE)).toBe(true)
    expect(aposContato(linha(), HOJE)).toMatchObject({ contatos: 1, ultimoContato: HOJE })
    expect(temContatoHoje(linha(), HOJE)).toBe(false)
  })
  it('responsável da linha e o que foi o evento', () => {
    expect(textoResponsavel('Milena')).toBe('Milena')
    expect(textoResponsavel(null)).toBe('sem responsável')
    expect(textoResponsavel('  ')).toBe('sem responsável')
    expect(oQueFoi({ tipo: 'primeira', diasParado: null })).toBe('Primeira operação')
    expect(oQueFoi({ tipo: 'volta', diasParado: 13 })).toBe('Voltou depois de 13 dias')
    expect(oQueFoi({ tipo: 'volta', diasParado: 1 })).toBe('Voltou depois de 1 dia')
    expect(oQueFoi({ tipo: 'volta', diasParado: null })).toBe('Voltou a operar')
  })
})

// Os cartões dos grupos e a frase de "Para chamar" são da lista de hoje: os testes deles estão em
// chamarHoje.test.ts. Aqui fica o único cartão que sai dos lotes do mês.
describe('o cartão "Ativados em <mês>" de Para chamar (R11)', () => {
  const ativados = [
    ativado({ responsavel: { nome: 'Milena' } }), ativado({ responsavel: { nome: 'Milena', semData: true }, dia: '2026-11-12' }), ativado({ responsavel: null }),
    ativado({ responsavel: { naoRegistrado: true } }), ativado({ responsavel: { nome: 'Milena' }, dia: '2026-10-30' }),   // o último é de outubro
  ]
  it('segue o filtro de responsável e o mês de referência: conta por quem era o responsável na data do giro', () => {
    expect(ativadosNoMes(ativados, { filtro: 'todos', mes: NOV })).toBe(4)
    expect(ativadosNoMes(ativados, { filtro: 'Milena', mes: NOV })).toBe(2)
    expect(ativadosNoMes(ativados, { filtro: 'sem', mes: NOV })).toBe(1)
    expect(ativadosNoMes(ativados, { filtro: 'Karen', mes: NOV })).toBe(0)
    expect(ativadosNoMes(ativados, { filtro: 'Milena', mes: '2026-10-01' })).toBe(1)
    expect(ativadosNoMes([], { filtro: 'todos', mes: NOV })).toBe(0)
  })
})

describe('frases do topo (R12)', () => {

  const eventos = (primeiras: number, voltas: number, responsavel: ResponsavelNaData = null) =>
    [...vezes(primeiras, () => ativado({ responsavel })), ...vezes(voltas, () => ativado({ responsavel, tipo: 'volta', giroAnterior: '2026-10-20', diasParado: 21 }))]
  it('Ativados: quantos no mês, primeiras operações e voltas', () => {
    expect(fraseAtivados({ linhas: eventos(30, 6), filtro: 'todos', corretora: 'BTG', mes: NOV, hoje: HOJE })).toBe('Em novembro, 36 ativados no BTG: 30 primeiras operações e 6 voltas.')
    expect(fraseAtivados({ linhas: eventos(13, 37), filtro: 'todos', corretora: 'GENIAL', mes: NOV })).toBe('Em novembro, 50 ativados na Genial: 13 primeiras operações e 37 voltas.')
    expect(fraseAtivados({ linhas: eventos(1, 1), filtro: 'todos', corretora: 'BTG', mes: NOV })).toBe('Em novembro, 2 ativados no BTG: 1 primeira operação e 1 volta.')
    expect(fraseAtivados({ linhas: eventos(1, 0), filtro: 'todos', corretora: 'BTG', mes: NOV })).toBe('Em novembro, 1 ativado no BTG: 1 primeira operação e nenhuma volta.')
    expect(fraseAtivados({ linhas: eventos(0, 3), filtro: 'todos', corretora: 'BTG', mes: NOV })).toBe('Em novembro, 3 ativados no BTG: nenhuma primeira operação e 3 voltas.')
    expect(fraseAtivados({ linhas: [], filtro: 'todos', corretora: 'BTG', mes: NOV })).toBe('Em novembro, nenhum ativado no BTG.')
  })
  it('Ativados: com responsável no filtro e mês de outro ano', () => {
    const linhas = [...eventos(12, 2, { nome: 'Milena' }), ...eventos(20, 2), ...eventos(1, 0, { naoRegistrado: true })]
    expect(fraseAtivados({ linhas, filtro: 'Milena', corretora: 'BTG', mes: NOV, hoje: HOJE })).toBe('Em novembro, 14 ativados com Milena no BTG: 12 primeiras operações e 2 voltas.')
    expect(fraseAtivados({ linhas, filtro: 'sem', corretora: 'BTG', mes: NOV, hoje: HOJE })).toBe('Em novembro, 22 ativados sem responsável pela ativação no BTG: 20 primeiras operações e 2 voltas.')
    expect(fraseAtivados({ linhas, filtro: 'Aikon', corretora: 'BTG', mes: NOV, hoje: HOJE })).toBe('Em novembro, nenhum ativado com Aikon no BTG.')
    expect(fraseAtivados({ linhas, filtro: 'todos', corretora: 'BTG', mes: '2025-12-01', hoje: HOJE })).toBe('Em dezembro de 2025, 37 ativados no BTG: 33 primeiras operações e 4 voltas.')
  })

  const marcados = (motivos: (string | null)[], p: Partial<LinhaPerdido> = {}) => motivos.map(motivo => perdido({ motivo, ...p }))
  it('Perdidos: quantos e o motivo mais comum', () => {
    const doze = marcados([...vezes(7, () => 'Sem resposta'), 'sem resposta', 'Número incorreto', 'Número incorreto', 'Sem interesse', null])
    expect(frasePerdidos({ linhas: doze, filtro: 'todos', corretora: 'BTG' })).toBe('12 clientes marcados como perdidos no BTG; motivo mais comum: sem resposta.')
    expect(frasePerdidos({ linhas: marcados(['Número incorreto']), filtro: 'todos', corretora: 'BTG' })).toBe('1 cliente marcado como perdido no BTG; motivo: número incorreto.')
    expect(frasePerdidos({ linhas: marcados([null, '', '  ']), filtro: 'todos', corretora: 'GENIAL' })).toBe('3 clientes marcados como perdidos na Genial.')
    expect(frasePerdidos({ linhas: [], filtro: 'todos', corretora: 'BTG' })).toBe('Nenhum cliente marcado como perdido no BTG.')
  })
  it('Perdidos: com mês, com responsável e motivo em texto livre', () => {
    const linhas = [
      ...marcados(['Bloqueou no WhatsApp', 'Bloqueou no WhatsApp', 'Sem resposta'], { responsavel: 'Milena', marcado_em: '2026-11-20' }),
      ...marcados(['BTG não aceitou a conta'], { responsavel: null, marcado_em: '2026-10-28' }),
    ]
    expect(frasePerdidos({ linhas, filtro: 'todos', corretora: 'BTG', mes: NOV, hoje: HOJE })).toBe('Em novembro, 3 clientes marcados como perdidos no BTG; motivo mais comum: bloqueou no WhatsApp.')
    expect(frasePerdidos({ linhas, filtro: 'Milena', corretora: 'BTG' })).toBe('3 clientes de Milena marcados como perdidos no BTG; motivo mais comum: bloqueou no WhatsApp.')
    expect(frasePerdidos({ linhas, filtro: 'sem', corretora: 'BTG' })).toBe('1 cliente sem responsável pela ativação marcado como perdido no BTG; motivo: BTG não aceitou a conta.')
    expect(frasePerdidos({ linhas, filtro: 'Aikon', corretora: 'BTG', mes: NOV })).toBe('Em novembro, nenhum cliente de Aikon marcado como perdido no BTG.')
    expect(frasePerdidos({ linhas, filtro: 'sem', corretora: 'BTG', mes: NOV })).toBe('Em novembro, nenhum cliente sem responsável pela ativação marcado como perdido no BTG.')
  })
  it('o motivo mais comum: empate vai para a ordem alfabética; sem motivo, nada', () => {
    expect(motivoMaisComum(marcados(['Sem interesse', 'Mesa proprietária']))).toBe('Mesa proprietária')
    expect(motivoMaisComum(marcados(['SEM RESPOSTA', 'Sem resposta', 'Sem interesse']))).toBe('SEM RESPOSTA')
    expect(motivoMaisComum(marcados([null]))).toBeNull()
    expect(motivoMaisComum([])).toBeNull()
  })
})

describe('troca do responsável: a trava da comissão', () => {
  // "Trocar o responsável pela ativação depois que o cliente já girou não pode mudar pra quem foi a comissão."
  const ID = '0b9f6c1e-1111-4222-8333-444455556666'
  const OUTRO = '0b9f6c1e-9999-4222-8333-444455556666'
  const evento = (p: Partial<EventoDeComissao> = {}): EventoDeComissao => ({ pessoa: 'Milena', cliente_id: ID, tipo: 'ativacao', data: '2026-11-09', ...p })
  const pedido = (p: Partial<Parameters<typeof decidirTroca>[0]> = {}) => decidirTroca({ clienteId: ID, naLista: true, atual: 'Milena', novo: 'Aikon', eventosDeQuemSai: [], ...p })
  const LIDAS = ['Aikon', 'Karen', 'Milena']

  it('de quem ler os eventos: quem está no campo, quando o nome gravado vai mudar e o aplicativo lê os eventos dela', () => {
    expect(quemConferirNaTroca('Milena', 'Aikon', LIDAS)).toBe('Milena')
    expect(quemConferirNaTroca(' milena ', 'Aikon', LIDAS)).toBe('Milena')    // a comparação é a do motor: sem acento nem caixa
    // a mesma pessoa com outra grafia: a atribuição regrava a data de entrada do mesmo jeito, então confere
    expect(quemConferirNaTroca('MILENA', 'Milena', LIDAS)).toBe('Milena')
    expect(quemConferirNaTroca('Milena', ' Milena ', LIDAS)).toBeNull()      // o mesmo nome: nada será gravado
    expect(quemConferirNaTroca('Lucas', 'Aikon', LIDAS)).toBeNull()          // não é comissionado nem está no modelo
    expect(quemConferirNaTroca(null, 'Aikon', LIDAS)).toBeNull()             // sem responsável hoje
    expect(quemConferirNaTroca('  ', 'Aikon', LIDAS)).toBeNull()
    expect(quemConferirNaTroca('Milena', 'Aikon', [])).toBeNull()
  })
  it('quem sai já tem ativação deste cliente: a troca é recusada, com o nome e o dia', () => {
    const d = pedido({ eventosDeQuemSai: [evento()] })
    expect(d).toEqual({ acao: 'recusar', motivo: 'Milena já tem ativação deste cliente (09/11/26); trocar agora pode apagar essa comissão. Fale com o Lucas antes.' })
  })
  it('reativação também trava, e a recusa fala do evento mais recente', () => {
    const d = pedido({ eventosDeQuemSai: [evento({ data: '2026-03-02' }), evento({ tipo: 'reativacao', data: '2026-11-09' })] })
    expect(d).toEqual({ acao: 'recusar', motivo: 'Milena já tem reativação deste cliente (09/11/26); trocar agora pode apagar essa comissão. Fale com o Lucas antes.' })
  })
  it('evento só de outro cliente, ou só de abertura, não trava', () => {
    expect(pedido({ eventosDeQuemSai: [evento({ cliente_id: OUTRO })] })).toEqual({ acao: 'trocar' })
    expect(pedido({ eventosDeQuemSai: [evento({ tipo: 'abertura' })] })).toEqual({ acao: 'trocar' })
    // o identificador do cliente é comparado sem diferença de caixa
    expect(pedido({ eventosDeQuemSai: [evento({ cliente_id: ID.toUpperCase() })] }).acao).toBe('recusar')
  })
  it('a mesma pessoa com outra grafia continua travada; o mesmo nome exato não grava nada', () => {
    expect(pedido({ atual: 'MILENA', novo: 'Milena', eventosDeQuemSai: [evento()] }).acao).toBe('recusar')
    expect(pedido({ atual: 'Milena', novo: ' Milena ', eventosDeQuemSai: [evento()] })).toEqual({ acao: 'nada' })
  })
  it('quem sai não tem os eventos lidos pelo aplicativo, ou não há ninguém no campo: troca', () => {
    expect(pedido({ atual: 'Lucas', eventosDeQuemSai: [] })).toEqual({ acao: 'trocar' })
    expect(pedido({ atual: 'Lucas', eventosDeQuemSai: undefined })).toEqual({ acao: 'trocar' })
    expect(pedido({ atual: null })).toEqual({ acao: 'trocar' })
    expect(pedido({ atual: '  ' })).toEqual({ acao: 'trocar' })
  })
  it('cliente fora da lista (operou ou mudou de situação): recusa sempre, até sem ninguém no campo', () => {
    // atribuir no dia em que o cliente já operou daria a quem entra a ativação do giro de hoje
    expect(pedido({ naLista: false, atual: null })).toEqual({ acao: 'recusar', motivo: RECUSA_FORA_DA_LISTA })
    expect(pedido({ naLista: false, atual: 'Lucas' })).toEqual({ acao: 'recusar', motivo: RECUSA_FORA_DA_LISTA })
    expect(pedido({ naLista: false, atual: 'Milena', novo: 'Milena' })).toEqual({ acao: 'recusar', motivo: RECUSA_FORA_DA_LISTA })
  })
  it('esta página não tira ninguém do campo: nome vazio é recusado antes de tudo', () => {
    expect(pedido({ novo: '   ' })).toEqual({ acao: 'recusar', motivo: 'Escolha o responsável pela ativação' })
    expect(pedido({ novo: '', naLista: false }).acao).toBe('recusar')
  })
  it('conta sem data de entrada de cliente que já operou: recusa (o motor não tem evento, mas o nome é o único registro)', () => {
    // posta no campo pela ficha (sem a data): o motor não conta a ativação, então não há evento a achar; trocar
    // faria a aba Ativados dizer "não registrado" e daria a quem entra a ativação se a data for corrigida depois
    expect(pedido({ semDataDeEntrada: true, ultimoGiro: '2026-11-04' })).toEqual({
      acao: 'recusar',
      motivo: 'Milena está neste campo sem data de entrada e o cliente já operou (último giro 04/11/26); trocar agora apaga o registro de quem estava com ele. Fale com o Lucas antes.',
    })
    // a data pode vir com hora
    expect(pedido({ semDataDeEntrada: true, ultimoGiro: '2026-11-04T00:00:00' }).acao).toBe('recusar')
  })
  it('sem data de entrada, mas o cliente nunca operou: troca (não há giro nenhum a registrar)', () => {
    expect(pedido({ semDataDeEntrada: true, ultimoGiro: null })).toEqual({ acao: 'trocar' })
    expect(pedido({ semDataDeEntrada: true })).toEqual({ acao: 'trocar' })
  })
  it('com data de entrada e sem evento, o cliente que já operou troca; com evento, vale a recusa do evento', () => {
    expect(pedido({ semDataDeEntrada: false, ultimoGiro: '2026-11-04' })).toEqual({ acao: 'trocar' })
    expect(pedido({ semDataDeEntrada: true, ultimoGiro: '2026-11-09', eventosDeQuemSai: [evento()] }))
      .toEqual({ acao: 'recusar', motivo: 'Milena já tem ativação deste cliente (09/11/26); trocar agora pode apagar essa comissão. Fale com o Lucas antes.' })
  })
  it('sem data de entrada não muda as outras respostas: mesmo nome, fora da lista e campo vazio', () => {
    expect(pedido({ novo: 'Milena', semDataDeEntrada: true, ultimoGiro: '2026-11-04' })).toEqual({ acao: 'nada' })
    expect(pedido({ naLista: false, semDataDeEntrada: true, ultimoGiro: '2026-11-04' })).toEqual({ acao: 'recusar', motivo: RECUSA_FORA_DA_LISTA })
    expect(pedido({ atual: null, semDataDeEntrada: true, ultimoGiro: '2026-11-04' })).toEqual({ acao: 'trocar' })
  })
})

describe('tabela que ainda não existe (S63 e S64 antes de rodar)', () => {
  it('só o erro de tabela ausente é tolerado: pelo código ou pelo texto que sobrou dele', () => {
    expect(relacaoAusente({ code: 'PGRST205', message: "Could not find the table 'public.ativacao_perdidos' in the schema cache" })).toBe(true)
    expect(relacaoAusente({ code: '42P01', message: 'relation "public.ativacao_perdidos" does not exist' })).toBe(true)
    // a leitura paginada lança só o texto, com o nome da tabela na frente
    expect(relacaoAusente({ message: "ativacao_perdidos: Could not find the table 'public.ativacao_perdidos' in the schema cache" })).toBe(true)
    expect(relacaoAusente({ message: 'ativador_historico: relation "public.ativador_historico" does not exist' })).toBe(true)
  })
  it('coluna que falta e qualquer outro erro não são "tabela ausente": têm de aparecer', () => {
    expect(relacaoAusente({ code: '42703', message: 'column ativacao_perdidos.giro_ref does not exist' })).toBe(false)
    expect(relacaoAusente({ message: 'ativacao_perdidos: column ativacao_perdidos.giro_ref does not exist' })).toBe(false)
    expect(relacaoAusente({ message: 'column "giro_ref" of relation "ativacao_perdidos" does not exist' })).toBe(false)
    expect(relacaoAusente({ code: '42501', message: 'permission denied for table ativacao_perdidos' })).toBe(false)
    expect(relacaoAusente({ code: 'PGRST202', message: 'Could not find the function public.comissao_eventos in the schema cache' })).toBe(false)
    expect(relacaoAusente(null)).toBe(false)
    expect(relacaoAusente(undefined)).toBe(false)
  })
})

describe('motivo do Perdido de cliente', () => {
  it('a lista é a do cliente, não a do lead: quem parou de operar é justamente quem está na lista para chamar', () => {
    expect([...MOTIVOS_PERDIDO_CLIENTE]).toEqual(['Sem resposta', 'Número incorreto', 'Bloqueou no WhatsApp', 'Sem interesse', 'Mesa proprietária'])
    expect(MOTIVOS_PERDIDO_CLIENTE.some(m => /parou/i.test(m))).toBe(false)
  })
  it('acha o motivo na lista recebida, sem acento nem caixa; o que não está nela é "Outro" com o texto', () => {
    expect(motivoEntre('Sem resposta', MOTIVOS_PERDIDO_CLIENTE)).toEqual({ escolha: 'Sem resposta', texto: '' })
    expect(motivoEntre(' numero incorreto ', MOTIVOS_PERDIDO_CLIENTE)).toEqual({ escolha: 'Número incorreto', texto: '' })
    expect(motivoEntre('Viajou e volta em janeiro', MOTIVOS_PERDIDO_CLIENTE)).toEqual({ escolha: OUTRO_MOTIVO, texto: 'Viajou e volta em janeiro' })
    expect(motivoEntre('', MOTIVOS_PERDIDO_CLIENTE)).toEqual({ escolha: '', texto: '' })
    expect(motivoEntre(null, MOTIVOS_PERDIDO_CLIENTE)).toEqual({ escolha: '', texto: '' })
    // a lista manda: um motivo que só existe na lista de leads é texto livre aqui
    const soDeLead = MOTIVOS_PERDA.find(m => !MOTIVOS_PERDIDO_CLIENTE.some(c => c === m))
    expect(soDeLead).toBeDefined()
    expect(motivoEntre(soDeLead, MOTIVOS_PERDIDO_CLIENTE)).toEqual({ escolha: OUTRO_MOTIVO, texto: soDeLead })
    expect(motivoEntre('Bloqueou no WhatsApp', ['Sem resposta'])).toEqual({ escolha: OUTRO_MOTIVO, texto: 'Bloqueou no WhatsApp' })
  })
})

describe('em queda (S73)', () => {
  const queda = (ultimoGiro: string, p: Partial<ClienteDaAtivacao> = {}) => operando(ultimoGiro, { risco: 'em queda', dias_sem_giro: 3, ...p })
  it('com a S73, quem está em queda entra na lista; sem ela, fica de fora como antes', () => {
    expect(tipoNaLista(queda('2026-11-20'), true)).toBe('queda')
    expect(tipoNaLista(queda('2026-11-20'))).toBeNull()
    expect(naListaDeAtivacao(queda('2026-11-20'), true)).toBe(true)
    expect(naListaDeAtivacao(queda('2026-11-20'))).toBe(false)
    expect(tipoNaLista(parou('2026-11-11'), true)).toBe('parou')
    expect(tipoNaLista(inativo('2026-06-19'), true)).toBe('parou')
    expect(tipoNaLista(operando('2026-11-23'), true)).toBeNull()
  })
  it('os números batem com o cartão Em risco de Clientes: em queda = "em queda"', () => {
    const base = [nunca(), parou('2026-11-11'), queda('2026-11-20'), queda('2026-11-21'), operando('2026-11-23')]
    const tipos = base.map(c => tipoNaLista(c, true))
    expect(tipos.filter(t => t === 'queda').length).toBe(contarPorMomento(base).emQueda)
    expect(tipos.filter(t => t === 'parou').length).toBe(contarPorMomento(base).pararam)
  })
  it('a rodada de quem está em queda é o mês: valem os contatos desde o dia 1º, e o giro não fecha a rodada', () => {
    expect(corteDaRodada('queda', '2026-11-20', NOV)).toBe('2026-10-31')
    expect(corteDaRodada('queda', '2026-11-20', '2026-11')).toBe('2026-10-31')   // o mês sem o dia
    expect(corteDaRodada('queda', '2026-11-20')).toBeNull()
    expect(corteDaRodada('parou', '2026-11-11', NOV)).toBe('2026-11-11')
    expect(corteDaRodada('nunca', null, NOV)).toBeNull()
    const datas = ['2026-10-28', '2026-11-03', '2026-11-18', '2026-11-21']   // operou em 20/11
    expect(contatosDaRodada('queda', '2026-11-20', datas, NOV)).toEqual({ contatos: 3, ultimoContato: '2026-11-21' })
    expect(primeiroContatoDaRodada('queda', '2026-11-20', datas, NOV)).toBe('2026-11-03')
    expect(inicioDaRodada({ tipo: 'queda', data_migracao: '2025-01-10', ultimo_giro: '2026-11-20' }, NOV)).toBe(NOV)
    const contatos: ContatoComResultado[] = [
      { id: 'x', data: '2026-10-30', resultado: 'vai_operar', resultadoEm: '2026-10-30' },
      { id: 'y', data: '2026-11-18', resultado: 'sem_resposta', resultadoEm: '2026-11-18' },
    ]
    expect(resultadoDaRodada('queda', '2026-11-20', contatos, NOV)).toMatchObject({ resultado: 'sem_resposta', ultimoId: 'y' })
    expect(ultimoDeFora({ tipo: 'queda', data_migracao: null, ultimo_giro: '2026-11-20' }, [{ data: '2026-10-29', onde: 'GENIAL' }, { data: '2026-11-04', onde: 'GENIAL' }], NOV))
      .toEqual({ data: '2026-11-04', onde: 'GENIAL', contatos: 1 })
  })
  it('o Perdido de quem está em queda vale o mês inteiro e cai quando ele opera no mês seguinte', () => {
    expect(giroRefDaMarca('queda', '2026-11-20', HOJE)).toBe('2026-11-30')
    expect(giroRefDaMarca('queda', '2026-12-30', '2026-12-31')).toBe('2026-12-31')
    expect(giroRefDaMarca('queda', '2027-02-10', '2027-02-11')).toBe('2027-02-28')
    expect(giroRefDaMarca('parou', '2026-11-11', HOJE)).toBe('2026-11-11')
    expect(giroRefDaMarca('nunca', null, HOJE)).toBeNull()
    const marca = { giro_ref: '2026-11-30' }
    expect(perdidoValido(marca, queda('2026-11-27'), true)).toBe(true)     // continua operando no mês
    expect(perdidoValido(marca, queda('2026-12-02'), true)).toBe(false)    // operou em dezembro: rodada nova
    expect(perdidoValido(marca, parou('2026-11-27'), true)).toBe(true)     // parou depois de marcado: continua perdido
    expect(perdidoValido(marca, queda('2026-11-27'))).toBe(false)          // sem a S73 ele nem está na lista
  })
  it('na lista: entra com o tipo, os contatos do mês e só o retorno combinado do mês', () => {
    const clientes = [queda('2026-11-20', { cliente_id: 'q', nome: 'Cliente Q', ativador: 'Milena' }), nunca({ cliente_id: 'a' })]
    const datas = new Map([['q', ['2026-10-29', '2026-11-05']]])
    const extras = { retornos: new Map([['q', '2026-10-31']]), comQueda: true, mes: NOV }
    const { paraChamar } = montarParaChamar(clientes, datas, [], extras)
    expect(paraChamar.find(l => l.cliente_id === 'q')).toMatchObject({ tipo: 'queda', contatos: 1, ultimoContato: '2026-11-05', primeiroContato: '2026-11-05', proximo: null })
    expect(montarParaChamar(clientes, datas, [], { mes: NOV }).paraChamar.map(l => l.cliente_id)).toEqual(['a'])
    const marca: MarcaPerdido = { cliente_id: 'q', marcado_em: '2026-11-21', motivo: 'Sem interesse', marcado_por_nome: 'Milena', responsavel: 'Milena', giro_ref: '2026-11-30' }
    const r = montarParaChamar(clientes, datas, [marca], extras)
    expect(r.paraChamar.map(l => l.cliente_id)).toEqual(['a'])
    expect(r.perdidos.map(l => l.cliente_id)).toEqual(['q'])
  })
  it('situação: "Em queda" com o último giro', () => {
    expect(situacaoDaLinha(linha({ tipo: 'queda', ultimo_giro: '2026-11-20', dias_sem_giro: 3 }), HOJE)).toEqual({ texto: 'Em queda', apoio: 'último giro 20/11/26' })
  })
})
