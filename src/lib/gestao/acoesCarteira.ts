'use server'

// Escritas da aba Carteira: consórcio e seguro do cliente (S65), com editar e excluir. Só o administrador:
// cada um gera comissão, que entra na receita e nas comissões. Os registros são do cliente e aparecem nas
// fichas de todas as corretoras; vendido_por diz de qual corretora é a regra.
import { revalidatePath } from 'next/cache'
import { CORRETORAS, CORRETORA_SLUG } from '@/lib/corretoras'
import { corretoraValida, somenteAdmin } from './guard'
import { relacaoAusente } from './ativacao'

type Resultado<T> = { ok: true; dados: T } | { ok: false; erro: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ISO = /^\d{4}-\d{2}-\d{2}$/
const SEM_S65 = 'Consórcio e seguro ainda não estão no banco: falta rodar o script S65 no Supabase.'

export type DadosConsorcio = { vendido_por: string; administradora?: string | null; valor_carta: number; parcela?: number | null; inicio: string; fim?: string | null; observacao?: string | null }
export type DadosSeguro = { vendido_por: string; tipo?: string | null; seguradora?: string | null; capital_segurado?: number | null; premio_mensal: number; inicio: string; fim?: string | null; observacao?: string | null }

const texto = (v: unknown, max = 120) => { const t = typeof v === 'string' ? v.trim() : ''; return t ? t.slice(0, max) : null }
const valor = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null)

function periodo(inicio: unknown, fim: unknown): { inicio: string; fim: string | null } {
  if (typeof inicio !== 'string' || !ISO.test(inicio)) throw new Error('Informe a data de início')
  const f = typeof fim === 'string' && fim ? fim : null
  if (f && !ISO.test(f)) throw new Error('Data de fim inválida')
  if (f && f < inicio) throw new Error('O fim não pode ser antes do início')
  return { inicio, fim: f }
}

// o cliente aparece nas fichas de todas as corretoras
function revalidar() {
  for (const c of CORRETORAS) revalidatePath(`/${CORRETORA_SLUG[c]}`, 'layout')
  revalidatePath('/dashboard')
  revalidatePath('/comissoes')
}

async function gravar(tabela: 'cliente_consorcios' | 'cliente_seguros', clienteId: string, id: string | null, campos: Record<string, unknown>): Promise<Resultado<{ id: string }>> {
  const { db, profile } = await somenteAdmin()
  if (!UUID.test(clienteId)) return { ok: false, erro: 'Cliente inválido' }
  if (id != null && !UUID.test(id)) return { ok: false, erro: 'Registro inválido' }
  const r = id
    ? await db.from(tabela).update({ ...campos, updated_at: new Date().toISOString() }).eq('id', id).eq('cliente_id', clienteId).select('id').maybeSingle()
    : await db.from(tabela).insert({ ...campos, cliente_id: clienteId, criado_por: profile.user_id, criado_por_nome: profile.nome }).select('id').maybeSingle()
  if (r.error) return { ok: false, erro: relacaoAusente(r.error) ? SEM_S65 : r.error.message }
  if (!r.data) return { ok: false, erro: 'Registro não encontrado neste cliente' }
  revalidar()
  return { ok: true, dados: { id: String((r.data as { id: string }).id) } }
}

export async function salvarConsorcio(clienteId: string, dados: DadosConsorcio, id: string | null = null): Promise<Resultado<{ id: string }>> {
  try {
    const vendido_por = await corretoraValida(dados?.vendido_por)
    const valor_carta = valor(dados?.valor_carta)
    if (valor_carta == null || valor_carta <= 0) return { ok: false, erro: 'Informe o valor da carta' }
    const parcela = valor(dados?.parcela)
    if (parcela != null && parcela < 0) return { ok: false, erro: 'Parcela inválida' }
    return await gravar('cliente_consorcios', clienteId, id, {
      vendido_por, administradora: texto(dados?.administradora), valor_carta, parcela, ...periodo(dados?.inicio, dados?.fim), observacao: texto(dados?.observacao, 500),
    })
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Não consegui gravar o consórcio' }
  }
}

export async function salvarSeguro(clienteId: string, dados: DadosSeguro, id: string | null = null): Promise<Resultado<{ id: string }>> {
  try {
    const vendido_por = await corretoraValida(dados?.vendido_por)
    const premio_mensal = valor(dados?.premio_mensal)
    if (premio_mensal == null || premio_mensal <= 0) return { ok: false, erro: 'Informe o prêmio mensal' }
    const capital_segurado = valor(dados?.capital_segurado)
    if (capital_segurado != null && capital_segurado < 0) return { ok: false, erro: 'Capital segurado inválido' }
    return await gravar('cliente_seguros', clienteId, id, {
      vendido_por, tipo: texto(dados?.tipo, 60), seguradora: texto(dados?.seguradora), capital_segurado, premio_mensal, ...periodo(dados?.inicio, dados?.fim), observacao: texto(dados?.observacao, 500),
    })
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Não consegui gravar o seguro' }
  }
}

async function excluir(tabela: 'cliente_consorcios' | 'cliente_seguros', clienteId: string, id: string): Promise<Resultado<{ excluidos: number }>> {
  try {
    const { db } = await somenteAdmin()
    if (!UUID.test(clienteId) || !UUID.test(id)) return { ok: false, erro: 'Registro inválido' }
    const { data, error } = await db.from(tabela).delete().eq('id', id).eq('cliente_id', clienteId).select('id')
    if (error) return { ok: false, erro: relacaoAusente(error) ? SEM_S65 : error.message }
    revalidar()
    return { ok: true, dados: { excluidos: (data ?? []).length } }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Não consegui excluir' }
  }
}

export async function excluirConsorcio(clienteId: string, id: string) { return excluir('cliente_consorcios', clienteId, id) }
export async function excluirSeguro(clienteId: string, id: string) { return excluir('cliente_seguros', clienteId, id) }
