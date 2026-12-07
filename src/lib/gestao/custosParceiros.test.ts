import { describe, expect, it } from 'vitest'
import { SEM_CUSTOS, contaDoMesParceiro, notaDoMes, pctsDoMes, type CustoPct, type CustosParceiros } from './custosParceiros'
import { TOTAIS_VAZIOS, type TotaisReceita } from './participacao'

const PCTS: CustoPct[] = [
  { corretora: 'GENIAL', vigencia: '2026-12-01', ordem: 1, item: 'Genial', pct: 30 },
  { corretora: 'GENIAL', vigencia: '2026-12-01', ordem: 2, item: 'ISS', pct: 1.5 },
  { corretora: 'GENIAL', vigencia: '2026-12-01', ordem: 3, item: 'Despesa financeira', pct: 0.3426 },
  { corretora: 'GENIAL', vigencia: '2026-12-01', ordem: 4, item: 'Impostos (retidos)', pct: 23.9315 },
  { corretora: 'GENIAL', vigencia: '2026-12-01', ordem: 5, item: 'Despesas adm. e de pessoal', pct: 6.0925 },
]
const genial = (parteCorretagem: number, parteZeragem: number, parteIncentivo: number): TotaisReceita =>
  ({ ...TOTAIS_VAZIOS, parteCorretagem, parteZeragem, parteIncentivo, total: parteCorretagem + parteZeragem + parteIncentivo })
const custos = (extra: Partial<CustosParceiros> = {}): CustosParceiros => ({ instalado: true, fechamentos: [], pcts: PCTS, doMes: [], ...extra })

describe('custos dos parceiros', () => {
  it('os percentuais valem a partir da vigência', () => {
    expect(pctsDoMes(PCTS, 'GENIAL', '2026-11-01')).toEqual([])
    expect(pctsDoMes(PCTS, 'GENIAL', '2027-01-01').map(p => p.item)).toEqual(['Genial', 'ISS', 'Despesa financeira', 'Impostos (retidos)', 'Despesas adm. e de pessoal'])
    expect(pctsDoMes(PCTS, 'BTG', '2027-01-01')).toEqual([])
  })

  it('refaz o extrato do Gustavo Gott quando a receita é a mesma', () => {
    // extrato: receita R$ 5.181,15, plataforma R$ 725,71 → repasse R$ 625,02 + metade do incentivo R$ 450,00
    const c = contaDoMesParceiro({ parceiro: 'Gustavo Gott', mes: '2026-12-01', genial: genial(2216.33, 374.25, 450), pctBase: 50, outros: 0, btg: 0,
      custos: custos({ doMes: [{ parceiro: 'Gustavo Gott', corretora: 'GENIAL', mes: '2026-12-01', item: 'Plataforma', valor: 725.71 }] }) })
    expect(c.custos.map(x => x.valor)).toEqual([777.17, 38.86, 8.88, 619.96, 157.83, 362.86])
    expect(c.repasse).toBeCloseTo(625.02, 1)
    expect(c.total).toBeCloseTo(1075.02, 1)
  })

  it('o incentivo e o BTG não pagam custo; o repasse nunca fica negativo', () => {
    const c = contaDoMesParceiro({ parceiro: 'Yallon', mes: '2026-12-01', genial: genial(79, 0, 0), pctBase: 50, outros: 0, btg: 177.89,
      custos: custos({ doMes: [{ parceiro: 'Yallon', corretora: 'GENIAL', mes: '2026-12-01', item: 'Plataforma', valor: 88.52 }] }) })
    expect(c.repasse).toBe(0)
    expect(c.total).toBe(177.89)
    expect(c.bruto).toBe(256.89)
  })

  it('antes da vigência e sem custo em reais, nada muda', () => {
    const c = contaDoMesParceiro({ parceiro: 'Fernando Beto', mes: '2026-11-01', genial: genial(7928.85, 103.13, 2500), pctBase: 50, outros: 0, btg: 0, custos: custos() })
    expect(c.comCustos).toBe(false)
    expect(c.total).toBe(10531.98)
    expect(contaDoMesParceiro({ parceiro: 'X', mes: '2027-01-01', genial: genial(100, 0, 0), pctBase: 50, outros: 0, btg: 0, custos: SEM_CUSTOS }).total).toBe(100)
  })

  it('o mês fechado vale o valor pago, no lugar da Genial e do BTG', () => {
    const fechamentos = [{ parceiro: 'Fernando Beto', mes: '2026-11-01', valor: 3272.91, linhas: [], observacao: null }]
    const c = contaDoMesParceiro({ parceiro: 'fernando beto', mes: '2026-11-01', genial: genial(7928.85, 103.13, 2500), pctBase: 50, outros: 0, btg: 12, custos: custos({ fechamentos }) })
    expect(c.total).toBe(3272.91)
    expect(c.bruto).toBe(10543.98)
    expect(notaDoMes(c, v => v.toFixed(2))).toBe('fechado no valor pago · pela regra seria 10543.98')
  })
})
