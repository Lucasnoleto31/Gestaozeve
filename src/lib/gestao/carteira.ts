// Posição e saldo em conta por dia (S68). Lucas, 27/11/2026: "vamos procurar oportunidades para quem está com o
// saldo na corretora, e queremos ver essa evolução diaria se o saldo está aumentando ou diminuindo da nossa base."
// Aqui ficam as classes, os rótulos, quem importa a posição e as contas das telas (Importar › Posição e saldo do
// BTG, Clientes › Carteira e a aba Carteira da ficha). Puro: navegador, servidor e testes.
//
// O saldo em conta vem do Saldo em CC (D0), que só lista quem tem saldo: quem não está no arquivo do dia tem saldo
// zero. O patrimônio (PL) e as classes vêm da Base BTG; o que o PL tiver além da soma das classes vira "Outros".
import type { Corretora } from '@/lib/corretoras'
import { fmtBRL, fmtBRL2, fmtNum, fmtPct } from '@/lib/format'

export const CLASSES_CARTEIRA = ['saldo', 'pl', 'conta_corrente', 'fundos', 'renda_fixa', 'renda_variavel', 'previdencia', 'derivativos', 'transito', 'cripto'] as const
export type ClasseCarteira = (typeof CLASSES_CARTEIRA)[number]
export const ehClasseCarteira = (v: unknown): v is ClasseCarteira => (CLASSES_CARTEIRA as readonly string[]).includes(String(v))
// as classes que compõem o patrimônio, na ordem da Base BTG
export const CLASSES_DO_PL = ['conta_corrente', 'fundos', 'renda_fixa', 'renda_variavel', 'previdencia', 'derivativos', 'transito', 'cripto'] as const satisfies readonly ClasseCarteira[]
export type ClasseDoPl = (typeof CLASSES_DO_PL)[number]
export const ROTULO_CLASSE: Record<ClasseCarteira | 'outros', string> = {
  saldo: 'Saldo em conta', pl: 'Patrimônio', conta_corrente: 'Conta corrente', fundos: 'Fundos', renda_fixa: 'Renda fixa', renda_variavel: 'Renda variável',
  previdencia: 'Previdência', derivativos: 'Derivativos', transito: 'Valor em trânsito', cripto: 'Criptoativos', outros: 'Outros',
}

// Corretoras cuja posição entra por arquivo: hoje só o BTG (Base BTG, PL Total e Saldo em CC D0). A Genial entra
// quando o arquivo dela (DIVERSIFICADOR) chegar.
export const temPosicao = (c: Corretora) => c === 'BTG'

// ── Os arquivos ────────────────────────────────────────────────────────────────
export type ArquivoPosicao = 'base' | 'pl' | 'saldo'
// as classes que cada arquivo traz: gravar um dia troca, naquele dia, só essas classes
export const CLASSES_DO_ARQUIVO: Record<ArquivoPosicao, readonly ClasseCarteira[]> = { saldo: ['saldo'], pl: ['pl'], base: ['pl', ...CLASSES_DO_PL] }
export const ROTULO_ARQUIVO: Record<ArquivoPosicao, string> = { saldo: 'Saldo em conta (D0)', base: 'Patrimônio por classe (Base BTG)', pl: 'Patrimônio (PL Total)' }
// o nome da planilha como o BTG manda, para as frases
export const NOME_ARQUIVO: Record<ArquivoPosicao, string> = { saldo: 'Saldo em CC (D0)', base: 'Base BTG', pl: 'PL Total' }
// um valor para gravar: a conta só com dígitos e sem os zeros à esquerda
export type ValorCarteira = { conta: string; classe: ClasseCarteira; valor: number }
export const contaSemZeros = (v: string) => v.replace(/\D/g, '').replace(/^0+/, '')

// Os arquivos escolhidos juntos para um dia: o PL Total é o mesmo PL da Base (se vierem os dois, vale a Base) e
// dois arquivos do mesmo tipo no mesmo dia não se misturam
export type EscolhaDeArquivo = { nome: string; tipo: ArquivoPosicao }
export function arquivosDoDia(arqs: EscolhaDeArquivo[]): { usar: EscolhaDeArquivo[]; ignorados: { nome: string; motivo: string }[]; erro: string | null } {
  const porTipo = new Map<ArquivoPosicao, EscolhaDeArquivo[]>()
  for (const a of arqs) porTipo.set(a.tipo, [...(porTipo.get(a.tipo) ?? []), a])
  const repetido = [...porTipo.entries()].find(([, v]) => v.length > 1)
  if (repetido) return { usar: [], ignorados: [], erro: `Duas planilhas do tipo ${NOME_ARQUIVO[repetido[0]]}: ${repetido[1].map(a => a.nome).join(' e ')}. Escolha uma só por dia.` }
  const ignorados = porTipo.has('base') ? (porTipo.get('pl') ?? []).map(a => ({ nome: a.nome, motivo: 'o PL já vem na Base BTG' })) : []
  return { usar: arqs.filter(a => !(a.tipo === 'pl' && porTipo.has('base'))), ignorados, erro: null }
}

