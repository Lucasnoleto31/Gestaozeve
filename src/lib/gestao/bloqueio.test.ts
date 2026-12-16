import { describe, expect, it } from 'vitest'
import { bloqueadoNoDia, bloqueioAberto, bloqueioNoMes, diaParaGravar, inicioSugerido, primeiroDiaAberto, type Bloqueio } from './bloqueio'

const aberto: Bloqueio = { desde: '2026-12-14', volta_em: null }
const fechado: Bloqueio = { desde: '2026-12-01', volta_em: '2026-12-04' }
// set, out e nov/26 fechados com o BTG: o que ainda muda começa em 01/12/2026
const LIMITE = '2026-12-01', HOJE = '2026-12-16'
const gravar = (e: Partial<Parameters<typeof diaParaGravar>[0]>) =>
  diaParaGravar({ grupo: 'Bloqueado', dia: null, aberto: null, migracao: null, limite: LIMITE, hoje: HOJE, corretora: 'BTG', ...e })

describe('dias bloqueados', () => {
  it('vale do primeiro dia até a véspera da volta; sem volta, segue bloqueado', () => {
    expect(['2026-11-30', '2026-12-01', '2026-12-03', '2026-12-04'].map(d => bloqueadoNoDia([fechado], d))).toEqual([false, true, true, false])
    expect(bloqueadoNoDia([aberto], '2026-12-13')).toBe(false)
    expect(bloqueadoNoDia([aberto], '2027-03-01')).toBe(true)
    expect(bloqueadoNoDia([], '2026-12-14')).toBe(false)
  })
  it('o bloqueio aberto é o que não tem volta', () => {
    expect(bloqueioAberto([fechado, aberto])).toEqual(aberto)
    expect(bloqueioAberto([fechado])).toBeNull()
  })
})

describe('o dia sugerido ao marcar Bloqueado', () => {
  it('é a migração, e nunca antes do período em aberto', () => {
    expect(primeiroDiaAberto(['2026-09-01', '2026-11-01', '2026-10-01'])).toBe(LIMITE)
    expect(primeiroDiaAberto(['2026-12-01'])).toBe('2027-01-01')
    expect(primeiroDiaAberto([])).toBeNull()
    expect(inicioSugerido('2026-12-14', LIMITE, HOJE)).toBe('2026-12-14')
    expect(inicioSugerido('2026-10-27', LIMITE, HOJE)).toBe(LIMITE)
    expect(inicioSugerido(null, LIMITE, HOJE)).toBe(LIMITE)
  })
  it('sem fechamento na corretora (Genial), o começo do mês corrente: o histórico não zera sozinho', () => {
    expect(inicioSugerido('2023-05-10', null, HOJE)).toBe('2026-12-01')
    expect(inicioSugerido('2026-12-10', null, HOJE)).toBe('2026-12-10')
  })
  it('nunca depois de hoje', () => {
    expect(inicioSugerido('2026-12-20', LIMITE, HOJE)).toBe(HOJE)
    expect(inicioSugerido(null, '2027-01-01', HOJE)).toBe(HOJE)
  })
})

describe('o que vai para o banco ao salvar a ficha', () => {
  it('sem bloqueio aberto e sem marcar Bloqueado, nada muda nos dias', () => {
    expect(gravar({ grupo: 'Vinculado' })).toBeNull()
    expect(gravar({ grupo: null, dia: '2026-12-10' })).toBeNull()
  })
  it('marcar Bloqueado grava o dia escolhido; sem dia, a sugestão', () => {
    expect(gravar({ dia: '2026-12-10' })).toBe('2026-12-10')
    expect(gravar({ migracao: '2026-12-14' })).toBe('2026-12-14')
  })
  it('salvar a ficha de quem já está bloqueado não mexe nos dias; trocar a data, sim', () => {
    expect(gravar({ aberto })).toBeNull()
    expect(gravar({ aberto, dia: '2026-12-14' })).toBeNull()
    expect(gravar({ aberto, dia: '2026-12-11' })).toBe('2026-12-11')
  })
  it('sair do bloqueio grava o dia da volta; sem dia, hoje', () => {
    expect(gravar({ aberto, grupo: 'Vinculado', dia: '2026-12-15' })).toBe('2026-12-15')
    expect(gravar({ aberto, grupo: null })).toBe(HOJE)
    expect(gravar({ aberto, grupo: 'Vinculado', dia: '2026-12-17' })).toBe('2026-12-17')
  })
  it('o mês já fechado com a corretora não muda', () => {
    const antigo: Bloqueio = { desde: '2026-11-24', volta_em: null }
    expect(() => gravar({ dia: '2026-11-24' })).toThrow('nov/26 já foi fechado com o BTG: escolha um dia a partir de 01/12/2026')
    expect(() => gravar({ aberto: antigo, dia: '2026-12-02' })).toThrow('começou em nov/26, mês já fechado com o BTG')
    expect(() => gravar({ aberto: antigo, grupo: 'Vinculado', dia: '2026-11-30' })).toThrow('já foi fechado')
    expect(gravar({ aberto: antigo, dia: '2026-11-24' })).toBeNull()
    expect(gravar({ aberto: antigo, grupo: 'Vinculado', dia: '2026-12-10' })).toBe('2026-12-10')
    // sem fechamento na corretora, a data antiga vale: quem digita é quem sabe
    expect(gravar({ limite: null, dia: '2026-11-24' })).toBe('2026-11-24')
  })
  it('recusa dia vazio, dia depois de hoje e volta longe demais', () => {
    expect(() => gravar({ dia: '' })).toThrow('Informe desde que dia')
    expect(() => gravar({ aberto, grupo: 'Vinculado', dia: '' })).toThrow('Informe o dia em que a receita volta')
    expect(() => gravar({ dia: '2026-12-17' })).toThrow('não pode ser depois de hoje')
    expect(() => gravar({ aberto, grupo: 'Vinculado', dia: '2027-12-16' })).toThrow('confira a data')
  })
})

describe('o motivo ao lado da receita do mês', () => {
  it('diz desde quando, ou de quando a quando, só no mês em que houve bloqueio', () => {
    expect(bloqueioNoMes([aberto], '2026-12-01')).toBe('grupo bloqueado: sem receita desde 14/12')
    expect(bloqueioNoMes([aberto], '2027-01-01')).toBe('grupo bloqueado: sem receita desde 14/12')
    expect(bloqueioNoMes([aberto], '2026-11-01')).toBeNull()
    expect(bloqueioNoMes([fechado], '2026-12-01')).toBe('grupo bloqueado: sem receita de 01/12 a 03/12')
    expect(bloqueioNoMes([{ desde: '2026-12-14', volta_em: '2026-12-15' }], '2026-12-01')).toBe('grupo bloqueado: sem receita em 14/12')
    expect(bloqueioNoMes([fechado], '2027-01-01')).toBeNull()
    expect(bloqueioNoMes([{ desde: '2026-11-10', volta_em: '2026-12-01' }], '2026-12-01')).toBeNull()
    expect(bloqueioNoMes([], '2026-12-01')).toBeNull()
  })
})
