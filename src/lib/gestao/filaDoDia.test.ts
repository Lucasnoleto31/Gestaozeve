import { describe, expect, it } from 'vitest'
import type { LinhaParaChamar } from './ativacao'
import { aposContatoNaLista } from './chamarHoje'
import {
  CANDIDATOS_DA_FILA, abaQueAbre, agendaDeRetornos, candidatosDaFila, chaveDaPessoa, estadoNaFila, grauDeCriticidade, lerFilaGravada, resultadoNaFila, temFiltroNoEndereco,
  textoDaTentativa, textoDeQuemSaiu, textoDoFeito, textoDoPerdido, type Criticidade,
} from './filaDoDia'
import { somarDias } from './meses'
import type { ResultadoDoContato } from './origens'

const HOJE = '2026-12-08'   // terça-feira

// Uma linha de Para chamar da Milena. Sem nada: conta nova (migrou dom 06/12), sem contato.
const linha = (p: Partial<LinhaParaChamar> = {}): LinhaParaChamar => ({
  cliente_id: 'a', nome: 'A', telefone: null, tipo: 'nunca', data_migracao: '2026-12-06', ultimo_giro: null, dias_sem_giro: null, ativador: 'Milena',
  contatos: 0, ultimoContato: null, primeiroContato: null, proximo: null, foraUltimo: null, foraOnde: null, foraContatos: 0,
  resultado: null, resultadoEm: null, ultimoId: null, ultimoResultado: null, etapasMarcadas: [], semResposta: 0, ultimaTentativa: null, ...p,
})
// a última tentativa (contato com resultado) em `dia`, às 10:14 de Brasília; `n` = tentativas sem resposta seguidas
const tentou = (r: ResultadoDoContato, dia: string, n = r === 'sem_resposta' ? 1 : 0): Partial<LinhaParaChamar> => ({
  contatos: Math.max(1, n), ultimoContato: dia, primeiroContato: dia, resultado: r, resultadoEm: dia, ultimoId: 'c', ultimoResultado: r,
  semResposta: n, ultimaTentativa: { dia, em: `${dia}T13:14:00.000Z`, resultado: r },
})
const parou = (id: string, dias: number, p: Partial<LinhaParaChamar> = {}) =>
  linha({ cliente_id: id, nome: id.toUpperCase(), tipo: 'parou', data_migracao: '2025-03-02', ultimo_giro: somarDias(HOJE, -dias), dias_sem_giro: dias, ...p })

// os retornos: r1 não respondeu ter 01/12 (a 2ª venceu sex 04/12); r2 tem retorno combinado seg 07/12 (conta nova);
// r3 respondeu qua 02/12 (volta seg 07/12; parou)
const r1 = linha({ cliente_id: 'r1', nome: 'R1', data_migracao: '2026-11-20', ...tentou('sem_resposta', '2026-12-01') })
const r2 = linha({ cliente_id: 'r2', nome: 'R2', data_migracao: '2026-12-01', contatos: 1, ultimoContato: '2026-12-03', primeiroContato: '2026-12-03', proximo: '2026-12-07' })
const r3 = parou('r3', 30, tentou('respondeu', '2026-12-02'))
// fora da fila: c espera a 3ª (qui 10/12), a1 é da base antiga, d1 não quer operar
const c = linha({ cliente_id: 'c', nome: 'C', data_migracao: '2026-11-20', ...tentou('sem_resposta', '2026-12-03', 2) })
const a1 = linha({ cliente_id: 'a1', nome: 'A1', data_migracao: somarDias(HOJE, -70) })
const d1 = linha({ cliente_id: 'd1', nome: 'D1', data_migracao: '2026-11-20', ...tentou('nao_quer', '2026-12-03') })
// os novos: duas contas novas, três que pararam ou estão em queda, uma que nunca operou há 40 dias, um inativo
const n1 = linha({ cliente_id: 'n1', nome: 'N1', data_migracao: '2026-12-06' })
const n2 = linha({ cliente_id: 'n2', nome: 'N2', data_migracao: '2026-12-01' })
const p1 = parou('p1', 12)
const p2 = parou('p2', 20)
const q1 = linha({ cliente_id: 'q1', nome: 'Q1', tipo: 'queda', data_migracao: '2024-01-10', ultimo_giro: somarDias(HOJE, -3), dias_sem_giro: 3 })
const v1 = linha({ cliente_id: 'v1', nome: 'V1', data_migracao: somarDias(HOJE, -40) })
const i1 = parou('i1', 85)
const CRIT = new Map<string, Criticidade>([
  ['p1', { media3m: 30, inativo: false }], ['p2', { media3m: 80, inativo: false }], ['q1', { media3m: 50, inativo: false }],
  ['i1', { media3m: 0, inativo: true }], ['r3', { media3m: 10, inativo: false }],
])
const TODOS = [n2, p1, i1, c, r3, a1, q1, d1, v1, r2, n1, p2, r1]

