'use server'

// Grava os custos em reais de um parceiro num mês (S72): a plataforma, que muda todo mês e sai da parte dele na
// receita da Genial na mesma proporção da regra dele. Só o admin. A conta fica em custosParceiros.ts.
import { revalidatePath } from 'next/cache'
import { falha, somenteAdmin } from './guard'
import { parseMes } from './meses'
import type { Resultado } from './tipos'

const SEM_S72 = 'Os custos dos parceiros ainda não existem no banco: rode a S72 (supabase-s72-custos-parceiros.sql) no Supabase.'
const semTabela = (e: { code?: string; message: string } | null) => !!e && (['PGRST205', 'PGRST204', '42P01', '42703'].includes(e.code ?? '') || /does not exist|could not find/i.test(e.message))

// valor vazio ou zero apaga o custo daquele mês
export async function salvarCustoDoMes(parceiro: string, mesIn: string, item: string, valorIn: number | null): Promise<Resultado<null>> {
  try {
    const { db } = await somenteAdmin()
    const mes = parseMes(mesIn)
    const nome = parceiro.trim(), oQue = item.trim() || 'Plataforma'
    if (!nome) throw new Error('Parceiro não informado.')
    if (!mes) throw new Error('Escolha o mês do custo.')
    if (valorIn != null && (!Number.isFinite(valorIn) || valorIn < 0 || valorIn > 10_000_000)) throw new Error('Use um valor em reais a partir de zero.')
    const chave = { parceiro: nome, corretora: 'GENIAL', mes_ref: mes, item: oQue }
    const { error } = !valorIn
      ? await db.from('parceiro_custos_mes').delete().match(chave)
      : await db.from('parceiro_custos_mes').upsert({ ...chave, valor: Math.round(valorIn * 100) / 100, updated_at: new Date().toISOString() }, { onConflict: 'parceiro,corretora,mes_ref,item' })
    if (error) { if (semTabela(error)) throw new Error(SEM_S72); falha(error, 'parceiro_custos_mes') }
    revalidatePath('/comissoes')
    return { ok: true, dados: null }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Erro inesperado' }
  }
}
