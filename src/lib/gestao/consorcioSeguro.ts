// Consórcio e seguro (cadastro manual da aba Carteira, S65): a comissão que cada um gera, mês a mês, pela
// regra da corretora que vendeu. Só funções puras (consorcioSeguro.test.ts).
//
// Regras confirmadas pelo Lucas em 27/11/2026:
//  - Genial, consórcio: 3 % do valor da carta, de uma vez, no mês da venda (o início).
//  - Genial, seguro: 50 % de cada parcela do prêmio nos primeiros 24 meses.
//  - BTG, consórcio: o escritório recebe 2 % da carta e a Zeve 50 % disso, menos o imposto de 16,5 %.
//  - BTG, seguro: o escritório recebe 50 % de cada parcela nos 24 meses e a Zeve 30 % disso, menos o imposto.
// Na Carteira, consórcio e seguro aparecem pela comissão gerada, não pela carta nem pelo capital.
//
// As regras moram em Parâmetros, por corretora (a tela tem um cartão próprio):
//   consorcio_regra = "% da carta:% da Zeve"           (Genial "3"; BTG "2:50")
//   seguro_regra    = "% de cada parcela:meses:% da Zeve" (Genial "50:24"; BTG "50:24:30")
// Sem o "% da Zeve", a Zeve fica com tudo. O imposto é o do escritório (imposto_pct) na corretora com cadeia
// de repasse (o BTG, o mesmo dos produtos fora do giro); na Genial não há desconto aqui.
import { numeroParam } from './btg'

export type RegraConsorcio = { pctCarta: number; pctZeve: number }
export type RegraSeguro = { pctParcela: number; meses: number; pctZeve: number }

export const CHAVE_CONSORCIO = 'consorcio_regra'
export const CHAVE_SEGURO = 'seguro_regra'
export const REGRAS_PADRAO: Record<string, { consorcio: string; seguro: string }> = {
  GENIAL: { consorcio: '3', seguro: '50:24' },
  BTG: { consorcio: '2:50', seguro: '50:24:30' },
}

const pctOk = (n: number | null): n is number => n != null && n >= 0 && n <= 100
const campos = (valor: string | null | undefined) => String(valor ?? '').split(':').map(s => s.trim())

// "2:50" → { pctCarta: 2, pctZeve: 50 } · "3" → { pctCarta: 3, pctZeve: 100 } · inválido → null
export function lerRegraConsorcio(valor: string | null | undefined): RegraConsorcio | null {
  const [a, b, ...resto] = campos(valor)
  if (resto.length) return null
  const pctCarta = numeroParam(a), pctZeve = b == null ? 100 : numeroParam(b)
  return pctOk(pctCarta) && pctOk(pctZeve) ? { pctCarta, pctZeve } : null
}

// "50:24:30" → { pctParcela: 50, meses: 24, pctZeve: 30 } · "50:24" → pctZeve 100 · inválido → null
export function lerRegraSeguro(valor: string | null | undefined): RegraSeguro | null {
  const [a, m, b, ...resto] = campos(valor)
  if (resto.length || m == null) return null
  const pctParcela = numeroParam(a), meses = numeroParam(m), pctZeve = b == null ? 100 : numeroParam(b)
  if (!pctOk(pctParcela) || !pctOk(pctZeve) || meses == null || !Number.isInteger(meses) || meses < 1 || meses > 120) return null
  return { pctParcela, meses, pctZeve }
}

// Grava com vírgula: numeroParam lê "2.125" como milhar (2125) e a regra sumiria na leitura
const virgula = (n: number) => String(n).replace('.', ',')
export const gravarRegraConsorcio = (r: RegraConsorcio) => (r.pctZeve === 100 ? virgula(r.pctCarta) : `${virgula(r.pctCarta)}:${virgula(r.pctZeve)}`)
export const gravarRegraSeguro = (r: RegraSeguro) => (r.pctZeve === 100 ? `${virgula(r.pctParcela)}:${r.meses}` : `${virgula(r.pctParcela)}:${r.meses}:${virgula(r.pctZeve)}`)

