// Leituras da aba Carteira da ficha (só servidor). Consórcio e seguro são do cliente (S65): aparecem nas
// fichas de todas as corretoras, e a regra da comissão é a da corretora que vendeu (consorcioSeguro.ts).
// Enquanto a S65 não rodou as tabelas não existem: as leituras voltam vazias, com disponivel = false.
import { CORRETORAS, isCorretora, podeVerCorretora, temListaPropria, type Corretora } from '@/lib/corretoras'
import { equipe, falha, num, str } from './guard'
import { relacaoAusente } from './ativacao'
import { numeroParam } from './btg'
import { CHAVE_CONSORCIO, CHAVE_SEGURO, REGRAS_PADRAO, lerRegraConsorcio, lerRegraSeguro, type RegraConsorcio, type RegraSeguro } from './consorcioSeguro'

type Row = Record<string, unknown>

export type Consorcio = {
  id: string
  vendido_por: Corretora
  administradora: string | null
  valor_carta: number
  parcela: number | null
  inicio: string
  fim: string | null
  observacao: string | null
}
export type Seguro = {
  id: string
  vendido_por: Corretora
  tipo: string | null
  seguradora: string | null
  capital_segurado: number | null
  premio_mensal: number
  inicio: string
  fim: string | null
  observacao: string | null
}
export type RegrasDaCorretora = { consorcio: RegraConsorcio | null; seguro: RegraSeguro | null; impostoPct: number }

const dia = (v: unknown) => (v == null ? null : String(v).slice(0, 10))
const corretora = (v: unknown): Corretora => (isCorretora(v) ? v : 'GENIAL')
const numOuNulo = (v: unknown) => (v == null ? null : Number(v))

// Consórcios e seguros do cliente, do mais novo para o mais antigo. "Carteira é dado sensível: mesmas permissões
// da ficha" (Lucas, 27/11/2026): quem só pode ver algumas corretoras vê só o que elas venderam, como o resto da
// ficha esconde as corretoras que ele não vê.
export async function protecoesDoCliente(clienteId: string): Promise<{ consorcios: Consorcio[]; seguros: Seguro[]; disponivel: boolean }> {
  const { db, profile } = await equipe()
  const visivel = (v: Corretora) => podeVerCorretora(profile, v)
  const [c, s] = await Promise.all([
    db.from('cliente_consorcios').select('id, vendido_por, administradora, valor_carta, parcela, inicio, fim, observacao').eq('cliente_id', clienteId).order('inicio', { ascending: false }),
    db.from('cliente_seguros').select('id, vendido_por, tipo, seguradora, capital_segurado, premio_mensal, inicio, fim, observacao').eq('cliente_id', clienteId).order('inicio', { ascending: false }),
  ])
  if (c.error || s.error) {
    if (relacaoAusente(c.error) || relacaoAusente(s.error)) return { consorcios: [], seguros: [], disponivel: false }
    falha(c.error ?? s.error, c.error ? 'cliente_consorcios' : 'cliente_seguros')
  }
  return {
    consorcios: ((c.data ?? []) as Row[]).map(r => ({
      id: String(r.id), vendido_por: corretora(r.vendido_por), administradora: str(r.administradora), valor_carta: num(r.valor_carta),
      parcela: numOuNulo(r.parcela), inicio: dia(r.inicio) ?? '', fim: dia(r.fim), observacao: str(r.observacao),
    })).filter(x => visivel(x.vendido_por)),
    seguros: ((s.data ?? []) as Row[]).map(r => ({
      id: String(r.id), vendido_por: corretora(r.vendido_por), tipo: str(r.tipo), seguradora: str(r.seguradora), capital_segurado: numOuNulo(r.capital_segurado),
      premio_mensal: num(r.premio_mensal), inicio: dia(r.inicio) ?? '', fim: dia(r.fim), observacao: str(r.observacao),
    })).filter(x => visivel(x.vendido_por)),
    disponivel: true,
  }
}

// As regras de cada corretora (Parâmetros; sem o parâmetro, a regra confirmada pelo Lucas). O imposto do
// escritório só desconta na corretora com cadeia de repasse (o BTG), como nos produtos fora do giro.
export async function regrasDeProtecao(): Promise<Record<Corretora, RegrasDaCorretora>> {
  const { db } = await equipe()
  const { data, error } = await db.from('parametros').select('corretora, chave, valor').in('chave', [CHAVE_CONSORCIO, CHAVE_SEGURO, 'imposto_pct'])
  if (error) falha(error, 'parametros')
  const valor = (c: Corretora, chave: string) => ((data ?? []) as Row[]).find(p => p.corretora === c && p.chave === chave)?.valor as string | undefined
  const out = {} as Record<Corretora, RegrasDaCorretora>
  for (const c of CORRETORAS) {
    const padrao = REGRAS_PADRAO[c]
    out[c] = {
      consorcio: lerRegraConsorcio(valor(c, CHAVE_CONSORCIO) ?? padrao?.consorcio ?? null),
      seguro: lerRegraSeguro(valor(c, CHAVE_SEGURO) ?? padrao?.seguro ?? null),
      impostoPct: temListaPropria(c) ? numeroParam(valor(c, 'imposto_pct')) ?? 0 : 0,
    }
  }
  return out
}
