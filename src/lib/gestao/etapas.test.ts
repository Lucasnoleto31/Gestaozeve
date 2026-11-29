import { describe, expect, it } from 'vitest'
import {
  ETAPA_GIRO, ETAPA_SEM, aposMarca, conferirEtapa, diasNaEtapa, erroNaData, etapaAtual, etapaDoFiltro, etapasDaCorretora, mediana, ondeEstaoParados,
  primeiroGiroDoExtrato, textoDaEntradaConcluida, type EtapaDeEntrada, type MarcaDeEtapa,
} from './etapas'

const HOJE = '2026-11-30'
const etapa = (id: string, ordem: number, p: Partial<EtapaDeEntrada> = {}): EtapaDeEntrada =>
  ({ id, nome: `Etapa ${id}`, nome_curto: `E${id}`, ordem, aceita_nao_se_aplica: false, ativo: true, corretora: null, ...p })
const ETAPAS = [etapa('1', 1), etapa('2', 2), etapa('3', 3, { aceita_nao_se_aplica: true })]
const feita = (id: string, data: string): MarcaDeEtapa => ({ etapa_id: id, estado: 'cumprida', data })
const naoSeAplica = (id: string): MarcaDeEtapa => ({ etapa_id: id, estado: 'nao_se_aplica', data: null })

describe('a etapa em que o cliente está', () => {
  it('sem nenhuma marca: etapa não informada, sem contar dias', () => {
    const a = etapaAtual(ETAPAS, [], '2026-11-20')
    expect(a).toEqual({ tipo: 'nao_informada' })
    expect(diasNaEtapa(a, HOJE)).toBeNull()
  })
  it('a primeira manual que falta, na ordem; os dias contam da data mais recente entre a migração e as cumpridas', () => {
    expect(etapaAtual(ETAPAS, [feita('2', '2026-11-25')], '2026-11-20')).toMatchObject({ tipo: 'manual', etapa: { id: '1' }, desde: '2026-11-25' })
    const a = etapaAtual(ETAPAS, [feita('1', '2026-11-10')], '2026-11-20')
    expect(a).toMatchObject({ tipo: 'manual', etapa: { id: '2' }, desde: '2026-11-20' })
    expect(diasNaEtapa(a, HOJE)).toBe(10)
  })
  it('com todas cumpridas ou "não se aplica": Primeiro giro; marca de etapa desativada ou de outra corretora não conta', () => {
    expect(etapaAtual(ETAPAS, [feita('1', '2026-11-21'), feita('2', '2026-11-22'), naoSeAplica('3')], '2026-11-20')).toEqual({ tipo: 'giro', desde: '2026-11-22' })
    const valem = etapasDaCorretora([...ETAPAS, etapa('4', 0, { ativo: false }), etapa('5', 0, { corretora: 'GENIAL' })], 'BTG')
    expect(valem.map(e => e.id)).toEqual(['1', '2', '3'])
    expect(etapaAtual(valem, [feita('4', '2026-11-25')], '2026-11-20')).toEqual({ tipo: 'nao_informada' })
  })
})

