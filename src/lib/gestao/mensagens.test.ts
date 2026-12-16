import { describe, expect, it } from 'vitest'
import { horaDoNome, linkWhatsApp, mensagemGiro, momentoDaSubida } from './mensagens'

const semNbsp = (s: string) => s.replace(/ /g, ' ')

describe('horaDoNome', () => {
  it('lê a hora que a equipe põe no nome do arquivo', () => {
    expect(horaDoNome('Lotes 05-11-2026 parcial 12h20.xlsx')).toBe('12h20')
    expect(horaDoNome('Lotes 03-11-2026 parcial 14h.xlsx')).toBe('14h')
    expect(horaDoNome('Lotes 04-11-2026 parcial 15H45.xlsx')).toBe('15h45')
    expect(horaDoNome('lotes 13:40.xlsx')).toBe('13h40')
  })
  it('ignora nomes sem hora e horas impossíveis', () => {
    expect(horaDoNome('Lotes 05-11-2026 parcial.xlsx')).toBeNull()
    expect(horaDoNome('Lotes 05-11-2026.xlsx')).toBeNull()
    expect(horaDoNome('parcial 25h10.xlsx')).toBeNull()
    expect(horaDoNome(null)).toBeNull()
  })
})

describe('momentoDaSubida', () => {
  const agora = new Date('2026-11-10T16:02:00-03:00')
  it('usa a hora do nome do arquivo', () => {
    expect(momentoDaSubida('Lotes 10-11-2026 parcial 13h40.xlsx', '2026-11-10', '2026-11-10', agora)).toBe('parcial 13h40')
  })
  it('sem hora no nome, usa a hora da subida', () => {
    expect(momentoDaSubida('Lotes 10-11-2026 parcial.xlsx', '2026-11-10', '2026-11-10', agora)).toBe('parcial, subida às 16:02')
  })
  it('depois do pregão é o dia completo; dia anterior não tem momento', () => {
    expect(momentoDaSubida('Lotes 10-11-2026.xlsx', '2026-11-10', '2026-11-10', new Date('2026-11-10T18:45:00-03:00'))).toBe('dia completo')
    expect(momentoDaSubida('Lotes 09-11-2026.xlsx', '2026-11-09', '2026-11-10', agora)).toBeNull()
  })
})

describe('mensagemGiro', () => {
  const base = {
    corretora: 'BTG', dia: '2026-12-15', lotes: 7531, clientes: 55, receita: 1376.9, receitaMes: 16131.25,
    anterior: { mes: '2026-11-01', receita: 16866.74, inteiro: false },
  }
  it('traz só a data, os lotes, as contas, as receitas e o mesmo ponto do mês anterior', () => {
    expect(semNbsp(mensagemGiro(base))).toBe([
      '*Giro BTG · ter 15/12*',
      'Lotes: 7.531',
      'Contas ativas: 55',
      'Receita do dia: R$ 1.377',
      'Receita do mês: R$ 16.131 (−4,4%)',
      'Mesmo ponto de novembro: R$ 16.867',
    ].join('\n'))
  })
  it('acima do mês anterior leva o sinal de mais', () => {
    expect(semNbsp(mensagemGiro({ ...base, anterior: { ...base.anterior, receita: 8000 } }))).toContain('Receita do mês: R$ 16.131 (+101,6%)\nMesmo ponto de novembro: R$ 8.000')
  })
  it('no fim do mês a comparação diz que é com o mês inteiro', () => {
    const m = mensagemGiro({ ...base, dia: '2026-12-30', receitaMes: 30000, anterior: { mes: '2026-11-01', receita: 34925.28, inteiro: true } })
    expect(semNbsp(m)).toContain('Receita do mês: R$ 30.000 (−14,1%)\nNovembro inteiro: R$ 34.925')
  })
  it('sem mês anterior a linha da comparação não sai', () => {
    expect(semNbsp(mensagemGiro({ ...base, anterior: null }))).toBe(
      '*Giro BTG · ter 15/12*\nLotes: 7.531\nContas ativas: 55\nReceita do dia: R$ 1.377\nReceita do mês: R$ 16.131',
    )
  })
})

describe('linkWhatsApp', () => {
  it('codifica o texto para o wa.me', () => {
    expect(linkWhatsApp('*Giro*\nR$ 1')).toBe('https://wa.me/?text=*Giro*%0AR%24%201')
  })
})