describe('os candidatos da fila do dia', () => {
  it('só quem está em Chamar hoje; retornos primeiro, o mais atrasado na frente; depois os novos do mais crítico para o menos', () => {
    const ids = candidatosDaFila(TODOS, CRIT, HOJE).map(x => x.cliente_id)
    expect(ids).toEqual(['r1', 'r2', 'r3', 'n1', 'n2', 'p2', 'q1', 'p1', 'v1', 'i1'])
    expect(candidatosDaFila([...TODOS].reverse(), CRIT, HOJE).map(x => x.cliente_id)).toEqual(ids)
  })
  it('cada candidato leva o motivo, a próxima tentativa e o dia em que devia ser chamado', () => {
    const [x1, x2, x3, x4] = candidatosDaFila(TODOS, CRIT, HOJE)
    expect(x1).toEqual({ cliente_id: 'r1', motivo: 'retorno', tentativa: 2, chamar_em: '2026-12-04' })
    expect(x2).toEqual({ cliente_id: 'r2', motivo: 'retorno', tentativa: 1, chamar_em: '2026-12-07' })
    expect(x3).toEqual({ cliente_id: 'r3', motivo: 'retorno', tentativa: 1, chamar_em: '2026-12-07' })
    expect(x4).toEqual({ cliente_id: 'n1', motivo: 'novo', tentativa: 1, chamar_em: null })
  })
  it('o contato sem resultado (a automação) não faz do cliente um retorno: ele entra como novo, pela criticidade', () => {
    const automacao = linha({ cliente_id: 'au', nome: 'AU', data_migracao: '2026-11-20', contatos: 1, ultimoContato: '2026-12-02', primeiroContato: '2026-12-02' })
    expect(candidatosDaFila([automacao, n1], CRIT, HOJE)).toEqual([
      { cliente_id: 'n1', motivo: 'novo', tentativa: 1, chamar_em: null },
      { cliente_id: 'au', motivo: 'novo', tentativa: 1, chamar_em: '2026-12-07' },
    ])
  })
  it('vão para o banco até 60 candidatos (ele leva os 10 primeiros que não estão na fila de outra pessoa)', () => {
    const muitas = Array.from({ length: 70 }, (_, i) => linha({ cliente_id: `x${i}`, nome: `X${String(i).padStart(2, '0')}` }))
    expect(candidatosDaFila(muitas, CRIT, HOJE)).toHaveLength(CANDIDATOS_DA_FILA)
    expect(candidatosDaFila(muitas, CRIT, HOJE, 10).map(x => x.cliente_id)).toEqual(['x0', 'x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7', 'x8', 'x9'])
    expect(candidatosDaFila([], CRIT, HOJE)).toEqual([])
  })
  it('o grau de criticidade: conta nova até 14 dias, parou ou em queda, nunca operou há mais tempo, inativo', () => {
    expect(grauDeCriticidade({ tipo: 'nunca', data_migracao: somarDias(HOJE, -14) }, false, HOJE)).toBe(0)
    expect(grauDeCriticidade({ tipo: 'nunca', data_migracao: somarDias(HOJE, -15) }, false, HOJE)).toBe(2)
    expect(grauDeCriticidade({ tipo: 'nunca', data_migracao: null }, false, HOJE)).toBe(2)
    expect(grauDeCriticidade({ tipo: 'parou', data_migracao: null }, false, HOJE)).toBe(1)
    expect(grauDeCriticidade({ tipo: 'queda', data_migracao: null }, true, HOJE)).toBe(1)
    expect(grauDeCriticidade({ tipo: 'parou', data_migracao: null }, true, HOJE)).toBe(3)
  })
  it('a pessoa da fila no banco é o nome do filtro sem acento nem espaço sobrando', () => {
    expect(chaveDaPessoa(' Mílena  Souza ')).toBe(chaveDaPessoa('milena souza'))
  })
})

describe('a aba que abre sem ?aba= no endereço', () => {
  it('a Fila do dia só para quem entra com o próprio login (filtro numa pessoa, nada no endereço) e com a S73', () => {
    expect(abaQueAbre({ comS73: true, filtro: 'Milena', filtroNoEndereco: false })).toBe('fila')
    expect(abaQueAbre({ comS73: false, filtro: 'Milena', filtroNoEndereco: false })).toBe('chamar')
    expect(abaQueAbre({ comS73: true, filtro: 'todos', filtroNoEndereco: false })).toBe('chamar')
    expect(abaQueAbre({ comS73: true, filtro: 'sem', filtroNoEndereco: false })).toBe('chamar')
    expect(abaQueAbre({ comS73: true, filtro: 'Milena', filtroNoEndereco: true })).toBe('chamar')
  })
  it('qualquer filtro da lista no endereço conta (a automação abre a página assim)', () => {
    expect(temFiltroNoEndereco({})).toBe(false)
    expect(temFiltroNoEndereco({ ativacao: ' ', busca: '' })).toBe(false)
    for (const k of ['ativacao', 'situacao', 'busca', 'grupo', 'etapa'] as const) expect(temFiltroNoEndereco({ [k]: 'x' })).toBe(true)
  })
})

