'use server'

// Escritas das etapas de entrada (S70): marcar e desmarcar a etapa manual de um cliente (a janela "Etapas de
// entrada" da Ativação e o cartão da ficha) e, em Parâmetros, criar, renomear, ordenar, ativar e desativar uma
// etapa. As regras ficam em etapas.ts; aqui só se confere o acesso, se lê o que a regra precisa e se grava.
// A marca é só informação ao lado: não mexe na lista de quem chamar, nos contatos, no Perdido, no status da
// conta, em receita nem em comissão. Nenhuma etapa é apagada (as marcas dos clientes travam a chave, S70):
// para tirar uma etapa da Ativação, Parâmetros a desativa.
import { revalidatePath } from 'next/cache'
import { CORRETORA_SLUG, type Corretora } from '@/lib/corretoras'
import { fmtDate, hojeBrasil } from '@/lib/periodo'
import { relacaoAusente } from './ativacao'
import { clienteDaAtivacao } from './consultasAtivacao'
import { conferirEtapa, erroNaData, estadoValido, etapaDaLinha, type CamposDaEtapa, type EtapaDeEntrada, type MarcaDeEtapa } from './etapas'
import { corretoraValida, equipe, falha, somenteAdmin, type Admin } from './guard'
import type { Resultado } from './tipos'

const SEM_S70 = 'Etapas de entrada ainda não ativadas no banco: rode a S70 no Supabase'
const FORA_DA_CORRETORA = 'Cliente não encontrado nesta corretora'
const ETAPA_FORA = 'Esta etapa não está ativa nesta corretora. Atualize a página.'
const COLUNAS = 'id, nome, nome_curto, ordem, aceita_nao_se_aplica, ativo, corretora'

async function tentar<T>(fn: () => Promise<T>): Promise<Resultado<T>> {
  try {
    return { ok: true, dados: await fn() }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Erro inesperado' }
  }
}

// As páginas da corretora (a Ativação e a ficha do cliente)
function revalidar(corretora: Corretora) {
  revalidatePath(`/${CORRETORA_SLUG[corretora]}`, 'layout')
}

const ehUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)
function idValido(v: unknown, oQue: string): string {
  if (!ehUuid(v)) throw new Error(`${oQue} inválido`)
  return v
}

// Erro do banco: a tabela que ainda não existe vira o aviso da S70; o resto aparece como veio
function erroDoBanco(error: { code?: string; message: string }, tabela: string): never {
  if (relacaoAusente(error)) throw new Error(SEM_S70)
  falha(error, tabela)
}

async function etapaDoBanco(db: Admin, id: string): Promise<EtapaDeEntrada | null> {
  const { data, error } = await db.from('ativacao_etapas').select(COLUNAS).eq('id', id).maybeSingle()
  if (error) erroDoBanco(error, 'ativacao_etapas')
  return data ? etapaDaLinha(data as Record<string, unknown>) : null
}

