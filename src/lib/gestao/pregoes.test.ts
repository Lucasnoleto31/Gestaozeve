import { describe, expect, it } from 'vitest'
import { pregoesAte, pregoesDoMes } from './pregoes'

// Os dias de segunda a sexta sem pregão em um ano, em 'MM-DD'
function semPregao(ano: number): string[] {
  const com = new Set(Array.from({ length: 12 }, (_, i) => pregoesDoMes(`${ano}-${String(i + 1).padStart(2, '0')}-01`)).flat())
  const out: string[] = []
  for (let d = new Date(Date.UTC(ano, 0, 1)); d.getUTCFullYear() === ano; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10)
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && !com.has(iso)) out.push(iso.slice(5))
  }
  return out
}

describe('os pregões da B3', () => {
  // as listas são as do calendário oficial (b3.com.br, Calendário de negociação), lidas em 16/12/2026
  it.each([
    [2024, ['01-01', '02-12', '02-13', '03-29', '05-01', '05-30', '11-15', '11-20', '12-24', '12-25', '12-31']],
    [2025, ['01-01', '03-03', '03-04', '04-18', '04-21', '05-01', '06-19', '11-20', '12-24', '12-25', '12-31']],
    [2026, ['01-01', '02-16', '02-17', '04-03', '04-21', '05-01', '06-04', '09-07', '10-12', '11-02', '11-20', '12-24', '12-25', '12-31']],
    [2027, ['01-01', '02-08', '02-09', '03-26', '04-21', '05-27', '09-07', '10-12', '11-02', '11-15', '12-24', '12-31']],
  ])('%i: os dias de semana sem negociação do calendário oficial', (ano, oficial) => {
    expect(semPregao(ano)).toEqual(oficial)
  })
  it('o último dia útil do ano não tem pregão, mesmo quando 31/12 cai no fim de semana', () => {
    expect(pregoesDoMes('2022-12-01').at(-1)).toBe('2022-12-29')   // 31/12/2022 foi sábado: a sexta 30/12 não teve
    expect(pregoesDoMes('2023-12-01').at(-1)).toBe('2023-12-28')   // 31/12/2023 foi domingo: a sexta 29/12 não teve
  })
  it('dezembro de 2026 tem 20 pregões, e não 23', () => {
    expect(pregoesDoMes('2026-12-01')).toHaveLength(20)
    expect(pregoesDoMes('2026-12-01').slice(-4)).toEqual(['2026-12-23', '2026-12-28', '2026-12-29', '2026-12-30'])
    expect(pregoesDoMes('2026-11-01')).toHaveLength(19)
  })
  it('conta os pregões do mês até um dia, inclusive; feriado e fim de semana ficam no pregão anterior', () => {
    expect(pregoesAte('2026-12-15')).toBe(11)
    expect(pregoesAte('2026-12-12')).toBe(9)    // sábado
    expect(pregoesAte('2026-12-25')).toBe(17)   // Natal: os mesmos de 23/12
    expect(pregoesAte('2026-12-31')).toBe(20)
    expect(pregoesAte('2026-11-02')).toBe(0)    // Finados, antes do primeiro pregão do mês
  })
})
