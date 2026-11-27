'use server'

// Gravação das regras de receita da Carteira em Parâmetros (Bovespa, consórcio e seguro). Só o administrador.
// Ação própria, como a dos custos fixos e a dos parceiros: confere a regra, grava na forma curta e não
// recalcula os lotes (salvarParametro recalcula a corretora inteira para qualquer chave desconhecida).
import { revalidatePath } from 'next/cache'
import { CORRETORA_SLUG } from '@/lib/corretoras'
import { corretoraValida, somenteAdmin } from './guard'
import { CHAVE_CONSORCIO, CHAVE_SEGURO, gravarRegraConsorcio, gravarRegraSeguro, lerRegraConsorcio, lerRegraSeguro } from './consorcioSeguro'
import { CHAVE_BOVESPA_DESDE, CHAVE_BOVESPA_PCT, lerDesdeBovespa, lerPctBovespa } from './receitaBovespa'

type Resultado<T> = { ok: true; dados: T } | { ok: false; erro: string }

const DESCRICAO: Record<string, string> = {
  [CHAVE_BOVESPA_PCT]: 'Receita de Bovespa: % do financeiro negociado (ações, FIIs, ETFs, BDRs e opções)',
  [CHAVE_BOVESPA_DESDE]: 'Receita de Bovespa: mês a partir do qual conta (AAAA-MM)',
  [CHAVE_CONSORCIO]: 'Consórcio: "% da carta:% da Zeve" (sem o segundo número, a Zeve fica com tudo); de uma vez, no mês da venda',
  [CHAVE_SEGURO]: 'Seguro: "% de cada parcela do prêmio:meses:% da Zeve" (sem o último número, a Zeve fica com tudo)',
}

// valida e devolve a forma gravada; null = inválida
function normalizar(chave: string, valor: string): string | null {
  const v = valor.trim()
  switch (chave) {
    case CHAVE_BOVESPA_PCT: { const n = lerPctBovespa(v); return n == null ? null : String(n).replace('.', ',') }
    case CHAVE_BOVESPA_DESDE: { const d = lerDesdeBovespa(v); return d ? d.slice(0, 7) : null }
    case CHAVE_CONSORCIO: { const r = lerRegraConsorcio(v); return r ? gravarRegraConsorcio(r) : null }
    case CHAVE_SEGURO: { const r = lerRegraSeguro(v); return r ? gravarRegraSeguro(r) : null }
    default: return null
  }
}

export async function salvarRegraCarteira(corretoraIn: string, chave: string, valor: string): Promise<Resultado<{ valor: string }>> {
  try {
    const { db } = await somenteAdmin()
    const corretora = await corretoraValida(corretoraIn)
    if (!(chave in DESCRICAO)) return { ok: false, erro: 'Parâmetro desconhecido' }
    const gravar = normalizar(chave, String(valor ?? ''))
    if (gravar == null) return { ok: false, erro: `Regra inválida. ${DESCRICAO[chave]}` }
    const { error } = await db.from('parametros').upsert({ corretora, chave, valor: gravar, descricao: DESCRICAO[chave], updated_at: new Date().toISOString() }, { onConflict: 'corretora,chave' })
    if (error) return { ok: false, erro: error.message }
    revalidatePath(`/${CORRETORA_SLUG[corretora]}`, 'layout')
    revalidatePath('/dashboard')
    revalidatePath('/comissoes')
    return { ok: true, dados: { valor: gravar } }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Não consegui gravar a regra' }
  }
}
