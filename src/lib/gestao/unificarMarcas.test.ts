import { describe, expect, it } from 'vitest'
import { avisosDasMarcas, copiasParaGravar, planoDasMarcas, quemSegueSemContar } from './unificarMarcas'

// linhas de comissao_nao_conta como a unificação lê (só pessoa e mês importam para a regra)
const marca = (pessoa: string, desde: string, o: { desfeita?: boolean; por?: string; em?: string; motivo?: string } = {}) => ({
  pessoa, motivo: o.motivo ?? 'amiga', desde, marcado_em: o.em ?? '2026-12-22', marcado_por: `u-${o.por ?? 'lucas'}`, marcado_por_nome: (o.por ?? 'lucas').toUpperCase(),
  desfeito_em: o.desfeita ? '2026-12-23T10:00:00Z' : null, desfeito_por: o.desfeita ? 'u-lucas' : null,
  desfeito_por_nome: o.desfeita ? 'LUCAS' : null, created_at: '2026-12-22T10:00:00Z',
})
type Marca = ReturnType<typeof marca>
const QUEM = { id: 'u-admin', nome: 'ADMIN' }
const AGORA = '2026-12-24T12:00:00Z'
// Milena e Aikon no modelo desde nov/26; Karen fora dele
const ENTRADAS = new Map([['MILENA', '2026-11-01'], ['AIKON', '2026-11-01']])
const plano = (sai: Marca[], fica: Marca[], entradas: ReadonlyMap<string, string> = ENTRADAS) => planoDasMarcas('k', sai, fica, QUEM, AGORA, entradas)
const semFalha = new Map<string, string>()
const CONFIRA = 'Confira em Comissões › Extrato.'

