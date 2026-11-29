// Leituras das etapas de entrada (S70). Só servidor. As regras ficam em etapas.ts (funções puras); aqui entra o
// que elas precisam do banco: as etapas manuais (ativacao_etapas), as marcas dos clientes (cliente_etapas) e,
// para a ficha de quem já operou, o primeiro lote do cliente e o primeiro dia de lotes guardados da corretora.
// Tudo é lido com tolerância: antes da S70 a API responde que a tabela não existe e a parte nova fica desligada
// (a Ativação, a ficha e Parâmetros ficam como eram). Qualquer outro erro também não derruba a página: vai para o
// log do servidor e a parte nova não aparece.
import { cache } from 'react'
import type { Corretora } from '@/lib/corretoras'
import { relacaoAusente } from './ativacao'
import { todasAsLinhas } from './consultas'
import { equipe, str } from './guard'
import { estadoValido, etapaDaLinha, etapasDaCorretora, etapasDaTela, type EtapaDeEntrada, type MarcaDeEtapa } from './etapas'

type Row = Record<string, unknown>
type Consulta<T> = (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>

// O que a leitura achou: os dados, a falta da S70 (só então o administrador vê o aviso de script) ou uma falha
export type LeituraDasEtapas<T> = { estado: 'ok'; dados: T } | { estado: 'sem_s70' } | { estado: 'falhou' }

// Leitura paginada que devolve null quando a tabela ainda não existe (em vez de derrubar a página)
async function lerSeExistir<T>(consulta: Consulta<T>, contexto: string): Promise<T[] | null> {
  try {
    return await todasAsLinhas<T>(consulta, contexto)
  } catch (e) {
    if (e instanceof Error && relacaoAusente({ message: e.message })) return null
    throw e
  }
}

async function tolerante<T>(ler: () => Promise<T | null>, contexto: string): Promise<LeituraDasEtapas<T>> {
  try {
    const dados = await ler()
    return dados == null ? { estado: 'sem_s70' } : { estado: 'ok', dados }
  } catch (e) {
    console.error(`Etapas de entrada: não foi possível ler ${contexto}`, e)
    return { estado: 'falhou' }
  }
}

// Uma marca como a API devolve; estado fora da lista não vale (a regra do banco não deixa gravar, mas na dúvida a marca não conta)
function marcaDaLinha(r: Row): MarcaDeEtapa | null {
  const estado = estadoValido(r.estado)
  if (!estado) return null
  const marca: MarcaDeEtapa = { etapa_id: String(r.etapa_id), estado, data: estado === 'cumprida' ? str(r.data)?.slice(0, 10) ?? null : null }
  if ('marcado_por_nome' in r) marca.por = str(r.marcado_por_nome)?.trim() || null
  return marca
}

// ── Leituras de base (uma vez por requisição) ───────────────────────────────
// Todas as etapas (de todas as corretoras, ativas ou não). null = sem a S70.
const lerEtapas = cache(async (): Promise<EtapaDeEntrada[] | null> => {
  const { db } = await equipe()
  const linhas = await lerSeExistir<Row>((de, ate) => db.from('ativacao_etapas').select('id, nome, nome_curto, ordem, aceita_nao_se_aplica, ativo, corretora')
    .order('ordem').order('id').range(de, ate), 'ativacao_etapas')
  return linhas && linhas.map(etapaDaLinha)
})

// As marcas dos clientes de uma corretora, por cliente. null = sem a S70.
const lerMarcas = cache(async (corretora: Corretora): Promise<Map<string, MarcaDeEtapa[]> | null> => {
  const { db } = await equipe()
  const linhas = await lerSeExistir<Row>((de, ate) => db.from('cliente_etapas').select('cliente_id, etapa_id, estado, data')
    .eq('corretora', corretora).order('cliente_id').order('etapa_id').range(de, ate), 'cliente_etapas')
  if (!linhas) return null
  const out = new Map<string, MarcaDeEtapa[]>()
  for (const r of linhas) {
    const m = marcaDaLinha(r)
    if (!m) continue
    const id = String(r.cliente_id), x = out.get(id)
    if (x) x.push(m); else out.set(id, [m])
  }
  return out
})

// ── Ativação ────────────────────────────────────────────────────────────────
// As etapas que valem na corretora (ativas, na ordem) e as marcas de cada cliente, para a lista de Para chamar e
// o quadro de Ativados
export function etapasDaLista(corretora: Corretora): Promise<LeituraDasEtapas<{ etapas: EtapaDeEntrada[]; marcas: Map<string, MarcaDeEtapa[]> }>> {
  return tolerante(async () => {
    const [etapas, marcas] = await Promise.all([lerEtapas(), lerMarcas(corretora)])
    return etapas && marcas ? { etapas: etapasDaCorretora(etapas, corretora), marcas } : null
  }, 'as etapas da lista')
}

// ── Ficha do cliente ────────────────────────────────────────────────────────
// As etapas que valem e as marcas do cliente na corretora, com quem marcou. null = sem a S70 ou a leitura
// falhou: o cartão não aparece.
export async function etapasDoCliente(corretora: Corretora, clienteId: string): Promise<{ etapas: EtapaDeEntrada[]; marcas: MarcaDeEtapa[] } | null> {
  const r = await tolerante(async () => {
    const { db } = await equipe()
    const [etapas, linhas] = await Promise.all([
      lerEtapas(),
      lerSeExistir<Row>((de, ate) => db.from('cliente_etapas').select('etapa_id, estado, data, marcado_por_nome')
        .eq('corretora', corretora).eq('cliente_id', clienteId).order('etapa_id').range(de, ate), 'cliente_etapas'),
    ])
    if (!etapas || !linhas) return null
    return { etapas: etapasDaCorretora(etapas, corretora), marcas: linhas.map(marcaDaLinha).filter((m): m is MarcaDeEtapa => m != null) }
  }, 'as etapas do cliente')
  return r.estado === 'ok' ? r.dados : null
}

// O primeiro dia com lote operado do cliente na corretora, pelo predicado do giro dos ativados (conta para a
// receita, não é zeragem, posição nem ação, tem quantidade). Só quando o extrato da ficha veio cortado no teto.
// null = nenhum lote, ou a leitura falhou (a linha fica sem a data).
export async function primeiroGiroNosLotes(corretora: Corretora, clienteId: string): Promise<string | null> {
  try {
    const { db } = await equipe()
    const { data, error } = await db.from('lotes').select('data')
      .eq('corretora', corretora).eq('cliente_id', clienteId).eq('conta_para_receita', true)
      .eq('zeragem', false).eq('posicao', false).eq('acoes', false).gt('qtd', 0)
      .order('data').limit(1).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? String((data as Row).data).slice(0, 10) : null
  } catch (e) {
    console.error('Etapas de entrada: não foi possível ler o primeiro lote do cliente', e)
    return null
  }
}

// O primeiro dia com lote guardado na corretora (qualquer lote, de qualquer cliente: na Genial, 02/01/2026)
export const inicioDosLotes = cache(async (corretora: Corretora): Promise<string | null> => {
  try {
    const { db } = await equipe()
    const { data, error } = await db.from('lotes').select('data').eq('corretora', corretora).order('data').limit(1).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? String((data as Row).data).slice(0, 10) : null
  } catch (e) {
    console.error('Etapas de entrada: não foi possível ler o primeiro dia de lotes da corretora', e)
    return null
  }
})

// ── Parâmetros ──────────────────────────────────────────────────────────────
// As etapas da corretora (as de todas e as dela, ativas ou não), na ordem
export function etapasDosParametros(corretora: Corretora): Promise<LeituraDasEtapas<EtapaDeEntrada[]>> {
  return tolerante(async () => {
    const etapas = await lerEtapas()
    return etapas && etapasDaTela(etapas, corretora)
  }, 'as etapas de Parâmetros')
}
