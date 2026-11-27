// Receita de Bovespa (ações, FIIs, ETFs, BDRs e opções). Só funções puras (receitaBovespa.test.ts).
//
// Lucas, 27/11/2026: na Genial, "0,5% do volume", contando desde novembro/26 ("Conte novembro também, vou
// subir as planilhas da Genial de Novembro"). O volume é o financeiro negociado do arquivo BOVESPA de cada dia.
// No BTG a receita de ações já está nos lotes (R$ 9 por day trade até o Fechamento; depois, o que o BTG pagou
// em BOLSA): ali o Bovespa é a parte dessa receita que vem de ações, só mostrada à parte (não há regra aqui).
//
// A regra mora em Parâmetros, por corretora: bovespa_pct = "% do financeiro" e bovespa_desde = "AAAA-MM".
import { numeroParam } from './btg'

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