describe('unificar cadastros com marcas de "não conta" (S75)', () => {
  it('marca só no que sai: passa valendo, do mesmo mês, e o aviso diz que vale também para o que este já tinha', () => {
    const p = plano([marca('Milena', '2026-11-01')], [])
    expect(copiasParaGravar(p, semFalha)).toEqual([expect.objectContaining({ cliente_id: 'k', pessoa: 'Milena', desde: '2026-11-01', desfeito_em: null })])
    expect(p.recuos).toEqual([])
    expect(avisosDasMarcas(p, null, semFalha)).toEqual({
      avisos: [`Na comissão de Milena, o cadastro juntado não contava desde nov/26, e isso agora vale também para o que este cliente já tinha. ${CONFIRA}`],
      falhas: [],
    })
    expect(quemSegueSemContar(p, true)).toEqual(['Milena'])
  })

  it('marca só no que sai e a cópia falha: a falha diz que voltou a contar e de que mês marcar de novo', () => {
    const p = plano([marca('Milena', '2026-12-01'), marca('Aikon', '2026-11-01', { desfeita: true })], [])
    expect(avisosDasMarcas(p, 'sem rede', semFalha)).toEqual({
      avisos: [],
      falhas: [
        'A conta que não contava na comissão de Milena desde dez/26 voltou a contar (sem rede). Marque de novo em Comissões › Extrato, a partir de dez/26.',
        'O histórico das marcas de "não conta" não foi guardado.',
      ],
    })
    expect(quemSegueSemContar(p, false)).toEqual([])
  })

  it('marca só no que fica: fica, e o aviso diz que vale também para o que veio do outro', () => {
    const p = plano([], [marca('Milena', '2026-12-01')])
    expect(copiasParaGravar(p, semFalha)).toEqual([])
    expect(avisosDasMarcas(p, null, semFalha).avisos).toEqual([`Na comissão de Milena, este cliente não conta desde dez/26, e isso agora vale também para o que veio do cadastro juntado. ${CONFIRA}`])
    expect(quemSegueSemContar(p, true)).toEqual(['Milena'])
  })

  it('valendo nos dois no mesmo mês: a do que sai vira histórico, desfeita por quem unificou, sem aviso', () => {
    const p = plano([marca('Milena', '2026-12-01')], [marca('Milena', '2026-12-01')])
    expect(copiasParaGravar(p, semFalha)).toEqual([expect.objectContaining({ pessoa: 'Milena', desde: '2026-12-01', desfeito_em: AGORA, desfeito_por: 'u-admin', desfeito_por_nome: 'ADMIN', motivo: 'amiga' })])
    expect(p.recuos).toEqual([])
    expect(avisosDasMarcas(p, null, semFalha)).toEqual({ avisos: [], falhas: [] })
    expect(quemSegueSemContar(p, true)).toEqual(['Milena'])
  })

  it('valendo nos dois, a do que sai mais antiga: ela vale inteira e a do que fica, como era, vai para o histórico', () => {
    const sai = marca('Milena', '2026-11-01', { por: 'artur', em: '2026-12-10', motivo: 'parente' })
    const fica = marca('Milena', '2026-12-01', { por: 'lucas', em: '2026-12-15' })
    const p = plano([sai], [fica])
    expect(p.recuos).toEqual([{
      pessoa: 'Milena',
      dados: { desde: '2026-11-01', motivo: 'parente', marcado_em: '2026-12-10', marcado_por: 'u-artur', marcado_por_nome: 'ARTUR' },
      seGravar: expect.objectContaining({ cliente_id: 'k', desde: '2026-12-01', marcado_por: 'u-lucas', marcado_em: '2026-12-15', desfeito_em: AGORA, desfeito_por: 'u-admin' }),
      seFalhar: expect.objectContaining({ cliente_id: 'k', desde: '2026-11-01', marcado_por: 'u-artur', desfeito_em: AGORA, desfeito_por: 'u-admin' }),
    }])
    // o update passou: o histórico é a do que fica (dez/26); a do que sai não fica duplicada
    expect(copiasParaGravar(p, semFalha).map(c => c.desde)).toEqual(['2026-12-01'])
    expect(avisosDasMarcas(p, null, semFalha)).toEqual({
      avisos: [`Na comissão de Milena, os dois cadastros não contavam a partir de meses diferentes (nov/26 no juntado e dez/26 neste): ficou nov/26, o mais antigo. ${CONFIRA}`],
      falhas: [],
    })
    // o update falhou: a do que sai vai para o histórico, para o mês dela não sumir, e a falha diz como chegar a ele
    const falhou = new Map([['Milena', 'tempo esgotado']])
    expect(copiasParaGravar(p, falhou).map(c => c.desde)).toEqual(['2026-11-01'])
    expect(avisosDasMarcas(p, null, falhou)).toEqual({
      avisos: [],
      falhas: ['Na comissão de Milena, ficou o mês deste cliente (dez/26), não o do cadastro juntado (nov/26) (tempo esgotado). Para valer de nov/26, use "Volta a contar" e marque de novo a partir de nov/26 em Comissões › Extrato.'],
    })
  })

  it('valendo nos dois, a do que fica mais antiga: nada recua e o aviso diz que ficou a mais antiga', () => {
    const p = plano([marca('Milena', '2026-12-01')], [marca('Milena', '2026-11-01')])
    expect(p.recuos).toEqual([])
    expect(copiasParaGravar(p, semFalha)).toEqual([expect.objectContaining({ desde: '2026-12-01', desfeito_em: AGORA })])
    // aqui nada recua: uma falha anotada para a pessoa não muda o aviso
    expect(avisosDasMarcas(p, null, new Map([['Milena', 'x']]))).toEqual({
      avisos: [`Na comissão de Milena, os dois cadastros não contavam a partir de meses diferentes (dez/26 no juntado e nov/26 neste): ficou nov/26, o mais antigo. ${CONFIRA}`],
      falhas: [],
    })
  })

  it('o nome com outra caixa, espaços ou acento é a mesma pessoa; o recuo usa o texto gravado no que fica', () => {
    const p = plano([marca('mílena ', '2026-11-01')], [marca('Milena', '2026-12-01')])
    expect(p.valem).toEqual([])
    expect(p.soNeste).toEqual([])
    expect(p.recuos.map(r => r.pessoa)).toEqual(['Milena'])
  })

  it('desfeita no que sai e valendo no que fica: a desfeita passa como era e a do que fica vale para os dois', () => {
    const desfeita = marca('Milena', '2026-11-01', { desfeita: true })
    const p = plano([desfeita], [marca('Milena', '2026-12-01')])
    expect(copiasParaGravar(p, semFalha)).toEqual([expect.objectContaining({ desfeito_em: desfeita.desfeito_em, desfeito_por: 'u-lucas', desfeito_por_nome: 'LUCAS' })])
    expect(p.recuos).toEqual([])
    expect(avisosDasMarcas(p, null, semFalha).avisos).toEqual([`Na comissão de Milena, este cliente não conta desde dez/26, e isso agora vale também para o que veio do cadastro juntado. ${CONFIRA}`])
  })

  it('valendo no que sai e desfeita no que fica: passa valendo, e o aviso diz que vale também para o que este tinha', () => {
    const p = plano([marca('Milena', '2026-11-01')], [marca('Milena', '2026-10-01', { desfeita: true })])
    expect(p.valem).toEqual([{ pessoa: 'Milena', desde: '2026-11-01', vale: '2026-11-01' }])
    expect(copiasParaGravar(p, semFalha)).toEqual([expect.objectContaining({ desfeito_em: null })])
    expect(avisosDasMarcas(p, null, semFalha).avisos).toEqual([`Na comissão de Milena, o cadastro juntado não contava desde nov/26, e isso agora vale também para o que este cliente já tinha. ${CONFIRA}`])
  })

  it('a cópia falha sem marca que passe valendo: a falha diz que o histórico não foi guardado, com o erro', () => {
    const p = plano([marca('Milena', '2026-12-01')], [marca('Milena', '2026-12-01')])
    expect(avisosDasMarcas(p, 'sem rede', semFalha)).toEqual({ avisos: [], falhas: ['O histórico das marcas de "não conta" não foi guardado (sem rede).'] })
    // a marca do que fica segue valendo mesmo assim
    expect(quemSegueSemContar(p, false)).toEqual(['Milena'])
  })

  it('pessoas diferentes nos dois cadastros: cada uma no seu caso', () => {
    const p = plano([marca('Milena', '2026-12-01')], [marca('Aikon', '2026-11-01')])
    expect(p.valem.map(v => v.pessoa)).toEqual(['Milena'])
    expect(p.soNeste.map(s => s.pessoa)).toEqual(['Aikon'])
    expect(avisosDasMarcas(p, null, semFalha).avisos).toHaveLength(2)
    expect(quemSegueSemContar(p, true)).toEqual(['Milena', 'Aikon'])
  })

  it('pessoa fora do modelo: a marca passa (o dado fica), mas não vale hoje, então não há aviso nem "segue sem contar"', () => {
    const p = plano([marca('Karen', '2026-11-01')], [marca('Karen', '2026-10-01'), marca('Karen', '2026-09-01', { desfeita: true })])
    expect(copiasParaGravar(p, semFalha)).toHaveLength(1)
    expect(avisosDasMarcas(p, null, semFalha)).toEqual({ avisos: [], falhas: [] })
    expect(quemSegueSemContar(p, true)).toEqual([])
    // se a cópia falha, só o histórico se perde (a marca dela não vale hoje)
    expect(avisosDasMarcas(plano([marca('Karen', '2026-11-01')], []), 'sem rede', semFalha).falhas).toEqual(['O histórico das marcas de "não conta" não foi guardado (sem rede).'])
  })

  it('o mês que vale de fato nunca é antes da entrada no modelo: meses gravados diferentes que valem do mesmo mês não geram aviso', () => {
    // as duas valem de nov/26 (entrada): o recuo grava o mês da do que sai, sem mudar o que conta
    const p = plano([marca('Milena', '2026-09-01')], [marca('Milena', '2026-10-01')])
    expect(p.recuos.map(r => r.dados.desde)).toEqual(['2026-09-01'])
    expect(avisosDasMarcas(p, null, semFalha)).toEqual({ avisos: [], falhas: [] })
    // e o aviso de uma marca só diz o mês da entrada
    expect(avisosDasMarcas(plano([marca('Milena', '2026-10-01')], []), null, semFalha).avisos[0]).toBe(`Na comissão de Milena, o cadastro juntado não contava desde nov/26, e isso agora vale também para o que este cliente já tinha. ${CONFIRA}`)
  })
})
