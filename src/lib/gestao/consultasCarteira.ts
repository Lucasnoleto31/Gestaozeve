// Leituras da aba Carteira da ficha (só servidor). Consórcio e seguro são do cliente (S65): aparecem nas
// fichas de todas as corretoras, e a regra da comissão é a da corretora que vendeu (consorcioSeguro.ts).
// Enquanto a S65 não rodou as tabelas não existem: as leituras voltam vazias, com disponivel = false.
// Também aqui: as parcelas de uma corretora inteira (Painel e Início; Comissões e Equipe entram nas telas
// seguintes) e o parceiro com participação do cliente no BTG (a divisão do fora do giro).
import { cache } from 'react'
import { CORRETORAS, isCorretora, podeVerCorretora, temListaPropria, type Corretora } from '@/lib/corretoras'
import { normTexto } from '@/lib/texto'
import { equipe, equipeLeads, falha, num, str, type Admin } from './guard'
import { relacaoAusente } from './ativacao'
import { lerParceirosRepasse, numeroParam } from './btg'
import { mesAtual } from './meses'
import { funcaoAusente, todasAsLinhas } from './consultas'
import { ehClasseCarteira, temPosicao, type ClasseCarteira, type DiaCarteira, type LinhaCarteiraCliente, type ValorDoDia } from './carteira'
import {
  CHAVE_CONSORCIO, CHAVE_SEGURO, REGRAS_PADRAO, lerRegraConsorcio, lerRegraSeguro, parcelasDaCorretora,
  type ParcelaCliente, type ParceiroDaParcela, type RegraConsorcio, type RegraSeguro,
} from './consorcioSeguro'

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
  return lerRegras(db)
}

// ── Consórcio e seguro de uma corretora inteira (Painel e Início) ───────────────────
// As parcelas de cada consórcio e seguro vendido pela corretora, por cliente e mês, até o mês corrente, pela
// regra de Parâmetros. No BTG, o cliente cujo campo Parceiro da ficha é um parceiro com participação
// (repasse_parceiros) segue a divisão do fora do giro, como no Fechamento (Lucas, 27/11/2026: "Confirmo"). Uma
// leitura por corretora em cada requisição (cache do React). Sem a S65, vazio.
export const protecoesDaCorretora = cache(async (corretora: Corretora): Promise<{ parcelas: ParcelaCliente[]; disponivel: boolean }> => {
  // equipeLeads: o quadro Meus pontos da atendente também vai precisar do líquido com consórcio e seguro
  const { db } = await equipeLeads()
  const [c, s, regras] = await Promise.all([
    db.from('cliente_consorcios').select('cliente_id, valor_carta, inicio').eq('vendido_por', corretora),
    db.from('cliente_seguros').select('cliente_id, premio_mensal, inicio, fim').eq('vendido_por', corretora),
    lerRegras(db),
  ])
  if (c.error || s.error) {
    if (relacaoAusente(c.error) || relacaoAusente(s.error)) return { parcelas: [], disponivel: false }
    falha(c.error ?? s.error, c.error ? 'cliente_consorcios' : 'cliente_seguros')
  }
  const consorcios = ((c.data ?? []) as Row[]).map(r => ({ cliente_id: String(r.cliente_id), valor_carta: num(r.valor_carta), inicio: dia(r.inicio) ?? '' }))
  const seguros = ((s.data ?? []) as Row[]).map(r => ({ cliente_id: String(r.cliente_id), premio_mensal: num(r.premio_mensal), inicio: dia(r.inicio) ?? '', fim: dia(r.fim) }))
  const ids = [...new Set([...consorcios, ...seguros].map(x => x.cliente_id))]
  const parceiros = temListaPropria(corretora) && ids.length ? await parceirosDeRepasse(db, corretora, ids) : new Map<string, ParceiroDaParcela>()
  return { parcelas: parcelasDaCorretora(consorcios, seguros, regras[corretora], id => parceiros.get(id) ?? null, mesAtual()), disponivel: true }
})

// O parceiro com participação de um cliente na corretora (só no BTG, onde há a divisão): para a aba Carteira
export async function parceiroDoCliente(corretora: Corretora, clienteId: string): Promise<ParceiroDaParcela | null> {
  if (!temListaPropria(corretora)) return null
  const { db } = await equipe()
  return (await parceirosDeRepasse(db, corretora, [clienteId])).get(clienteId) ?? null
}

