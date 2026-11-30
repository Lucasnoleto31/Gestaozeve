import { describe, expect, it } from 'vitest'
import { diasAteOGiro, fraseDaSafra, fraseDosDias, primeirasDoMes, quadroDaSafra, textoMediana, type PrimeiroGiroDoCliente } from './diasAteOGiro'

const INICIO = '2026-01-02'   // o primeiro dia de lotes guardados (como na Genial)
const primeira = (dia: string) => ({ tipo: 'primeira' as const, dia })
// um cliente que migrou e girou pela primeira vez em `giro` (sem nada antes da migração)
const girou = (id: string, migracao: string, giro: string | null): PrimeiroGiroDoCliente =>
  ({ cliente_id: id, migracao, primeiroLote: giro, primeiroGiro: giro, primeiroGiroPos: giro })

describe('dias até o giro (coluna de Ativados)', () => {
  it('conta os dias corridos da migração ao giro, só na primeira operação', () => {
    expect(diasAteOGiro(primeira('2026-11-10'), '2026-11-03', { inicioDosLotes: INICIO })).toEqual({ dias: 7, migracao: '2026-11-03' })
    expect(diasAteOGiro(primeira('2026-11-03'), '2026-11-03', { inicioDosLotes: INICIO })).toEqual({ dias: 0, migracao: '2026-11-03' })
    expect(diasAteOGiro({ tipo: 'volta', dia: '2026-11-10' }, '2026-11-03', { inicioDosLotes: INICIO })).toBeNull()
  })
  it('fica fora da conta: sem migração, já operava antes, migrou antes dos lotes guardados ou sem o primeiro dia lido', () => {
    expect(diasAteOGiro(primeira('2026-11-10'), null, { inicioDosLotes: INICIO })).toMatchObject({ motivo: 'sem_migracao' })
    expect(diasAteOGiro(primeira('2026-11-01'), '2026-11-03', { inicioDosLotes: INICIO })).toMatchObject({ motivo: 'operava_antes', data: '2026-11-01' })
    // com a S71: o lote que não conta para a receita (no BTG, o de antes da migração) também tira da conta
    expect(diasAteOGiro(primeira('2026-11-10'), '2026-11-03', { inicioDosLotes: INICIO, primeiro: { primeiroLote: '2026-10-28', primeiroGiro: '2026-11-10' } }))
      .toMatchObject({ motivo: 'operava_antes', data: '2026-10-28' })
    expect(diasAteOGiro(primeira('2026-02-10'), '2025-12-15', { inicioDosLotes: INICIO })).toMatchObject({ motivo: 'antes_dos_lotes', data: INICIO })
    expect(diasAteOGiro(primeira('2026-11-10'), '2026-11-03', { inicioDosLotes: null })).toMatchObject({ motivo: 'sem_inicio' })
  })
  it('a mediana com quantos entraram e a frase da aba, com e sem o mês anterior', () => {
    expect(textoMediana(6, 12)).toBe('6 (12)')
    expect(textoMediana(null, 3)).toBe('– (3)')
    expect(textoMediana(null, 0)).toBe('–')
    expect(fraseDosDias({ mediana: null, anterior: 6, mesAnterior: '2026-10-01' })).toBeNull()
    expect(fraseDosDias({ mediana: 4, anterior: null, mesAnterior: '2026-10-01' })).toBe('Da migração ao primeiro giro, mediana de 4 dias.')
    expect(fraseDosDias({ mediana: 4, anterior: 6, mesAnterior: '2026-10-01' })).toBe('Da migração ao primeiro giro, mediana de 4 dias, 2 dias a menos que em outubro.')
    expect(fraseDosDias({ mediana: 1, anterior: 1, mesAnterior: '2025-12-01' })).toBe('Da migração ao primeiro giro, mediana de 1 dia, a mesma de dezembro.')
  })
})

describe('por safra de migração (S71)', () => {
  const giros: PrimeiroGiroDoCliente[] = [
    // nov/26: cinco giraram, em 2, 1, 3, 5 e 9 dias
    girou('a', '2026-11-03', '2026-11-05'), girou('b', '2026-11-02', '2026-11-03'), girou('c', '2026-11-04', '2026-11-07'),
    girou('d', '2026-11-06', '2026-11-11'), girou('e', '2026-11-10', '2026-11-19'),
    // out/26: um girou em 41 dias, um já operava antes de migrar e um ainda não girou
    girou('f', '2026-10-10', '2026-11-20'),
    { cliente_id: 'g', migracao: '2026-10-15', primeiroLote: '2026-10-01', primeiroGiro: '2026-10-20', primeiroGiroPos: '2026-10-20' },
    girou('h', '2026-10-20', null),
    // set/26: um migrou antes do primeiro dia de lotes guardados (02/09) e um girou em 10 dias
    girou('i', '2026-09-01', '2026-09-03'), girou('j', '2026-09-15', '2026-09-25'),
    // ago/26: antes do primeiro mês de lotes, fica fora da tabela
    girou('k', '2026-08-20', '2026-09-10'),
  ]
  const q = quadroDaSafra(giros, { hoje: '2026-11-29', inicioDosLotes: '2026-09-02' })!

  it('uma linha por mês da migração, do mais novo ao primeiro mês de lotes; os fora da conta só contam em Migrados', () => {
    expect(q.linhas.map(l => [l.mes, l.migrados, l.jaGiraram, l.ate7, l.ate30, l.semGiro, l.operavamAntes, l.antesDosLotes, l.mediana, l.parcial])).toEqual([
      ['2026-11-01', 5, 5, 4, 5, 0, 0, 0, 3, true],
      ['2026-10-01', 3, 1, 0, 0, 1, 1, 0, null, true],    // o prazo de 30 dias de quem migrou em 31/10 ainda corre
      ['2026-09-01', 2, 1, 0, 1, 0, 0, 1, null, false],
    ])
    expect(q.total).toMatchObject({ migrados: 10, jaGiraram: 7, ate7: 4, ate30: 6, semGiro: 1, mediana: 5 })
    expect(fraseDaSafra(q)).toBe('Desde set/26, 10 clientes migraram (2 fora da conta); 7 já giraram, com mediana de 5 dias até o primeiro giro.')
  })
  it('as primeiras operações do mês anterior seguem a mesma regra da coluna', () => {
    expect(primeirasDoMes(giros, '2026-10-01', '2026-09-02')).toEqual([])   // quem girou em outubro já operava antes
    expect(primeirasDoMes(giros, '2026-11-01', '2026-09-02').map(p => [p.cliente_id, p.dias])).toEqual([['a', 2], ['b', 1], ['c', 3], ['d', 5], ['e', 9], ['f', 41]])
  })
})