// Marca a etapa manual de um cliente: cumprida (com o dia em que foi cumprida: padrão hoje, nunca futuro) ou
// "não se aplica" (só nas etapas que aceitam). Marcar de novo troca a marca (é assim que a data se corrige
// depois). As conferências são as do Perdido (marcarPerdido): a corretora tem de ser uma das de quem está logado,
// só a equipe grava e o cliente é relido no servidor (tem de ser desta corretora). A etapa também é relida: tem
// de estar ativa e valer para esta corretora.
export async function marcarEtapa(corretoraIn: string, clienteId: string, etapaId: string, estado: string, data: string | null) {
  return tentar(async (): Promise<MarcaDeEtapa> => {
    const corretora = await corretoraValida(corretoraIn)
    const { db, profile } = await equipe()
    const id = idValido(clienteId, 'Cliente')
    const etapaPedida = idValido(etapaId, 'Etapa')
    const qual = estadoValido(estado)
    if (!qual) throw new Error('Marca de etapa desconhecida')
    let dia: string | null = null
    if (qual === 'cumprida') {
      const erro = erroNaData(data, fmtDate(hojeBrasil()))
      if (erro) throw new Error(erro)
      dia = (data ?? '').slice(0, 10)
    }
    const [etapa, cliente] = await Promise.all([etapaDoBanco(db, etapaPedida), clienteDaAtivacao(corretora, id)])
    if (!etapa || !etapa.ativo || (etapa.corretora != null && etapa.corretora !== corretora)) throw new Error(ETAPA_FORA)
    if (qual === 'nao_se_aplica' && !etapa.aceita_nao_se_aplica) throw new Error(`"${etapa.nome}" não aceita "não se aplica"`)
    if (!cliente) throw new Error(FORA_DA_CORRETORA)
    const marca = {
      cliente_id: id, corretora, etapa_id: etapa.id, estado: qual, data: dia, marcado_por: profile.user_id, marcado_por_nome: profile.nome,
      created_at: new Date().toISOString(),   // na marca refeita vale a hora de agora, não a da primeira vez
    }
    const { error } = await db.from('cliente_etapas').upsert(marca, { onConflict: 'cliente_id,corretora,etapa_id' })
    if (error) erroDoBanco(error, 'cliente_etapas')
    revalidar(corretora)
    return { etapa_id: etapa.id, estado: qual, data: dia, por: profile.nome }
  })
}

// Desmarca: a etapa volta a pendente (apaga a marca). As conferências do "Desfazer" do Perdido.
export async function desmarcarEtapa(corretoraIn: string, clienteId: string, etapaId: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await equipe()
    const id = idValido(clienteId, 'Cliente')
    const etapa = idValido(etapaId, 'Etapa')
    const { data, error } = await db.from('cliente_etapas').delete().eq('cliente_id', id).eq('corretora', corretora).eq('etapa_id', etapa).select('etapa_id')
    if (error) erroDoBanco(error, 'cliente_etapas')
    revalidar(corretora)
    return { desmarcada: (data ?? []).length > 0 }
  })
}

// Parâmetros › Etapas de entrada: cria (id vazio) ou altera uma etapa: nome, nome curto, ordem, se aceita "não se
// aplica", se está ativa e se vale para todas as corretoras ou só para uma. Só o administrador, como as outras
// ações de Parâmetros. O nome curto não pode repetir o de outra etapa (de nenhuma corretora: o endereço da
// Ativação o usa) nem os nomes que o sistema já usa. A corretora, quando há, tem de ser uma das dele.
export async function salvarEtapa(etapaId: string | null, campos: Partial<CamposDaEtapa>) {
  return tentar(async () => {
    const { db } = await somenteAdmin()
    const id = etapaId ? idValido(etapaId, 'Etapa') : null
    const { data: todas, error: erroLeitura } = await db.from('ativacao_etapas').select('id, nome_curto')
    if (erroLeitura) erroDoBanco(erroLeitura, 'ativacao_etapas')
    const outras = ((todas ?? []) as { id: unknown; nome_curto: unknown }[]).filter(r => String(r.id) !== id).map(r => ({ nome_curto: String(r.nome_curto ?? '') }))
    const conferido = conferirEtapa(campos, outras)
    if (!conferido.ok) throw new Error(conferido.erro)
    const c = conferido.campos
    if (c.corretora) await corretoraValida(c.corretora)
    const registro = { ...c, updated_at: new Date().toISOString() }
    const r = id
      ? await db.from('ativacao_etapas').update(registro).eq('id', id).select('id')
      : await db.from('ativacao_etapas').insert(registro).select('id')
    if (r.error) erroDoBanco(r.error, 'ativacao_etapas')
    const gravada = ((r.data ?? []) as { id: unknown }[])[0]
    if (!gravada) throw new Error('Etapa não encontrada. Atualize a página.')
    // vale para a Ativação e a ficha das corretoras todas
    revalidatePath('/', 'layout')
    return { id: String(gravada.id) }
  })
}
