// O arquivo BOVESPA da Genial: os negócios em ações de um dia, lidos no navegador antes de gravar (tela Importar ›
// "Bovespa (ações)"). Puro: navegador, servidor e testes (bovespaArquivo.test.ts).
//
// Lucas, 27/11/2026: "Ação é volume financeiro em R$, não é lote. Guarde em tabela própria e nunca some em lotes
// [...]" e "Mesmo comportamento das outras importações: entra no Histórico, dá pra desfazer, subir o mesmo arquivo
// de novo não duplica, e conta sem cliente vai pra lista de vincular." Em 30/11 chegaram os 27 arquivos de
// novembro ("todos os lotes de bovespa no mês da Genial").
//
// O arquivo: BOVESPA_AAAAMMDD.csv, um por dia, separado por ";", com 14 colunas (ID_CLIENTE;CD_CONTA_COM_DIGITO;
// TP_PESSOA;SUPER_PNP;ID_ASSESSOR_HISTORICO;ID_FILIAL_HISTORICO;ATIVO;MODO;TOTAL_VOLUME;PLATAFORMA;
// CLASSIFICACAO_ANBIMA;DATA_OPERACAO;NOME_ASSESSOR_HISTORICO;NOME_CLIENTE). O dia sem negócio (fim de semana,
// feriado) vem só com o cabeçalho: o dia sai do nome do arquivo e também fica registrado como lançado.
// TOTAL_VOLUME vem com ponto decimal e sobra de conta de ponto flutuante ("644.0", "355.96000000000004"); o
// numeroBR leria "1.234" como milhar, então a leitura do volume aqui é própria, arredondada a centavos.
import type { Corretora } from '@/lib/corretoras'
import { normalizarChave } from '@/lib/texto'
import { diaMes } from './carteira'
import { dataBR, digitos, numeroBR, texto } from './planilhas'

// Só a Genial manda o arquivo BOVESPA: no BTG as ações já vêm no relatório de lotes
export const temImportacaoBovespa = (c: Corretora) => c === 'GENIAL'

// Uma linha no formato que a importar_bovespa (S65) espera. conta = sem o dígito verificador (como o cadastro da
// Genial guarda); conta_digito = o número inteiro. O assessor vai como veio: o banco normaliza (assessor_norm).
export type LinhaBovespaArquivo = {
  data: string
  conta: string
  conta_digito: string
  id_cliente: string
  nome_cliente: string
  ativo: string
  classe_anbima: string
  volume: number
  assessor: string
  id_assessor: string
  modo: string
}

// dia = DATA_OPERACAO (arquivo sem negócio: a data do nome); contas e volume do dia; descartadas = linhas sem
// ativo ou sem data, que não entram; aviso = o nome do arquivo diz outro dia. naoEhBovespa = o cabeçalho não é o
// do arquivo BOVESPA (o arquivo fica de fora sem ser um erro de leitura).
export type LeituraBovespa =
  | { ok: true; dia: string; linhas: LinhaBovespaArquivo[]; contas: number; volume: number; descartadas: number; aviso: string | null }
  | { ok: false; erro: string; naoEhBovespa: boolean }
export type LeituraBovespaOk = Extract<LeituraBovespa, { ok: true }>

type Campo = keyof Omit<LinhaBovespaArquivo, 'conta'>
const MAPA: Record<Campo, string[]> = {
  conta_digito: ['cd conta com digito'],
  volume: ['total volume'],
  classe_anbima: ['classificacao anbima'],
  data: ['data operacao'],
  ativo: ['ativo'],
  id_cliente: ['id cliente'],
  nome_cliente: ['nome cliente'],
  assessor: ['nome assessor historico', 'nome assessor'],
  id_assessor: ['id assessor historico', 'id assessor'],
  modo: ['modo'],
}
// as três colunas que só o arquivo BOVESPA tem juntas: é por elas que o arquivo é reconhecido
const ASSINATURA = ['cd conta com digito', 'total volume', 'classificacao anbima']
export const COLUNAS_BOVESPA = 'CD_CONTA_COM_DIGITO, TOTAL_VOLUME e CLASSIFICACAO_ANBIMA'

const chaves = (linha: unknown) => (Array.isArray(linha) ? linha : []).map(h => normalizarChave(String(h ?? '')))

