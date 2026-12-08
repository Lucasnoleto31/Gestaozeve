import { describe, expect, it } from 'vitest'
import type { ResponsavelNaData } from './ativacao'
import { MOTIVOS_PERDIDO_CLIENTE, RESULTADOS_DO_CONTATO, motivoDoResultado, resultadoCurto, resultadoValido, resultadosParaEscolher, rotuloDoResultado, type ResultadoDoContato } from './origens'
import { ROTULO_NAO_INFORMADO, quadroDeRespostas, type ContatoDoMes } from './respostaDoCliente'

const de = (nome: string): ResponsavelNaData => ({ nome })
const contato = (responsavel: ResponsavelNaData, resultado: ResultadoDoContato | null = null): ContatoDoMes => ({ resultado, responsavel })

describe('a lista de resultados do contato (S69)', () => {
  it('são os sete do pedido e o "Respondeu" da S73, na ordem, com o código que vai para o banco', () => {
    expect(RESULTADOS_DO_CONTATO.map(r => r.rotulo)).toEqual([
      'Sem resposta', 'Respondeu', 'Respondeu, vai operar', 'Dúvida ou problema na plataforma ou no robô', 'Sem margem agora', 'Parou por prejuízo', 'Não quer operar', 'Número incorreto',
    ])
    expect(RESULTADOS_DO_CONTATO.map(r => r.codigo)).toEqual(['sem_resposta', 'respondeu', 'vai_operar', 'duvida', 'sem_margem', 'prejuizo', 'nao_quer', 'numero_incorreto'])
    // sem a S73 os seletores mostram os sete de sempre; o que já está gravado no contato aparece sempre
    expect(resultadosParaEscolher(false).map(r => r.codigo)).toEqual(['sem_resposta', 'vai_operar', 'duvida', 'sem_margem', 'prejuizo', 'nao_quer', 'numero_incorreto'])
    expect(resultadosParaEscolher(true)).toHaveLength(8)
    expect(resultadosParaEscolher(false, 'respondeu')).toHaveLength(8)
    expect([rotuloDoResultado('duvida'), resultadoCurto('duvida')]).toEqual(['Dúvida ou problema na plataforma ou no robô', 'dúvida ou problema'])
    expect([resultadoValido('sem_margem'), resultadoValido(''), resultadoValido(null), resultadoValido('outro')]).toEqual(['sem_margem', null, null, null])
  })
  it('o motivo com que o Perdido já abre: só quando a lista de motivos de cliente tem o correspondente', () => {
    expect([motivoDoResultado('numero_incorreto'), motivoDoResultado('nao_quer')]).toEqual(['Número incorreto', 'Sem interesse'])
    expect([motivoDoResultado('sem_resposta'), motivoDoResultado('vai_operar'), motivoDoResultado(null)]).toEqual(['', '', ''])
    for (const r of RESULTADOS_DO_CONTATO) { const m = motivoDoResultado(r.codigo); if (m) expect(MOTIVOS_PERDIDO_CLIENTE).toContain(m) }
  })
})

describe('o quadro "Contatos do mês: resposta do cliente"', () => {
  it('uma linha por resultado e "Não informado"; uma coluna por responsável na data, com os totais', () => {
    const q = quadroDeRespostas([
      contato(de('Ana'), 'vai_operar'), contato(de('Ana'), 'vai_operar'), contato(de('Ana')), contato(de('ana '), 'sem_margem'),
      contato(de('Bruno'), 'nao_quer'), contato(null), contato({ naoRegistrado: true }, 'sem_resposta'),
    ])
    expect(q.colunas.map(c => [c.nome, c.tipo, c.total])).toEqual([['Ana', 'nome', 4], ['Bruno', 'nome', 1], ['sem responsável', 'sem', 1], ['não registrado', 'nao_registrado', 1]])
    expect(q.linhas.map(l => l.rotulo)).toEqual([...RESULTADOS_DO_CONTATO.filter(r => r.codigo !== 'respondeu').map(r => r.rotulo), ROTULO_NAO_INFORMADO])
    // "Respondeu" (S73) entra no quadro quando houve algum no mês
    expect(quadroDeRespostas([contato(de('Ana'), 'respondeu')]).linhas.find(l => l.codigo === 'respondeu')).toMatchObject({ rotulo: 'Respondeu', total: 1 })
    expect(q.linhas.find(l => l.codigo === 'vai_operar')).toMatchObject({ porColuna: [2, 0, 0, 0], total: 2 })
    expect(q.linhas.find(l => l.codigo === null)).toMatchObject({ porColuna: [1, 0, 1, 0], total: 2 })
    expect([q.total, q.informados]).toEqual([7, 5])
    expect(q.linhas.reduce((n, l) => n + l.total, 0)).toBe(q.total)
  })
  it('com mais grupos do que cabem, os menores somam em "outros"; sem contato, o quadro vem zerado', () => {
    const muitos = ['A', 'B', 'C', 'D', 'E', 'F'].flatMap((nome, i) => Array.from({ length: 6 - i }, () => contato(de(nome), 'sem_resposta')))
    const q = quadroDeRespostas(muitos)
    expect(q.colunas.map(c => [c.nome, c.total])).toEqual([['A', 6], ['B', 5], ['C', 4], ['D', 3], ['outros', 3]])
    expect(q.linhas[0]).toMatchObject({ codigo: 'sem_resposta', porColuna: [6, 5, 4, 3, 3], total: 21 })
    expect(quadroDeRespostas([])).toMatchObject({ colunas: [], total: 0, informados: 0 })
  })
})