// ── O que as leituras do banco devolvem (S68) ──────────────────────────────────
// carteira_por_dia: a base inteira, um total por dia e classe
export type DiaCarteira = {
  data: string; classe: ClasseCarteira; valor: number; contas: number; positivos: number; valorPositivo: number; negativos: number; semCliente: number; valorSemCliente: number
}
// carteira_clientes: por cliente e classe, o último dia até a data pedida e o dia anterior a ele
export type LinhaCarteiraCliente = { cliente_id: string; classe: ClasseCarteira; data: string; valor: number; data_anterior: string | null; valor_anterior: number | null }
// carteira_do_cliente: os valores de um cliente dia a dia
export type ValorDoDia = { data: string; classe: ClasseCarteira; valor: number }

type Ponto = { data: string; valor: number }
export type SerieDaCarteira = { data: string; saldo: number | null; pl: number | null }[]

// os dias com saldo ou PL (até a data pedida), os mais recentes, com o valor de cada um onde houver
function serieDe(valores: { data: string; classe: ClasseCarteira; valor: number }[], ate: string | null | undefined, maxDias: number): SerieDaCarteira {
  const mapa = new Map<string, number>()
  for (const v of valores) if ((v.classe === 'saldo' || v.classe === 'pl') && (!ate || v.data <= ate)) mapa.set(`${v.classe}|${v.data}`, v.valor)
  const datas = [...new Set([...mapa.keys()].map(k => k.slice(k.indexOf('|') + 1)))].sort().slice(-maxDias)
  return datas.map(data => ({ data, saldo: mapa.get(`saldo|${data}`) ?? null, pl: mapa.get(`pl|${data}`) ?? null }))
}

// ── A base inteira (Clientes › Carteira) ───────────────────────────────────────
export type FotoDaBase = Omit<DiaCarteira, 'classe'> & { anterior: Ponto | null }
export type ResumoDaBase = { saldo: FotoDaBase | null; pl: FotoDaBase | null; serie: SerieDaCarteira }

// O último dia de saldo e de PL até `ate` (com o dia anterior de cada um) e a série dos últimos dias
export function resumoDaBase(dias: DiaCarteira[], ate?: string | null, maxDias = 90): ResumoDaBase {
  const foto = (classe: ClasseCarteira): FotoDaBase | null => {
    const ds = dias.filter(d => d.classe === classe && (!ate || d.data <= ate)).sort((a, b) => a.data.localeCompare(b.data))
    const u = ds.at(-1)
    if (!u) return null
    const a = ds.at(-2)
    return {
      data: u.data, valor: u.valor, contas: u.contas, positivos: u.positivos, valorPositivo: u.valorPositivo, negativos: u.negativos,
      semCliente: u.semCliente, valorSemCliente: u.valorSemCliente, anterior: a ? { data: a.data, valor: a.valor } : null,
    }
  }
  return { saldo: foto('saldo'), pl: foto('pl'), serie: serieDe(dias, ate, maxDias) }
}

// O último dia em que a corretora gravou a Base BTG (algum valor de classe), até `ate`. O PL também vem do PL
// Total, que não traz as classes: a composição por classe é sempre a do último dia de Base.
export function ultimoDiaDeBase(dias: readonly { data: string; classe: ClasseCarteira }[], ate?: string | null): string | null {
  let ultimo: string | null = null
  for (const d of dias) if ((CLASSES_DO_PL as readonly string[]).includes(d.classe) && (!ate || d.data <= ate) && (!ultimo || d.data > ultimo)) ultimo = d.data
  return ultimo
}

// "27/11"
export const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
// "R$ 12.300 a mais que" · "R$ 500 a menos que" · "o mesmo que" (quando a diferença some no formato da frase:
// sem centavos, menos de R$ 0,50 é "o mesmo")
function comparado(atual: number, anterior: number, fmt: (n: number) => string): string {
  const d = atual - anterior
  return fmt(Math.abs(d)) === fmt(0) ? 'o mesmo que' : `${fmt(Math.abs(d))} a ${d > 0 ? 'mais' : 'menos'} que`
}
const variacaoPct = (atual: number, anterior: number) => {
  const d = atual - anterior
  return anterior > 0 && Math.round(d) !== 0 ? ` (${d > 0 ? '+' : '−'}${fmtPct(Math.abs(d / anterior) * 100, 1)})` : ''
}
const plural = (n: number, um: string, varios: string) => `${fmtNum(n)} ${n === 1 ? um : varios}`