// A linha do cabeçalho (até a 15ª, como nos outros exports) ou -1 quando não é o arquivo BOVESPA
function linhaDoCabecalho(raw: unknown[][]): number {
  for (let i = 0; i < Math.min(raw?.length ?? 0, 15); i++) {
    const hs = chaves(raw[i])
    if (ASSINATURA.every(a => hs.includes(a))) return i
  }
  return -1
}

// O importador comum usa isto para mandar o arquivo para o bloco certo
export const ehArquivoBovespa = (raw: unknown[][]) => linhaDoCabecalho(raw) >= 0

// 'BOVESPA_20261103.csv' → '2026-11-03' (só uma data que existe no calendário)
export function diaDoNomeBovespa(nome: string): string | null {
  const m = /BOVESPA_(\d{4})(\d{2})(\d{2})/i.exec(nome)
  if (!m) return null
  const iso = `${m[1]}-${m[2]}-${m[3]}`
  const d = new Date(`${iso}T12:00:00Z`)
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null
}

// TOTAL_VOLUME em R$, arredondado a centavos. Com ponto e sem vírgula ("644.0", "32.989999999999995") o ponto é
// a casa decimal; com vírgula é o formato brasileiro ("1.234,56"); número (planilha salva no Excel) vale como veio.
export function volumeBovespa(v: unknown): number {
  const n = typeof v === 'number' ? v : (() => {
    const s = String(v ?? '').trim().replace(/\s/g, '').replace(/^R\$/i, '')
    if (!s) return 0
    return /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(s) ? parseFloat(s) : numeroBR(s)
  })()
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

// A conta de uma linha para contar contas distintas (sem conta: o ID_CLIENTE)
const chaveConta = (l: Pick<LinhaBovespaArquivo, 'conta' | 'conta_digito' | 'id_cliente'>) =>
  l.conta_digito || l.conta || (l.id_cliente ? `ID:${l.id_cliente}` : '?')
export const contasDistintas = (linhas: readonly LinhaBovespaArquivo[]) => new Set(linhas.map(chaveConta)).size
// soma em centavos inteiros: somar os reais um a um acumula o erro do ponto flutuante
export const somaVolume = (linhas: readonly { volume: number }[]) => linhas.reduce((s, l) => s + Math.round(l.volume * 100), 0) / 100

export function lerBovespa(raw: unknown[][], nomeArquivo = ''): LeituraBovespa {
  const h = linhaDoCabecalho(raw)
  if (h < 0) return { ok: false, naoEhBovespa: true, erro: `não é um arquivo de Bovespa (faltam as colunas ${COLUNAS_BOVESPA})` }
  const hs = chaves(raw[h])
  const idx: Partial<Record<Campo, number>> = {}
  for (const c of Object.keys(MAPA) as Campo[]) {
    const i = hs.findIndex(x => MAPA[c].includes(x))
    if (i >= 0) idx[c] = i
  }
  const faltam = [idx.ativo === undefined ? 'ATIVO' : null, idx.data === undefined ? 'DATA_OPERACAO' : null].filter(Boolean)
  if (faltam.length) return { ok: false, naoEhBovespa: false, erro: `falta${faltam.length > 1 ? 'm as colunas' : ' a coluna'} ${faltam.join(' e ')}` }
  const g = (row: unknown[], c: Campo) => (idx[c] === undefined ? undefined : row[idx[c]!])

  const linhas: LinhaBovespaArquivo[] = []
  let descartadas = 0
  for (const row of raw.slice(h + 1)) {
    if (!Array.isArray(row) || !row.some(c => c !== null && c !== undefined && String(c).trim() !== '')) continue
    const data = dataBR(g(row, 'data'))
    const ativo = texto(g(row, 'ativo')).toUpperCase()
    if (!data || !ativo) { descartadas++; continue }
    const contaDigito = digitos(g(row, 'conta_digito'))
    linhas.push({
      data,
      conta: contaDigito.length > 1 ? contaDigito.slice(0, -1) : '',   // sem o dígito verificador, como o cadastro guarda
      conta_digito: contaDigito,
      id_cliente: texto(g(row, 'id_cliente')),
      nome_cliente: texto(g(row, 'nome_cliente')),
      ativo,
      classe_anbima: texto(g(row, 'classe_anbima')),
      volume: volumeBovespa(g(row, 'volume')),
      assessor: texto(g(row, 'assessor')),
      id_assessor: texto(g(row, 'id_assessor')),
      modo: texto(g(row, 'modo')).toUpperCase(),
    })
  }

  // um arquivo é um dia: o Desfazer e a troca de um dia novo pelo antigo são por dia
  const dias = [...new Set(linhas.map(l => l.data))].sort()
  if (dias.length > 1) return { ok: false, naoEhBovespa: false, erro: `traz ${dias.length} dias (de ${diaMes(dias[0])} a ${diaMes(dias[dias.length - 1])}); suba um arquivo por dia` }
  const doNome = diaDoNomeBovespa(nomeArquivo)
  const dia = dias[0] ?? doNome
  if (!dia) return { ok: false, naoEhBovespa: false, erro: 'não tem negócios nem o dia no nome (BOVESPA_AAAAMMDD.csv): não dá para saber de que dia ele é' }
  const aviso = doNome && dias[0] && doNome !== dias[0] ? `o nome diz ${diaMes(doNome)}, mas os negócios são de ${diaMes(dias[0])}; vale o dia dos negócios` : null
  return { ok: true, dia, linhas, contas: contasDistintas(linhas), volume: somaVolume(linhas), descartadas, aviso }
}

// ── Vários arquivos de uma vez ─────────────────────────────────────────────────
export type ArquivoBovespa = { nome: string; leitura: LeituraBovespa }
// um dia que vai ser gravado (é também o que a ação do servidor recebe)
export type DiaDoEnvio = { nome: string; data: string; linhas: LinhaBovespaArquivo[]; descartadas: number }
export type EnvioBovespa = {
  dias: (DiaDoEnvio & { contas: number; volume: number })[]   // um por dia, em ordem
  repetidos: { data: string; nomes: string[] }[]              // dias com mais de um arquivo: nenhum deles entra
  depoisDeHoje: ArquivoBovespa[]                              // dia depois de hoje: fica de fora
}

// Os arquivos escolhidos juntos: um por dia. Dois arquivos do mesmo dia não entram (não dá para saber qual vale) e
// o dia depois de hoje também não; os que não são de Bovespa ou não se leem ficam de fora (a tela avisa cada um).
export function montarEnvio(arquivos: readonly ArquivoBovespa[], hoje: string): EnvioBovespa {
  const porDia = new Map<string, { nome: string; leitura: LeituraBovespaOk }[]>()
  const depoisDeHoje: ArquivoBovespa[] = []
  for (const a of arquivos) {
    if (!a.leitura.ok) continue
    if (a.leitura.dia > hoje) { depoisDeHoje.push(a); continue }
    porDia.set(a.leitura.dia, [...(porDia.get(a.leitura.dia) ?? []), { nome: a.nome, leitura: a.leitura }])
  }
  const out: EnvioBovespa = { dias: [], repetidos: [], depoisDeHoje }
  for (const [data, lista] of [...porDia].sort(([a], [b]) => a.localeCompare(b))) {
    if (lista.length > 1) { out.repetidos.push({ data, nomes: lista.map(a => a.nome) }); continue }
    const { nome, leitura: l } = lista[0]
    out.dias.push({ nome, data, linhas: l.linhas, descartadas: l.descartadas, contas: l.contas, volume: l.volume })
  }
  return out
}

// Os dias em grupos, cada grupo uma chamada ao servidor: poucos dias e poucos negócios por vez (o corpo da
// requisição tem limite e a gravação de cada dia são algumas idas ao banco). Um dia nunca se divide.
export const DIAS_POR_ENVIO = 5
export const NEGOCIOS_POR_ENVIO = 4000
export function emGrupos<T extends { linhas: readonly unknown[] }>(dias: readonly T[], maxDias = DIAS_POR_ENVIO, maxLinhas = NEGOCIOS_POR_ENVIO): T[][] {
  const out: T[][] = []
  let atual: T[] = [], n = 0
  for (const d of dias) {
    if (atual.length && (atual.length >= maxDias || n + d.linhas.length > maxLinhas)) { out.push(atual); atual = []; n = 0 }
    atual.push(d)
    n += d.linhas.length
  }
  if (atual.length) out.push(atual)
  return out
}