describe('a fila gravada (montar_fila_do_dia)', () => {
  it('lê a resposta do banco na ordem das posições', () => {
    const f = lerFilaGravada({
      dia: '2026-12-08', nome: 'Milena', montada_em: '2026-12-08T11:12:00+00:00', montada_por_nome: 'Milena',
      itens: [{ posicao: 2, cliente_id: 'n1', motivo: 'novo', tentativa: 1, chamar_em: null }, { posicao: 1, cliente_id: 'r1', motivo: 'retorno', tentativa: 2, chamar_em: '2026-12-04' }],
    })
    expect(f).toEqual({
      dia: '2026-12-08', nome: 'Milena', montadaEm: '2026-12-08T11:12:00+00:00', montadaPorNome: 'Milena',
      itens: [{ posicao: 1, cliente_id: 'r1', motivo: 'retorno', tentativa: 2, chamar_em: '2026-12-04' }, { posicao: 2, cliente_id: 'n1', motivo: 'novo', tentativa: 1, chamar_em: null }],
    })
    expect(lerFilaGravada({ dia: '2026-12-08', nome: 'Milena', montada_em: null, montada_por_nome: null, itens: [] })).toMatchObject({ montadaEm: null, itens: [] })
  })
  it('recusa o que não tem a forma esperada', () => {
    for (const ruim of [null, [], 'x', { itens: [] }, { dia: '2026-12-08' }, { dia: '2026-12-08', itens: [{ posicao: 1 }] }, { dia: '2026-12-08', itens: [{ cliente_id: 'a', posicao: 0 }] }]) {
      expect(lerFilaGravada(ruim)).toBeNull()
    }
  })
})