// A resposta da visão Carteira em uma frase: o saldo em conta da base no último dia, contra o dia anterior, quantas
// contas têm saldo e quanto está em conta sem cliente; e o último patrimônio (da Base ou do PL Total). null sem posição.
export function fraseDaBase(r: ResumoDaBase): string | null {
  const partes: string[] = []
  if (r.saldo) {
    const s = r.saldo
    partes.push(`Saldo em conta da base: ${fmtBRL(s.valor)} em ${diaMes(s.data)}${s.anterior ? `, ${comparado(s.valor, s.anterior.valor, fmtBRL)} em ${diaMes(s.anterior.data)}${variacaoPct(s.valor, s.anterior.valor)}` : ''}.`)
    const contas = [plural(s.positivos, 'conta com saldo', 'contas com saldo'), s.negativos ? `${fmtNum(s.negativos)} no negativo` : null].filter(Boolean).join(' e ')
    partes.push(`${contas.charAt(0).toUpperCase()}${contas.slice(1)}${s.semCliente ? `; ${plural(s.semCliente, 'conta', 'contas')} sem cliente no sistema (${fmtBRL(s.valorSemCliente)})` : ''}.`)
  }
  if (r.pl) {
    const p = r.pl
    partes.push(`Patrimônio de ${fmtBRL(p.valor)} em ${diaMes(p.data)}${p.anterior ? `, ${comparado(p.valor, p.anterior.valor, fmtBRL)} em ${diaMes(p.anterior.data)}` : ''}.`)
  }
  return partes.length ? partes.join(' ') : null
}

// ── Cada cliente na lista (Clientes › Carteira) ────────────────────────────────
// saldo_conta: o saldo em conta do último dia (zero quando a conta não está no arquivo do dia); saldo_variacao:
// contra o dia anterior; patrimonio: o PL do último dia com PL, da Base BTG ou do PL Total (vazio quando a conta não
// está nele). null = a corretora
// não tem aquele dado até a data pedida.
export type CamposCarteira = { saldo_conta: number | null; saldo_variacao: number | null; patrimonio: number | null }
export function camposDaCarteira(linhas: LinhaCarteiraCliente[], r: ResumoDaBase): (clienteId: string) => CamposCarteira {
  const saldo = new Map<string, LinhaCarteiraCliente>(), pl = new Map<string, LinhaCarteiraCliente>()
  for (const l of linhas) {
    if (l.classe === 'saldo') saldo.set(l.cliente_id, l)
    else if (l.classe === 'pl') pl.set(l.cliente_id, l)
  }
  return id => {
    const s = saldo.get(id), p = pl.get(id)
    return {
      saldo_conta: r.saldo ? s?.valor ?? 0 : null,
      saldo_variacao: r.saldo?.anterior ? (s ? s.valor - (s.valor_anterior ?? 0) : 0) : null,
      patrimonio: r.pl ? p?.valor ?? null : null,
    }
  }
}

// ── Um cliente (ficha › Carteira) ──────────────────────────────────────────────
export type ClasseNaPosicao = { classe: ClasseDoPl | 'outros'; valor: number; pct: number | null }
export type PosicaoDoCliente = {
  saldo: (Ponto & { anterior: Ponto | null }) | null
  pl: (Ponto & { anterior: Ponto | null }) | null
  // as classes do último dia de Base, com o PL daquele dia (o percentual e "Outros" são contra ele)
  composicao: { data: string; pl: number; classes: ClasseNaPosicao[] } | null
  serie: SerieDaCarteira
}