// O campo Parceiro da ficha de cada cliente, quando é um dos parceiros de repasse_parceiros (Parâmetros), com os
// percentuais dele (o mesmo casamento do fora do giro: foraGiro.ts)
async function parceirosDeRepasse(db: Admin, corretora: Corretora, ids: string[]): Promise<Map<string, ParceiroDaParcela>> {
  const p = await db.from('parametros').select('valor').eq('corretora', corretora).eq('chave', 'repasse_parceiros').maybeSingle()
  if (p.error) falha(p.error, 'parametros')
  const regras = lerParceirosRepasse((p.data as Row | null)?.valor as string | null)
  const out = new Map<string, ParceiroDaParcela>()
  if (!regras.length) return out
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from('cliente_corretora').select('cliente_id, parceiro').eq('corretora', corretora).in('cliente_id', ids.slice(i, i + 100)).not('parceiro', 'is', null)
    if (error) falha(error, 'cliente_corretora')
    for (const r of (data ?? []) as Row[]) {
      const x = regras.find(q => normTexto(q.nome) === normTexto(String(r.parceiro)))
      if (x) out.set(String(r.cliente_id), x)
    }
  }
  return out
}

// ── Posição e saldo em conta por dia (S68) ──────────────────────────────────────
// "Carteira é dado sensível: mesmas permissões da ficha": quem não vê a corretora não lê a posição dela (a lista de
// Clientes e a ficha já barram o atendente). Sem a S68 as funções não existem: as leituras voltam vazias e as telas
// ficam como antes.
type Consulta = (de: number, ate: number) => PromiseLike<{ data: Row[] | null; error: { message: string } | null }>
async function lerPosicao(corretora: Corretora, funcao: string, args: Record<string, unknown>): Promise<Row[] | null> {
  if (!temPosicao(corretora)) return null
  const { db, profile } = await equipe()
  if (!podeVerCorretora(profile, corretora)) return null
  try {
    return await todasAsLinhas<Row>((de, ate) => db.rpc(funcao, args).range(de, ate) as unknown as ReturnType<Consulta>, funcao)
  } catch (e) {
    if (e instanceof Error && funcaoAusente({ message: e.message })) return null
    throw e
  }
}
const comClasse = (r: Row) => ehClasseCarteira(r.classe)

// A base inteira, um total por dia e classe (a frase e o gráfico da visão Carteira de Clientes)
export const posicaoPorDia = cache(async (corretora: Corretora): Promise<DiaCarteira[]> =>
  ((await lerPosicao(corretora, 'carteira_por_dia', { p_corretora: corretora })) ?? []).filter(comClasse).map(r => ({
    data: dia(r.data) ?? '', classe: r.classe as ClasseCarteira, valor: num(r.valor), contas: num(r.contas), positivos: num(r.positivos),
    valorPositivo: num(r.valor_positivo), negativos: num(r.negativos), semCliente: num(r.sem_cliente), valorSemCliente: num(r.valor_sem_cliente),
  })))

// Cada cliente: o último dia de cada classe até `ate` e o dia anterior (as colunas da visão Carteira)
export async function posicaoDosClientes(corretora: Corretora, ate: string): Promise<LinhaCarteiraCliente[]> {
  return ((await lerPosicao(corretora, 'carteira_clientes', { p_corretora: corretora, p_ate: ate })) ?? []).filter(comClasse).map(r => ({
    cliente_id: String(r.cliente_id), classe: r.classe as ClasseCarteira, data: dia(r.data) ?? '', valor: num(r.valor),
    data_anterior: dia(r.data_anterior), valor_anterior: r.valor_anterior == null ? null : num(r.valor_anterior),
  }))
}

// Um cliente, dia a dia (a aba Carteira da ficha). null = a S68 ainda não rodou (ou a corretora não tem posição)
export async function posicaoDoClienteNaCorretora(corretora: Corretora, clienteId: string): Promise<ValorDoDia[] | null> {
  const rows = await lerPosicao(corretora, 'carteira_do_cliente', { p_corretora: corretora, p_cliente_id: clienteId })
  return rows == null ? null : rows.filter(comClasse).map(r => ({ data: dia(r.data) ?? '', classe: r.classe as ClasseCarteira, valor: num(r.valor) }))
}

// Contas das planilhas que não estão no cadastro (Importar), com o saldo e o PL do último dia de cada um
export type ContaSemCliente = { conta: string; saldo: number | null; dataSaldo: string | null; pl: number | null; dataPl: string | null }
export async function posicaoSemCliente(corretora: Corretora): Promise<ContaSemCliente[]> {
  return ((await lerPosicao(corretora, 'carteira_sem_cliente', { p_corretora: corretora })) ?? []).map(r => ({
    conta: String(r.conta), saldo: r.saldo == null ? null : num(r.saldo), dataSaldo: dia(r.data_saldo), pl: r.pl == null ? null : num(r.pl), dataPl: dia(r.data_pl),
  }))
}

async function lerRegras(db: Admin): Promise<Record<Corretora, RegrasDaCorretora>> {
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