describe('o cartão da fila', () => {
  const EM = '2026-12-08T13:32:00.000Z'   // 10:32 de Brasília
  it('o estado: perdido manda; quem saiu da lista sem marca operou; com tentativa hoje, feito', () => {
    expect(estadoNaFila(r1, false, HOJE)).toBe('chamar')
    expect(estadoNaFila(aposContatoNaLista(r1, HOJE, 'sem_resposta', EM), false, HOJE)).toBe('feito')
    expect(estadoNaFila(aposContatoNaLista(r1, HOJE), false, HOJE)).toBe('chamar')   // contato sem resultado não é tentativa
    expect(estadoNaFila(null, false, HOJE)).toBe('operou')
    expect(estadoNaFila(r1, true, HOJE)).toBe('perdido')
    expect(estadoNaFila(null, true, HOJE)).toBe('perdido')
  })
  it('antes da tentativa: o número dela, a última e o próximo contato', () => {
    expect(textoDaTentativa(r1, '2026-12-04', HOJE)).toBe('Tentativa 2 · última: ter 01/12 às 10:14, não respondeu · próximo contato: hoje (era sex 04/12)')
    expect(textoDaTentativa(n1, null, HOJE)).toBe('Tentativa 1 · nenhum contato ainda · próximo contato: hoje')
    expect(textoDaTentativa(r3, HOJE, HOJE)).toBe('Tentativa 1 · última: qua 02/12 às 10:14, respondeu · próximo contato: hoje')
    const automacao = linha({ contatos: 1, ultimoContato: '2026-12-02', primeiroContato: '2026-12-02' })
    expect(textoDaTentativa(automacao, '2026-12-07', HOJE)).toBe('Tentativa 1 · último contato: qua 02/12, sem resultado · próximo contato: hoje (era seg 07/12)')
    // um retorno combinado depois de a fila ser montada: o cartão diz o dia dele
    expect(textoDaTentativa(r1, '2026-12-14', HOJE)).toBe('Tentativa 2 · última: ter 01/12 às 10:14, não respondeu · próximo contato: seg 14/12')
    // o dia é o do retorno combinado na ficha: o cartão diz que foi combinado
    expect(textoDaTentativa(automacao, HOJE, HOJE, true)).toBe('Tentativa 1 · último contato: qua 02/12, sem resultado · próximo contato: hoje (combinado)')
    expect(textoDaTentativa(automacao, '2026-12-07', HOJE, true)).toBe('Tentativa 1 · último contato: qua 02/12, sem resultado · próximo contato: hoje (combinado para seg 07/12)')
    expect(textoDaTentativa(r1, '2026-12-14', HOJE, true)).toBe('Tentativa 2 · última: ter 01/12 às 10:14, não respondeu · próximo contato: seg 14/12 (combinado)')
  })
  it('depois da tentativa: o resultado, a hora e o próximo contato', () => {
    expect(textoDoFeito(aposContatoNaLista(r1, HOJE, 'sem_resposta', EM), HOJE, false)).toBe('✓ não respondeu às 10:32 · próximo contato: ter 15/12')
    expect(textoDoFeito(aposContatoNaLista(r1, HOJE, 'respondeu', EM), HOJE, false)).toBe('✓ respondeu às 10:32 · próximo contato: sex 11/12')
    expect(textoDoFeito({ ...aposContatoNaLista(r1, HOJE, 'respondeu', EM), proximo: '2026-12-14' }, HOJE, false)).toBe('✓ respondeu às 10:32 · próximo contato: seg 14/12 (combinado)')
    expect(textoDoFeito(aposContatoNaLista(r1, HOJE, 'vai_operar', EM), HOJE, false)).toBe('✓ vai operar às 10:32 · próximo contato: qui 10/12')
    expect(textoDoFeito(aposContatoNaLista(r1, HOJE, 'nao_quer', EM), HOJE, true)).toBe('✓ sem interesse às 10:32 · marcado como Perdido')
    expect(textoDoFeito(aposContatoNaLista(r1, HOJE, 'numero_incorreto', EM), HOJE, false)).toBe('✓ número errado às 10:32 · agora em Para decidir')
    expect(textoDoFeito(r1, HOJE, false)).toBe('')
  })
  it('as marcas de quem saiu da lista com o cartão na fila', () => {
    expect(textoDoPerdido({ motivo: 'Sem interesse', marcado_em: HOJE, marcado_por_nome: 'Milena' }, HOJE)).toBe('Marcado como Perdido hoje por Milena: sem interesse.')
    expect(textoDoPerdido({ motivo: null, marcado_em: '2026-12-07', marcado_por_nome: null }, HOJE)).toBe('Marcado como Perdido seg 07/12.')
    expect(textoDeQuemSaiu('2026-12-07', HOJE)).toBe('Operou e saiu da lista · último giro seg 07/12.')
    expect(textoDeQuemSaiu('2026-12-01', HOJE)).toBe('Operou e saiu da lista · último giro ter 01/12.')
    expect(textoDeQuemSaiu('2026-11-20', HOJE)).toBe('Saiu da lista: não precisa mais ser chamado.')
    expect(textoDeQuemSaiu(null, HOJE)).toBe('Saiu da lista: não precisa mais ser chamado.')
  })
  it('os nomes do resultado seguem os botões da fila', () => {
    expect((['sem_resposta', 'respondeu', 'nao_quer', 'numero_incorreto', 'duvida'] as const).map(resultadoNaFila))
      .toEqual(['não respondeu', 'respondeu', 'sem interesse', 'número errado', 'dúvida ou problema'])
  })
})

describe('os retornos agendados', () => {
  // doze que não responderam pela 2ª vez hoje: voltam todos ter 15/12
  const doze = Array.from({ length: 12 }, (_, i) => linha({ cliente_id: `z${i}`, nome: `Z${String(i).padStart(2, '0')}`, data_migracao: '2026-11-20', ...tentou('sem_resposta', HOJE, 2) }))
  const agenda = agendaDeRetornos([n1, c, r3, ...doze, r2, r1, d1, a1], HOJE, true)
  it('um dia por data; o de hoje junta os vencidos; quem nunca teve tentativa nem retorno combinado não entra', () => {
    expect(agenda.map(d => [d.dia, d.itens.length, d.atrasados])).toEqual([[HOJE, 3, 3], ['2026-12-10', 1, 0], ['2026-12-15', 12, 0]])
    expect(agenda[0].itens.map(i => i.cliente_id)).toEqual(['r1', 'r2', 'r3'])
    expect(agenda[0].itens[1]).toMatchObject({ chamarEm: '2026-12-07', combinado: true, tentativa: 1 })
    expect(agenda[1].itens[0]).toMatchObject({ cliente_id: 'c', tentativa: 3, combinado: false, ultima: { dia: '2026-12-03', resultado: 'sem_resposta' } })
  })
  it('com uma pessoa no filtro, avisa o dia com mais de 10: os que sobram entram primeiro no dia útil seguinte', () => {
    expect(agenda.map(d => [d.sobram, d.sobraVaiPara])).toEqual([[0, null], [0, null], [2, '2026-12-16']])
    expect(agendaDeRetornos(doze, HOJE, false).map(d => [d.sobram, d.sobraVaiPara])).toEqual([[0, null]])
  })
})
