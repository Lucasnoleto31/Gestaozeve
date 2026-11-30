import { describe, expect, it } from 'vitest'
import { diaDoNomeBovespa, ehArquivoBovespa, emGrupos, lerBovespa, montarEnvio, volumeBovespa, type ArquivoBovespa } from './bovespaArquivo'

// Dado inventado no formato do arquivo BOVESPA da Genial (14 colunas; o volume com ponto decimal e sobra de ponto
// flutuante, como vem no arquivo)
const CAB = ['ID_CLIENTE', 'CD_CONTA_COM_DIGITO', 'TP_PESSOA', 'SUPER_PNP', 'ID_ASSESSOR_HISTORICO', 'ID_FILIAL_HISTORICO', 'ATIVO', 'MODO',
  'TOTAL_VOLUME', 'PLATAFORMA', 'CLASSIFICACAO_ANBIMA', 'DATA_OPERACAO', 'NOME_ASSESSOR_HISTORICO', 'NOME_CLIENTE']
const linha = (conta: string, ativo: string, modo: string, volume: string, classe: string, data: string, assessor: string, nome: string) =>
  ['900' + conta.slice(-3), conta, 'PF', 'SP', '77', '5', ativo, modo, volume, 'PLATAFORMA X', classe, data, assessor, nome]

describe('lerBovespa', () => {
  it('lê o dia, tira o dígito da conta, arredonda o volume com ponto decimal e descarta a linha sem ativo', () => {
    const r = lerBovespa([
      CAB,
      linha('1234567', 'petr4', 'dma', '355.96000000000004', 'Ação', '2026-11-03', 'ZEVE INVESTIMENTOS 9', 'Cliente Inventado Um'),
      linha('1234567', 'PETRK350', 'MESA/ZERAGEM', '644.0', 'Derivativo ação', '2026-11-03', 'ZEVE INVESTIMENTOS 9', 'Cliente Inventado Um'),
      linha('00098765', 'ABCD34', 'DMA', '32.989999999999995', 'BDR', '2026-11-03', 'Assessora Inventada', 'Cliente Inventado Dois'),
      linha('5550001', '', 'DMA', '10.0', 'Ação', '2026-11-03', 'ZEVE INVESTIMENTOS 1', 'Cliente Inventado Tres'),
      linha('5550001', 'VALE3', 'DMA', '10.0', 'Ação', '', 'ZEVE INVESTIMENTOS 1', 'Cliente Inventado Tres'),
      [null, null, null],
    ], 'BOVESPA_20261103.csv')
    if (!r.ok) throw new Error(r.erro)
    expect(r.dia).toBe('2026-11-03')
    expect(r.linhas).toHaveLength(3)
    expect(r.descartadas).toBe(2)
    expect(r.linhas[0]).toEqual({
      data: '2026-11-03', conta: '123456', conta_digito: '1234567', id_cliente: '900567', nome_cliente: 'Cliente Inventado Um', ativo: 'PETR4',
      classe_anbima: 'Ação', volume: 355.96, assessor: 'ZEVE INVESTIMENTOS 9', id_assessor: '77', modo: 'DMA',
    })
    expect(r.linhas.map(l => [l.conta, l.volume])).toEqual([['123456', 355.96], ['123456', 644], ['0009876', 32.99]])
    expect(r.contas).toBe(2)
    expect(r.volume).toBe(1032.95)
    expect(r.aviso).toBeNull()
  })

  it('volume: ponto é casa decimal (nunca milhar), vírgula é o formato brasileiro, número vale como veio', () => {
    expect(volumeBovespa('644.0')).toBe(644)
    expect(volumeBovespa('1.234')).toBe(1.23)
    expect(volumeBovespa('1.234,56')).toBe(1234.56)
    expect(volumeBovespa(1500.256)).toBe(1500.26)
    expect(volumeBovespa('')).toBe(0)
    expect(volumeBovespa(null)).toBe(0)
  })

  it('arquivo só com o cabeçalho é o dia sem negócio, pelo nome do arquivo', () => {
    const r = lerBovespa([CAB], 'BOVESPA_20261101.csv')
    if (!r.ok) throw new Error(r.erro)
    expect(r).toMatchObject({ dia: '2026-11-01', linhas: [], contas: 0, volume: 0, descartadas: 0 })
    // sem negócio e sem o dia no nome não dá para saber o dia
    expect(lerBovespa([CAB], 'novembro.csv')).toMatchObject({ ok: false, naoEhBovespa: false })
  })

  it('o dia pelo nome do arquivo: só data de calendário; com negócios, vale DATA_OPERACAO e o nome diferente vira aviso', () => {
    expect(diaDoNomeBovespa('BOVESPA_20261127.csv')).toBe('2026-11-27')
    expect(diaDoNomeBovespa('BOVESPA_20261127 (1).csv')).toBe('2026-11-27')
    expect(diaDoNomeBovespa('BOVESPA_20261131.csv')).toBeNull()
    expect(diaDoNomeBovespa('lotes.csv')).toBeNull()
    const r = lerBovespa([CAB, linha('1234567', 'PETR4', 'DMA', '1.5', 'Ação', '03/11/2026', 'ZEVE INVESTIMENTOS 9', 'Cliente Inventado Um')], 'BOVESPA_20261104.csv')
    if (!r.ok) throw new Error(r.erro)
    expect(r.dia).toBe('2026-11-03')
    expect(r.aviso).toContain('04/11')
    // um arquivo é um dia
    expect(lerBovespa([CAB, linha('1234567', 'PETR4', 'DMA', '1', 'Ação', '2026-11-03', 'Z', 'C'), linha('1234567', 'PETR4', 'DMA', '1', 'Ação', '2026-11-04', 'Z', 'C')], 'x.csv').ok).toBe(false)
  })

  it('reconhece o arquivo pelo cabeçalho: o export de lotes não é Bovespa', () => {
    const lotes = [['ID_CLIENTE', 'CD_CONTA_COM_DIGITO', 'TP_PESSOA', 'DATA_CONTRATO', 'ATIVO', 'MODO', 'QTD_CONTRATOS', 'PLATAFORMA', 'NOME_ASSESSOR_HISTORICO', 'NOME_CLIENTE']]
    expect(ehArquivoBovespa(lotes)).toBe(false)
    expect(ehArquivoBovespa([CAB])).toBe(true)
    expect(lerBovespa(lotes, 'BOVESPA_20261103.csv')).toMatchObject({ ok: false, naoEhBovespa: true })
  })
})