// O saldo do último dia (contra o anterior), o último patrimônio (da Base ou do PL Total), a composição por classe
// do último dia de Base (diaDaBase, o da corretora; sem ele, o último dia com classe do cliente) com o quanto cada
// classe pesa no PL daquele dia (o que o PL tiver além das classes vira "Outros") e a série dos últimos dias. null
// quando não há nada.
export function posicaoDoCliente(valores: ValorDoDia[], diaDaBase?: string | null, maxDias = 120): PosicaoDoCliente | null {
  if (!valores.length) return null
  const ponto = (classe: ClasseCarteira) => {
    const ds = valores.filter(v => v.classe === classe).sort((a, b) => a.data.localeCompare(b.data))
    const u = ds.at(-1)
    if (!u) return null
    const a = ds.at(-2)
    return { data: u.data, valor: u.valor, anterior: a ? { data: a.data, valor: a.valor } : null }
  }
  const ehClasseDoPl = (c: ClasseCarteira) => (CLASSES_DO_PL as readonly string[]).includes(c)
  const dia = diaDaBase ?? ultimoDiaDeBase(valores)
  let composicao: PosicaoDoCliente['composicao'] = null
  if (dia) {
    const doDia = valores.filter(v => v.data === dia && ehClasseDoPl(v.classe) && v.valor !== 0)
    const classes: ClasseNaPosicao[] = CLASSES_DO_PL.map(c => ({ classe: c, valor: doDia.filter(v => v.classe === c).reduce((s, v) => s + v.valor, 0) }))
      .filter(c => c.valor !== 0)
      .sort((a, b) => b.valor - a.valor)
      .map(c => ({ ...c, pct: null }))
    const plDoDia = valores.find(v => v.data === dia && v.classe === 'pl')?.valor ?? classes.reduce((s, c) => s + c.valor, 0)
    const outros = plDoDia - classes.reduce((s, c) => s + c.valor, 0)
    if (Math.abs(outros) >= 0.01) classes.push({ classe: 'outros', valor: outros, pct: null })
    for (const c of classes) c.pct = plDoDia > 0 ? (c.valor / plDoDia) * 100 : null
    composicao = { data: dia, pl: plDoDia, classes }
  }
  return { saldo: ponto('saldo'), pl: ponto('pl'), composicao, serie: serieDe(valores, null, maxDias) }
}

// A posição do cliente em frases curtas: o saldo em conta e o patrimônio, cada um contra o dia anterior
export function frasesDoCliente(p: PosicaoDoCliente): string[] {
  const out: string[] = []
  if (p.saldo) {
    const s = p.saldo, a = s.anterior
    if (Math.round(s.valor * 100) === 0) out.push(`Sem saldo em conta em ${diaMes(s.data)}${a && Math.round(a.valor * 100) !== 0 ? ` (tinha ${fmtBRL2(a.valor)} em ${diaMes(a.data)})` : ''}.`)
    else out.push(`Saldo em conta de ${fmtBRL2(s.valor)} em ${diaMes(s.data)}${a ? `, ${comparado(s.valor, a.valor, fmtBRL2)} em ${diaMes(a.data)}` : ''}.`)
  }
  if (p.pl) {
    const a = p.pl.anterior
    out.push(`Patrimônio de ${fmtBRL2(p.pl.valor)} em ${diaMes(p.pl.data)}${a ? `, ${comparado(p.pl.valor, a.valor, fmtBRL2)} em ${diaMes(a.data)}` : ''}.`)
  }
  return out
}

// Os pontos do gráfico (dia a dia): só as chaves com valor, para a linha não cair a zero num dia sem o dado. Cada
// linha só entra com dois dias ou mais (com um ponto só ela não aparece, e a legenda e a escala ficariam sobrando);
// sem nenhuma linha assim, sem gráfico.
export function graficoDaCarteira(serie: SerieDaCarteira): { dados: Record<string, string | number>[]; saldo: boolean; pl: boolean } | null {
  const saldo = serie.filter(d => d.saldo != null).length >= 2
  const pl = serie.filter(d => d.pl != null).length >= 2
  if (!saldo && !pl) return null
  const dias = serie.filter(d => (saldo && d.saldo != null) || (pl && d.pl != null))
  const dados = dias.map(d => ({ label: diaMes(d.data), ...(saldo && d.saldo != null ? { saldo: d.saldo } : {}), ...(pl && d.pl != null ? { pl: d.pl } : {}) }))
  return { dados, saldo, pl }
}

// O que a lista de Clientes recebe da posição (só onde há): os dias (para os títulos das colunas), a frase e o
// gráfico da base. null = sem posição até a data pedida: a visão Carteira não aparece.
export type CarteiraDaLista = { saldo: string | null; saldoAnterior: string | null; pl: string | null; frase: string | null; grafico: ReturnType<typeof graficoDaCarteira> }
export function carteiraDaLista(r: ResumoDaBase): CarteiraDaLista | null {
  if (!r.saldo && !r.pl) return null
  return { saldo: r.saldo?.data ?? null, saldoAnterior: r.saldo?.anterior?.data ?? null, pl: r.pl?.data ?? null, frase: fraseDaBase(r), grafico: graficoDaCarteira(r.serie) }
}

// "+R$ 1.000" · "−R$ 500" · "R$ 0" (sem centavos, para a lista)
export const brlComSinal = (v: number) => (Math.round(v) === 0 ? 'R$ 0' : `${v > 0 ? '+' : '−'}${fmtBRL(Math.abs(v))}`)
