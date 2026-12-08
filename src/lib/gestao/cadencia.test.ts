import { describe, expect, it } from 'vitest'
import { SEM_CADENCIA, aposTentativa, cadenciaDaRodada, diaDaCadencia, diasDaCadencia, paraDiaUtil, type ContatoDaCadencia } from './cadencia'

// 08/12/2026 é terça-feira
const sem = (data: string, criadoEm: string | null = null): ContatoDaCadencia => ({ data, resultado: 'sem_resposta', criadoEm })

describe('os passos da cadência (pedido de 07/12/2026)', () => {
  it('3 dias depois da 1ª tentativa sem resposta; 7, 14, 21, 28, 35, 42 depois; +7 a cada nova', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(diasDaCadencia)).toEqual([3, 7, 14, 21, 28, 35, 42, 49, 56])
  })
  it('dias corridos; sábado e domingo passam para a segunda', () => {
    expect(diaDaCadencia('2026-12-01', 1)).toBe('2026-12-04')   // ter + 3 = sex
    expect(diaDaCadencia('2026-12-02', 1)).toBe('2026-12-07')   // qua + 3 = sáb → seg
    expect(diaDaCadencia('2026-12-03', 1)).toBe('2026-12-07')   // qui + 3 = dom → seg
    expect(diaDaCadencia('2026-12-03', 2)).toBe('2026-12-10')   // qui + 7 = qui
    expect(diaDaCadencia('2026-12-03', 3)).toBe('2026-12-17')   // qui + 14
    expect(diaDaCadencia('2026-12-05', 2)).toBe('2026-12-14')   // sáb + 7 = sáb → seg
    expect(diaDaCadencia('2026-12-28', 2)).toBe('2027-01-04')   // virada do ano
    expect(paraDiaUtil('2026-12-08')).toBe('2026-12-08')
  })
})

describe('a cadência da rodada', () => {
  it('conta as tentativas sem resposta seguidas no fim; a última tentativa leva dia, hora e resultado', () => {
    const c = cadenciaDaRodada([sem('2026-11-20'), sem('2026-11-23', '2026-11-23T13:14:00+00:00'), sem('2026-12-01', '2026-12-01T19:11:00+00:00')], null)
    expect(c).toEqual({ semResposta: 3, ultimaTentativa: { dia: '2026-12-01', em: '2026-12-01T19:11:00+00:00', resultado: 'sem_resposta' } })
  })
  it('zera quando o cliente responde (qualquer outro resultado)', () => {
    expect(cadenciaDaRodada([sem('2026-11-20'), { data: '2026-11-23', resultado: 'respondeu' }], null).semResposta).toBe(0)
    expect(cadenciaDaRodada([sem('2026-11-20'), { data: '2026-11-23', resultado: 'vai_operar' }, sem('2026-12-01')], null).semResposta).toBe(1)
    expect(cadenciaDaRodada([sem('2026-11-20'), { data: '2026-11-23', resultado: 'duvida' }], null).semResposta).toBe(0)
  })
  it('zera quando o cliente volta a girar: só conta o que vem depois do corte da rodada', () => {
    const contatos = [sem('2026-11-02'), sem('2026-11-05'), sem('2026-11-12'), sem('2026-11-30')]
    expect(cadenciaDaRodada(contatos, '2026-11-12').semResposta).toBe(1)   // operou em 12/11: o contato do mesmo dia é da rodada antiga
    expect(cadenciaDaRodada(contatos, '2026-11-30')).toEqual(SEM_CADENCIA)
  })
  it('contato sem resultado (a automação) não conta tentativa nem zera a cadência (decisão 3a)', () => {
    const c = cadenciaDaRodada([sem('2026-11-20'), { data: '2026-11-21', resultado: null }, sem('2026-11-24'), { data: '2026-11-26', resultado: null }], null)
    expect(c.semResposta).toBe(2)
    expect(c.ultimaTentativa?.dia).toBe('2026-11-24')
    expect(cadenciaDaRodada([{ data: '2026-11-21', resultado: null }], null)).toEqual(SEM_CADENCIA)
  })
  it('uma tentativa por dia: no mesmo dia vale a gravada por último', () => {
    expect(cadenciaDaRodada([sem('2026-11-20'), sem('2026-11-24', '2026-11-24T12:00:00+00:00'), sem('2026-11-24', '2026-11-24T18:00:00+00:00')], null).semResposta).toBe(2)
    // respondeu à tarde, depois de não atender de manhã: o dia conta como respondeu
    const tarde = cadenciaDaRodada([sem('2026-11-20'), sem('2026-11-24', '2026-11-24T12:00:00+00:00'), { data: '2026-11-24', resultado: 'respondeu', criadoEm: '2026-11-24T18:00:00+00:00' }], null)
    expect(tarde.semResposta).toBe(0)
    // sem o instante, vale a ordem da gravação
    expect(cadenciaDaRodada([{ data: '2026-11-24', resultado: 'respondeu' }, sem('2026-11-24')], null).semResposta).toBe(1)
  })
})

describe('a cadência depois de um clique (antes de o servidor responder)', () => {
  const duas = { semResposta: 2, ultimaTentativa: { dia: '2026-12-03', em: null, resultado: 'sem_resposta' as const } }
  it('"não respondeu" soma uma; "respondeu" zera; sem resultado não muda', () => {
    expect(aposTentativa(duas, 'sem_resposta', '2026-12-08', '2026-12-08T13:32:00Z')).toEqual({ semResposta: 3, ultimaTentativa: { dia: '2026-12-08', em: '2026-12-08T13:32:00Z', resultado: 'sem_resposta' } })
    expect(aposTentativa(duas, 'respondeu', '2026-12-08').semResposta).toBe(0)
    expect(aposTentativa(duas, null, '2026-12-08')).toBe(duas)
    expect(aposTentativa(SEM_CADENCIA, 'sem_resposta', '2026-12-08').semResposta).toBe(1)
  })
  it('a segunda tentativa no mesmo dia troca a primeira', () => {
    const hoje = aposTentativa(duas, 'sem_resposta', '2026-12-08')
    expect(aposTentativa(hoje, 'sem_resposta', '2026-12-08').semResposta).toBe(3)
    expect(aposTentativa(hoje, 'respondeu', '2026-12-08').semResposta).toBe(0)
  })
})
