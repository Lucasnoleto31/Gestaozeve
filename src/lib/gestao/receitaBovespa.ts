// Receita de Bovespa (ações, FIIs, ETFs, BDRs e opções). Só funções puras (receitaBovespa.test.ts).
//
// Lucas, 27/11/2026: na Genial, "0,5% do volume", contando desde novembro/26 ("Conte novembro também, vou
// subir as planilhas da Genial de Novembro"). O volume é o financeiro negociado do arquivo BOVESPA de cada dia.
// No BTG a receita de ações já está nos lotes (R$ 9 por day trade até o Fechamento; depois, o que o BTG pagou
// em BOLSA): ali o Bovespa é a parte dessa receita que vem de ações, só mostrada à parte (não há regra aqui).
//
// A regra mora em Parâmetros, por corretora: bovespa_pct = "% do financeiro" e bovespa_desde = "AAAA-MM".
//
// O banco (S67, bovespa_mensal) dá uma linha por mês, cliente e conta: o volume do arquivo BOVESPA e, no BTG, a
// receita das linhas de ação dos lotes que são papel de bolsa. A regra é aplicada uma vez em cada linha
// (medirBovespa): é o único arredondamento, e Receita, ficha, Painel, Início e comissões somam essas mesmas linhas.
import { diasUteis, numeroParam } from './btg'
import { somarDias, somarMeses } from './meses'
import type { ProjecaoMes } from './projecao'
import type { CamposBovespa, ClienteRow } from './tipos'

export const CHAVE_BOVESPA_PCT = 'bovespa_pct'
export const CHAVE_BOVESPA_DESDE = 'bovespa_desde'
export const BOVESPA_PADRAO: Record<string, { pct: string; desde: string }> = { GENIAL: { pct: '0,5', desde: '2026-11' } }

export type RegraBovespa = { pct: number; desde: string }   // desde = 'AAAA-MM-01'

export function lerPctBovespa(valor: string | null | undefined): number | null {
  const n = numeroParam(valor)
  return n != null && n >= 0 && n <= 100 ? n : null
}
// '2026-11' ou '11/2026' → '2026-11-01'
export function lerDesdeBovespa(valor: string | null | undefined): string | null {
  const v = String(valor ?? '').trim()
  let m = /^(\d{4})-(\d{2})$/.exec(v)
  if (m) return Number(m[2]) >= 1 && Number(m[2]) <= 12 ? `${m[1]}-${m[2]}-01` : null
  m = /^(\d{1,2})\/(\d{4})$/.exec(v)
  if (m) return Number(m[1]) >= 1 && Number(m[1]) <= 12 ? `${m[2]}-${m[1].padStart(2, '0')}-01` : null
  return null
}
export function lerRegraBovespa(pct: string | null | undefined, desde: string | null | undefined): RegraBovespa | null {
  const p = lerPctBovespa(pct), d = lerDesdeBovespa(desde)
  return p != null && d ? { pct: p, desde: d } : null
}

// A receita de um volume negociado num dia ('AAAA-MM-DD'): zero antes do início da regra
export function receitaDoVolume(volume: number, data: string, regra: RegraBovespa | null): number {
  if (!regra || !(volume > 0) || `${data.slice(0, 7)}-01` < regra.desde) return 0
  return Math.round(volume * regra.pct) / 100
}

export const textoRegraBovespa = (r: RegraBovespa) =>
  `${r.pct.toLocaleString('pt-BR', { maximumFractionDigits: 4 })} % do financeiro negociado, desde ${r.desde.slice(5, 7)}/${r.desde.slice(0, 4)}`

// A regra de uma corretora: o que estiver gravado em Parâmetros (vazio = o padrão). Só vale onde existe padrão
// (a Genial): no BTG a receita de ações já está nos lotes, e um bovespa_pct gravado lá não pode somar por cima.
// invalida = a corretora tem regra, mas o gravado não se lê (a receita de Bovespa ficaria zerada sem aviso).
export function regraDaCorretora(corretora: string, pct?: string | null, desde?: string | null): { regra: RegraBovespa | null; invalida: boolean } {
  const padrao = BOVESPA_PADRAO[corretora]
  if (!padrao) return { regra: null, invalida: false }
  const regra = lerRegraBovespa(pct?.trim() || padrao.pct, desde?.trim() || padrao.desde)
  return { regra, invalida: regra == null }
}