describe('o filtro e as marcas', () => {
  it('o endereço casa sem acento nem caixa e devolve a grafia da etapa; o resto vira "todas"', () => {
    const comAcento = [etapa('1', 1, { nome_curto: 'Robô' })]
    expect(etapaDoFiltro('robo', comAcento)).toBe('Robô')
    expect(etapaDoFiltro('GIRO', comAcento)).toBe(ETAPA_GIRO)
    expect(etapaDoFiltro(ETAPA_SEM, comAcento)).toBe(ETAPA_SEM)
    expect(etapaDoFiltro('termo', comAcento)).toBe('')
    expect(etapaDoFiltro('robo', null)).toBe('')
  })
  it('a data: padrão hoje, nunca futura, sem ano de dois dígitos', () => {
    expect(erroNaData(HOJE, HOJE)).toBeNull()
    expect(erroNaData('2026-12-01', HOJE)).toMatch(/futura/)
    expect(erroNaData('0026-11-27', HOJE)).toMatch(/ano/)
    expect(erroNaData('', HOJE)).not.toBeNull()
  })
  it('marcar troca a marca da etapa; desmarcar tira', () => {
    const antes = [feita('1', '2026-11-10'), naoSeAplica('3')]
    expect(aposMarca(antes, '1', feita('1', '2026-11-12'))).toEqual([naoSeAplica('3'), feita('1', '2026-11-12')])
    expect(aposMarca(antes, '3', null)).toEqual([feita('1', '2026-11-10')])
  })
  it('Parâmetros: nome curto preenchido, curto, fora dos reservados e sem repetir', () => {
    expect(conferirEtapa({ nome: ' Termo  de ciência ', nome_curto: 'Termo', ordem: '2' }, [])).toEqual({
      ok: true, campos: { nome: 'Termo de ciência', nome_curto: 'Termo', ordem: 2, aceita_nao_se_aplica: false, ativo: true, corretora: null },
    })
    expect(conferirEtapa({ nome: 'X', nome_curto: 'Giro' }, [])).toMatchObject({ ok: false })
    expect(conferirEtapa({ nome: 'X', nome_curto: 'robo' }, [{ nome_curto: 'Robô' }])).toMatchObject({ ok: false })
    expect(conferirEtapa({ nome: 'X', nome_curto: '' }, [])).toMatchObject({ ok: false })
    // o nome curto vira botão na linha da Ativação: nada de texto que a rotina automática procura
    expect(conferirEtapa({ nome: 'Trocar a senha', nome_curto: 'Senha' }, [])).toMatchObject({ ok: false })
  })
})

describe('quem já operou e onde estão parados', () => {
  it('o primeiro giro sai do extrato completo; migração antes dos lotes guardados vira "antes de"', () => {
    const extrato = [{ data: '2026-11-12', lotes_operados: 3 }, { data: '2026-11-05', lotes_operados: 0 }, { data: '2026-11-06', lotes_operados: 1 }]
    expect(primeiroGiroDoExtrato(extrato, true)).toBe('2026-11-06')
    expect(primeiroGiroDoExtrato(extrato, false)).toBeNull()
    expect(textoDaEntradaConcluida({ primeiroGiro: '2026-11-06', migracao: '2026-11-03', inicioDosLotes: '2026-01-02' })).toBe('Entrada concluída · primeiro giro em 06/11/26')
    expect(textoDaEntradaConcluida({ primeiroGiro: '2026-01-02', migracao: '2025-08-14', inicioDosLotes: '2026-01-02' })).toBe('Entrada concluída · primeiro giro antes de jan/26')
    expect(textoDaEntradaConcluida({ primeiroGiro: null, migracao: null, inicioDosLotes: null })).toBe('Entrada concluída')
  })
  it('migrados há até 60 dias sem operar, por etapa; o total bate com a lista mais os tirados dela; a mediana precisa de 5', () => {
    const nunca = (migrou: string, marcas: MarcaDeEtapa[] = []) => ({ tipo: 'nunca' as const, data_migracao: migrou, etapasMarcadas: marcas })
    const linhas = [
      ...Array.from({ length: 5 }, (_, i) => nunca(`2026-11-${String(10 + i).padStart(2, '0')}`, [feita('1', '2026-11-20')])),   // na etapa 2
      nunca('2026-11-25'),                                                                                                      // não informada
      nunca('2026-09-01', [feita('1', '2026-09-02')]),                                                                          // migrou há mais de 60 dias
      { tipo: 'parou' as const, data_migracao: '2026-11-10', etapasMarcadas: [] },                                              // já operou
    ]
    const q = ondeEstaoParados({ linhas, perdidos: [{ tipo: 'nunca', data_migracao: '2026-11-02' }, { tipo: 'nunca', data_migracao: '2026-08-01' }], etapas: ETAPAS, hoje: HOJE })
    expect(q.linhas.map(l => [l.rotulo, l.clientes, l.mediana])).toEqual([
      ['Etapa 1', 0, null], ['Etapa 2', 5, 10], ['Etapa 3', 0, null], ['Primeiro giro', 0, null], ['Etapa não informada', 1, null], ['Perdidos', 1, null],
    ])
    expect(q.total).toBe(7)
    expect(q.maior?.rotulo).toBe('Etapa 2')
    expect(ondeEstaoParados({ linhas, perdidos: null, etapas: ETAPAS, hoje: HOJE }).linhas.some(l => l.tipo === 'perdidos')).toBe(false)
    expect(mediana([1, 2, 3, 4])).toBeNull()
    expect(mediana([1, 2, 3, 4, 9, 10])).toBe(4)
  })
})