describe('montarEnvio / emGrupos', () => {
  const dia = (nome: string, data: string): ArquivoBovespa => ({ nome, leitura: { ok: true, dia: data, linhas: [], contas: 0, volume: 0, descartadas: 0, aviso: null } })
  it('um arquivo por dia: o dia repetido e o dia depois de hoje ficam de fora; os grupos não dividem um dia', () => {
    const e = montarEnvio([
      dia('BOVESPA_20261104.csv', '2026-11-04'), dia('BOVESPA_20261103.csv', '2026-11-03'), dia('BOVESPA_20261103 (1).csv', '2026-11-03'),
      dia('BOVESPA_20261201.csv', '2026-12-01'), { nome: 'lotes.csv', leitura: { ok: false, erro: 'x', naoEhBovespa: true } },
    ], '2026-11-30')
    expect(e.dias.map(d => d.data)).toEqual(['2026-11-04'])
    expect(e.repetidos).toEqual([{ data: '2026-11-03', nomes: ['BOVESPA_20261103.csv', 'BOVESPA_20261103 (1).csv'] }])
    expect(e.depoisDeHoje.map(a => a.nome)).toEqual(['BOVESPA_20261201.csv'])
    const g = emGrupos([{ linhas: [1, 2, 3] }, { linhas: [1, 2] }, { linhas: [] }, { linhas: [1] }], 5, 4)
    expect(g.map(x => x.map(d => d.linhas.length))).toEqual([[3], [2, 0, 1]])
    expect(emGrupos(Array.from({ length: 12 }, () => ({ linhas: [] }))).map(x => x.length)).toEqual([5, 5, 2])
  })
})