// Uma linha da S67 (bovespa_mensal): mês × cliente × conta. cliente vazio = conta sem cliente cadastrado.
export type LinhaBovespa = { mes_ref: string; cliente_id: string | null; conta_id: string | null; volume: number; negocios: number; ultimo_dia: string | null; receita_bolsa: number }
// A mesma linha com a receita: na Genial (com regra) é a regra sobre o volume e soma por cima dos lotes; no BTG
// (sem regra) é a parte de bolsa que já está dentro da receita dos lotes, só mostrada à parte. ultimo_dia = o
// último dia com negócio em ações da linha (na Genial vem só do arquivo BOVESPA, que não tem ação nos lotes).
export type ExtraBovespa = { mes: string; cliente_id: string | null; conta_id: string | null; volume: number; negocios: number; ultimo_dia: string | null; receita: number }

const centavos = (n: number) => Math.round(n * 100) / 100

export function medirBovespa(linhas: LinhaBovespa[], regra: RegraBovespa | null): ExtraBovespa[] {
  return linhas.map(l => ({
    mes: `${l.mes_ref.slice(0, 7)}-01`, cliente_id: l.cliente_id, conta_id: l.conta_id, volume: l.volume, negocios: l.negocios, ultimo_dia: l.ultimo_dia,
    receita: regra ? receitaDoVolume(l.volume, l.mes_ref, regra) : centavos(l.receita_bolsa),
  }))
}

// Por mês: da corretora inteira, com as contas sem cliente (a base do Painel e do gráfico mês a mês), ou só de quem
// tem cliente (a base da projeção, que vem do giro por dia dos clientes). ultimoDia = o último dia com negócio em
// ações no mês: com centenas de clientes negociando todo dia, é até onde o arquivo BOVESPA foi lançado.
export type BovespaDoMes = { receita: number; volume: number; ultimoDia: string | null }
export function bovespaPorMes(extras: ExtraBovespa[], soComCliente = false): Map<string, BovespaDoMes> {
  const out = new Map<string, BovespaDoMes>()
  for (const e of extras) {
    if (soComCliente && !e.cliente_id) continue
    const m = out.get(e.mes) ?? { receita: 0, volume: 0, ultimoDia: null }
    const ultimoDia = e.ultimo_dia && (!m.ultimoDia || e.ultimo_dia > m.ultimoDia) ? e.ultimo_dia : m.ultimoDia
    out.set(e.mes, { receita: centavos(m.receita + e.receita), volume: centavos(m.volume + e.volume), ultimoDia })
  }
  return out
}

// Por cliente: no mês de referência, nos 12 meses até ele (a mesma janela de receita_12m) e em todo o histórico
// (sem teto, como receita_total da lista de clientes)
export type BovespaDoCliente = { mes: number; doze: number; total: number; volumeMes: number }
export function bovespaPorCliente(extras: ExtraBovespa[], mesRef: string): Map<string, BovespaDoCliente> {
  const ini = somarMeses(mesRef, -11)
  const out = new Map<string, BovespaDoCliente>()
  for (const e of extras) {
    if (!e.cliente_id) continue
    const c = out.get(e.cliente_id) ?? { mes: 0, doze: 0, total: 0, volumeMes: 0 }
    c.total = centavos(c.total + e.receita)
    if (e.mes >= ini && e.mes <= mesRef) c.doze = centavos(c.doze + e.receita)
    if (e.mes === mesRef) { c.mes = centavos(c.mes + e.receita); c.volumeMes = centavos(c.volumeMes + e.volume) }
    out.set(e.cliente_id, c)
  }
  return out
}

// O Bovespa de um cliente para a ficha: o dele por mês (receita, volume e último dia) e o de todos os clientes da
// corretora no mês de referência (a base do "% da receita do mês", que soma a receita de todos os clientes)
export type BovespaDaFicha = { soma: boolean; porMes: Map<string, BovespaDoMes>; mesCorretora: number }
export function bovespaDaFicha(extras: ExtraBovespa[], clienteId: string, mesRef: string, soma: boolean): BovespaDaFicha {
  return { soma, porMes: bovespaPorMes(extras.filter(e => e.cliente_id === clienteId)), mesCorretora: bovespaPorMes(extras, true).get(mesRef)?.receita ?? 0 }
}