const pct = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} %`
// "3 % da carta, de uma vez, no mês da venda" · "2 % da carta para o escritório; a Zeve fica com 50 %"
export function textoRegraConsorcio(r: RegraConsorcio): string {
  return r.pctZeve === 100
    ? `${pct(r.pctCarta)} da carta, de uma vez, no mês da venda`
    : `${pct(r.pctCarta)} da carta para o escritório, de uma vez, no mês da venda; a Zeve fica com ${pct(r.pctZeve)}`
}
export function textoRegraSeguro(r: RegraSeguro): string {
  const base = `${pct(r.pctParcela)} de cada parcela do prêmio nos primeiros ${r.meses} meses`
  return r.pctZeve === 100 ? base : `${base} para o escritório; a Zeve fica com ${pct(r.pctZeve)}`
}

// Uma parcela da comissão: bruta = o que a corretora paga ao escritório; parte = a da Zeve; liquida = depois
// do imposto do escritório (só na corretora com cadeia de repasse)
export type Parcela = { mes: string; bruta: number; parte: number; imposto: number; liquida: number }

const centavos = (n: number) => Math.round(n * 100) / 100
const mesDe = (data: string) => `${data.slice(0, 7)}-01`
function somarMeses(mes: string, n: number): string {
  const ano = Number(mes.slice(0, 4)), m = Number(mes.slice(5, 7)) - 1 + n
  const a = ano + Math.floor(m / 12), mm = ((m % 12) + 12) % 12
  return `${a}-${String(mm + 1).padStart(2, '0')}-01`
}
function parcela(mes: string, bruta: number, pctZeve: number, impostoPct: number): Parcela {
  const b = centavos(bruta), parte = centavos((bruta * pctZeve) / 100), imposto = centavos((parte * impostoPct) / 100)
  return { mes, bruta: b, parte, imposto, liquida: centavos(parte - imposto) }
}
const dataOk = (d: string | null | undefined): d is string => !!d && /^\d{4}-\d{2}-\d{2}/.test(d)

// Consórcio: uma parcela só, no mês do início
export function comissaoConsorcio(c: { valor_carta: number; inicio: string }, regra: RegraConsorcio | null, impostoPct = 0): Parcela[] {
  if (!regra || !dataOk(c.inicio) || !(c.valor_carta > 0)) return []
  return [parcela(mesDe(c.inicio), (c.valor_carta * regra.pctCarta) / 100, regra.pctZeve, impostoPct)]
}

// Seguro: uma parcela por mês, do mês do início até `meses` meses depois; para no mês do fim, se o seguro acabou antes
export function comissaoSeguro(s: { premio_mensal: number; inicio: string; fim?: string | null }, regra: RegraSeguro | null, impostoPct = 0): Parcela[] {
  if (!regra || !dataOk(s.inicio) || !(s.premio_mensal > 0)) return []
  const primeiro = mesDe(s.inicio), ultimo = dataOk(s.fim) ? mesDe(s.fim) : null
  const out: Parcela[] = []
  for (let i = 0; i < regra.meses; i++) {
    const mes = somarMeses(primeiro, i)
    if (ultimo && mes > ultimo) break
    out.push(parcela(mes, (s.premio_mensal * regra.pctParcela) / 100, regra.pctZeve, impostoPct))
  }
  return out
}

export function somaParcelas(ps: readonly Parcela[]): Omit<Parcela, 'mes'> {
  const t = ps.reduce((a, p) => ({ bruta: a.bruta + p.bruta, parte: a.parte + p.parte, imposto: a.imposto + p.imposto, liquida: a.liquida + p.liquida }), { bruta: 0, parte: 0, imposto: 0, liquida: 0 })
  return { bruta: centavos(t.bruta), parte: centavos(t.parte), imposto: centavos(t.imposto), liquida: centavos(t.liquida) }
}

// As parcelas de um mês ('AAAA-MM-01'), somadas; zero quando não há
export const doMes = (ps: readonly Parcela[], mes: string) => somaParcelas(ps.filter(p => p.mes === mes))