// A lista de clientes com o Bovespa de cada um. soma (Genial): a receita do mês, de 12 meses e do histórico passam
// a ter o Bovespa; sem soma (BTG) ficam como estão, porque já trazem a receita das ações. receita_lotes_mes guarda
// a receita dos lotes do mês (a de antes), para o R$ por lote. Sem Bovespa, cada cliente sai com os mesmos números.
export function comBovespa<T extends ClienteRow>(clientes: T[], porCliente: Map<string, BovespaDoCliente>, soma: boolean): (T & CamposBovespa)[] {
  return clientes.map(c => {
    const b = porCliente.get(c.cliente_id)
    const campos: CamposBovespa = { bovespa_mes: b?.mes ?? 0, bovespa_12m: b?.doze ?? 0, bovespa_total: b?.total ?? 0, volume_bovespa_mes: b?.volumeMes ?? 0, receita_lotes_mes: c.receita_mes }
    if (!soma || !b) return { ...c, ...campos }
    return { ...c, ...campos, receita_mes: c.receita_mes + campos.bovespa_mes, receita_12m: c.receita_12m + campos.bovespa_12m, receita_total: c.receita_total + campos.bovespa_total }
  })
}

// A projeção da receita com o Bovespa que soma (Genial). O realizado e o previsto somam o Bovespa do mês levado ao
// fim do mês; o mês anterior soma o Bovespa dele, e o "mesmo ponto" do mês anterior leva a fração do Bovespa que
// corresponde a este ponto (não há série do Bovespa por dia). Os lotes não mudam. Sem Bovespa no mês nem no
// anterior, a projeção sai igual.
// diaBov = até que dia o Bovespa do mês foi lançado. No mesmo dia dos lotes (ou sem saber), o Bovespa segue o
// ritmo do giro; em outro dia, segue o ritmo linear dos dias úteis até ele: no começo do mês o fator do giro passa
// de 10, e um dia de diferença entre o arquivo de lotes e o BOVESPA dobraria ou cortaria o Bovespa previsto.
// O fator que leva o Bovespa do mês ao fim do mês (1 fora do mês parcial) e a fração do mês anterior que fica no
// "mesmo ponto": pelo ritmo do giro quando o BOVESPA foi lançado até o dia dos lotes (ou não se sabe). Quando é
// outro dia, o fator é o ritmo linear dos dias úteis até ele, e a fração conta dias com giro, como a dos lotes: os
// do mês até o último dia do BOVESPA sobre os do mês anterior inteiro
export function fatorDoBovespa(p: ProjecaoMes, diaBov?: string | null): { fator: number; fracao: number | null } {
  const outroDia = p.parcial && !!diaBov && !!p.ultimaData && diaBov !== p.ultimaData && `${diaBov.slice(0, 7)}-01` === p.mesRef
  if (!outroDia) return { fator: p.fator.receita, fracao: null }
  const ultima = p.ultimaData!
  const k = Math.min(p.diasTotal, Math.max(1, diasUteis(p.mesRef, diaBov!)))
  // os dias úteis entre um arquivo e o outro: um ou dois, quase sempre
  const d = diaBov! > ultima ? p.diasComGiro + diasUteis(somarDias(ultima, 1), diaBov!) : p.diasComGiro - diasUteis(somarDias(diaBov!, 1), ultima)
  return { fator: p.diasTotal / k, fracao: p.diasComGiroAnterior ? Math.min(1, Math.max(1, d) / p.diasComGiroAnterior) : null }
}

export function projecaoComBovespa(p: ProjecaoMes, bovMes: number, bovAnterior: number, diaBov?: string | null): ProjecaoMes {
  if (!(bovMes > 0) && !(bovAnterior > 0)) return p
  const r = p.receita
  const { fator: f, fracao } = fatorDoBovespa(p, diaBov)
  const fracAnterior = fracao ?? (r.anteriorTotal && r.anteriorMesmoPonto != null ? r.anteriorMesmoPonto / r.anteriorTotal : 1)
  const realizado = r.realizado + bovMes, projetado = r.projetado + bovMes * f
  return {
    ...p,
    receita: {
      realizado, projetado, baixo: r.baixo + bovMes * f, alto: r.alto + bovMes * f, linear: r.linear + bovMes * f,
      anteriorMesmoPonto: r.anteriorMesmoPonto == null ? null : r.anteriorMesmoPonto + bovAnterior * fracAnterior,
      anteriorTotal: r.anteriorTotal == null ? null : r.anteriorTotal + bovAnterior,
    },
    fator: { lotes: p.fator.lotes, receita: realizado > 0 ? projetado / realizado : p.fator.receita },
  }
}
