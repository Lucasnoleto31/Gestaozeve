'use server'

// Gravação do arquivo BOVESPA da Genial (negócios em ações por dia), pela tela Importar › "Bovespa (ações)". Só o
// administrador, como as outras importações. O navegador lê os arquivos (lerBovespa) e manda os dias em grupos; aqui
// cada dia vira uma importação do tipo 'bovespa' no Histórico (o Desfazer de lá apaga a importação e os negócios
// saem junto, ON DELETE CASCADE) e os negócios vão para bovespa_negocios pela importar_bovespa (S65), que liga cada
// um ao cliente pela conta.
// "Subir o mesmo arquivo de novo não duplica": a importação nova do dia entra primeiro e só depois as anteriores do
// mesmo dia saem, com os negócios delas. Se a gravação do dia falhar, a nova sai e a anterior fica como estava.
// O dia sem negócio também vira importação (0 linhas): é o registro de que o dia foi lançado.
import { revalidatePath } from 'next/cache'
import { CORRETORA_SLUG, type Corretora } from '@/lib/corretoras'
import { fmtDate, hojeBrasil } from '@/lib/periodo'
import { corretoraValida, falha, num, somenteAdmin, str, type Admin } from './guard'
import { relacaoAusente } from './ativacao'
import { funcaoAusente } from './consultas'
import { ehIso } from './meses'
import { diaMes } from './carteira'
import { contasDistintas, somaVolume, temImportacaoBovespa, type DiaDoEnvio, type LinhaBovespaArquivo } from './bovespaArquivo'
import type { Resultado } from './tipos'

type Row = Record<string, unknown>
type Quem = { user_id: string; nome: string }

const SEM_S65 = 'A importação de Bovespa ainda não está ativada no banco: rode a S65 no Supabase.'
const BLOCO = 1000          // linhas por chamada da importar_bovespa
const MAX_DIAS = 10         // por chamada (a tela manda até 5)
const MAX_LINHAS = 10000    // por chamada (a tela manda até 4.000; um dia nunca se divide)

async function tentar<T>(fn: () => Promise<T>): Promise<Resultado<T>> {
  try {
    return { ok: true, dados: await fn() }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Erro inesperado' }
  }
}

async function corretoraComBovespa(corretoraIn: string): Promise<Corretora> {
  const corretora = await corretoraValida(corretoraIn)
  if (!temImportacaoBovespa(corretora)) throw new Error('O arquivo de Bovespa só entra na Genial')
  return corretora
}

// A S65 rodou? Sem a tabela dos negócios nada é gravado
async function exigirS65(db: Admin) {
  const { error } = await db.from('bovespa_negocios').select('id').limit(1)
  if (error) {
    if (relacaoAusente(error)) throw new Error(SEM_S65)
    falha(error, 'bovespa_negocios')
  }
}

// As telas que mostram o Bovespa: Importar, Receita, Painel e a ficha do cliente (todas no layout da corretora) e o Início
function revalidar(corretora: Corretora) {
  revalidatePath(`/${CORRETORA_SLUG[corretora]}`, 'layout')
  revalidatePath('/dashboard')
}

// O que vem do navegador é conferido de novo: a linha tem de ser do dia, ter ativo e um volume que seja número
const txt = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)
function linhaDoDia(l: LinhaBovespaArquivo, dia: string): LinhaBovespaArquivo | null {
  const ativo = txt(l?.ativo, 40).toUpperCase()
  const volume = Number(l?.volume)
  if (String(l?.data ?? '') !== dia || !ativo || !Number.isFinite(volume)) return null
  return {
    data: dia, conta: txt(l.conta, 30).replace(/\D/g, ''), conta_digito: txt(l.conta_digito, 30).replace(/\D/g, ''),
    id_cliente: txt(l.id_cliente, 40), nome_cliente: txt(l.nome_cliente, 200), ativo, classe_anbima: txt(l.classe_anbima, 80),
    volume: Math.round(volume * 100) / 100, assessor: txt(l.assessor, 120), id_assessor: txt(l.id_assessor, 40), modo: txt(l.modo, 40).toUpperCase(),
  }
}

// Um dia gravado: negócios gravados, volume, contas do dia, quantas delas não acharam cliente no cadastro e se trocou
// o que já estava gravado nesse dia
export type DiaBovespaGravado = { data: string; nome: string; negocios: number; volume: number; contas: number; semCliente: number; trocou: boolean }
// falha = o dia em que a gravação parou: os dias antes dele ficaram gravados; ele e os depois dele, não.
// semClienteNaCorretora = as contas do Bovespa sem cliente depois de gravar (bovespa_nao_cadastrados); vem no último
// grupo do envio (fim) ou quando a gravação parou
export type BovespaGravado = { dias: DiaBovespaGravado[]; falha: { data: string; erro: string } | null; semClienteNaCorretora: number | null }

type DiaPreparado = { data: string; nome: string; linhas: LinhaBovespaArquivo[]; ignoradas: number }

// Grava os dias de um grupo, um de cada vez. fim = é o último grupo do envio: só então liga de novo os negócios de dias
// anteriores, conta as contas sem cliente e atualiza as telas (a tela manda os grupos em sequência).
export async function importarBovespa(corretoraIn: string, dias: DiaDoEnvio[], fim = true): Promise<Resultado<BovespaGravado>> {
  return tentar(async () => {
    const corretora = await corretoraComBovespa(corretoraIn)
    const { db, profile } = await somenteAdmin()
    // o grupo inteiro é conferido antes de gravar o primeiro dia
    if (!Array.isArray(dias) || !dias.length) throw new Error('Escolha os arquivos de Bovespa')
    if (dias.length > MAX_DIAS) throw new Error(`No máximo ${MAX_DIAS} dias por vez`)
    const hoje = fmtDate(hojeBrasil())
    const vistos = new Set<string>()
    let enviadas = 0
    const preparados: DiaPreparado[] = dias.map(d => {
      const data = String(d?.data ?? '')
      if (!ehIso(data)) throw new Error('Dia inválido no envio')
      if (data > hoje) throw new Error(`O dia ${diaMes(data)} é depois de hoje`)
      if (vistos.has(data)) throw new Error(`O dia ${diaMes(data)} veio duas vezes`)
      vistos.add(data)
      const brutas = Array.isArray(d.linhas) ? d.linhas : []
      enviadas += brutas.length
      const linhas = brutas.map(l => linhaDoDia(l, data)).filter((l): l is LinhaBovespaArquivo => l !== null)
      const descartadas = Math.max(0, Math.trunc(num(d.descartadas)) || 0)
      return { data, nome: txt(d.nome, 200) || `BOVESPA_${data.replace(/-/g, '')}.csv`, linhas, ignoradas: brutas.length - linhas.length + descartadas }
    })
    if (enviadas > MAX_LINHAS) throw new Error(`Negócios demais para uma gravação só (mais de ${MAX_LINHAS.toLocaleString('pt-BR')})`)
    await exigirS65(db)

    const out: BovespaGravado = { dias: [], falha: null, semClienteNaCorretora: null }
    for (const d of preparados) {
      try {
        out.dias.push(await gravarDia(db, corretora, profile, d))
      } catch (e) {
        const erro = e instanceof Error ? e.message : 'Erro inesperado'
        if (!out.dias.length && erro === SEM_S65) throw e   // nada foi gravado: só o aviso da S65
        out.falha = { data: d.data, erro }
        break
      }
    }
    if (fim || out.falha) {
      // o que já foi gravado está gravado: a conta das contas sem cliente é só informação e não derruba o resultado
      try { out.semClienteNaCorretora = await fecharEnvio(db, corretora) } catch { out.semClienteNaCorretora = null }
      revalidar(corretora)
    }
    return out
  })
}

async function gravarDia(db: Admin, corretora: Corretora, quem: Quem, d: DiaPreparado): Promise<DiaBovespaGravado> {
  const volume = somaVolume(d.linhas)
  const contas = contasDistintas(d.linhas)
  const { data: imp, error } = await db.from('importacoes').insert({
    corretora, tipo: 'bovespa', nome_arquivo: d.nome, linhas: d.linhas.length, linhas_novas: 0, linhas_ignoradas: d.ignoradas,
    data_min: d.data, data_max: d.data, detalhes: { status: 'em andamento', volume, contas },
    criado_por: quem.user_id, criado_por_nome: quem.nome,
  }).select('id').single()
  if (error) {
    if (/check constraint|importacoes_tipo/i.test(error.message)) throw new Error(SEM_S65)
    falha(error, 'importacoes')
  }
  const id = String((imp as Row).id)

  // 1. os negócios do dia e quantas contas não acharam cliente; dando errado, a importação nova sai e a anterior fica
  let gravados = 0, semCliente = 0, trocadas = 0
  try {
    for (let i = 0; i < d.linhas.length; i += BLOCO) {
      const { data: n, error: e } = await db.rpc('importar_bovespa', { p_corretora: corretora, p_importacao_id: id, p_linhas: d.linhas.slice(i, i + BLOCO) })
      if (e) {
        if (funcaoAusente(e)) throw new Error(SEM_S65)
        falha(e, 'importar_bovespa')
      }
      gravados += num(n)
    }
    if (gravados) semCliente = await contasSemCliente(db, id)
    // 2. só agora sai o que estava gravado nesse dia (os negócios vão junto)
    const { count, error: e2 } = await db.from('importacoes').delete({ count: 'exact' })
      .eq('corretora', corretora).eq('tipo', 'bovespa').eq('data_min', d.data).eq('data_max', d.data).neq('id', id)
    if (e2) falha(e2, 'importacoes')
    trocadas = count ?? 0
  } catch (e) {
    await db.from('importacoes').delete().eq('id', id)
    throw e
  }
  // 3. a importação fica concluída (os negócios já estão no lugar: se só isto falhar, o dia aparece como incompleto
  //    no Histórico e subir o arquivo de novo resolve)
  const { count: atualizadas, error: e3 } = await db.from('importacoes').update({
    linhas_novas: gravados, detalhes: { status: 'concluída', volume, contas, sem_cliente: semCliente, substituidas: trocadas },
  }, { count: 'exact' }).eq('id', id)
  if (e3) falha(e3, 'importacoes')
  // outra gravação do mesmo dia, ao mesmo tempo, tirou esta: o dia precisa ser conferido
  if (atualizadas === 0) throw new Error(`outra importação do dia ${diaMes(d.data)} entrou ao mesmo tempo; confira o Histórico e suba o arquivo de novo`)
  return { data: d.data, nome: d.nome, negocios: gravados, volume, contas, semCliente, trocou: trocadas > 0 }
}

// Contas da importação que ficaram sem cliente (a mesma chave da bovespa_nao_cadastrados)
async function contasSemCliente(db: Admin, importacaoId: string): Promise<number> {
  const { data, error } = await db.from('bovespa_negocios').select('conta, conta_digito, id_cliente').eq('importacao_id', importacaoId).is('cliente_id', null).range(0, 9999)
  if (error) falha(error, 'bovespa_negocios')
  return new Set(((data ?? []) as Row[]).map(r => String(r.conta ?? r.conta_digito ?? (r.id_cliente != null ? `ID:${r.id_cliente}` : '?')))).size
}

// Fim do envio: liga também os negócios de dias anteriores cuja conta entrou no cadastro depois (a importar_bovespa liga
// só os da importação) e conta as contas do Bovespa que continuam sem cliente
async function fecharEnvio(db: Admin, corretora: Corretora): Promise<number> {
  const v = await db.rpc('vincular_bovespa', { p_corretora: corretora, p_importacao_id: null })
  if (v.error) falha(v.error, 'vincular_bovespa')
  const { data, error } = await db.rpc('bovespa_nao_cadastrados', { p_corretora: corretora }).range(0, 9999)
  if (error) falha(error, 'bovespa_nao_cadastrados')
  return ((data ?? []) as Row[]).length
}

// Liga uma conta do Bovespa sem cliente a um cliente do cadastro (a lista do bloco Bovespa), como o "Vincular" dos lotes:
// a conta passa a existir no cliente (ou, se já existia sem dono, ganha o dono) e os negócios dela passam a contar para
// ele. A conta nova leva o que o arquivo diz dela: o número com dígito, o ID do cliente na Genial e o assessor.
export async function vincularContaBovespa(corretoraIn: string, conta: string, clienteId: string): Promise<Resultado<{ conta: string }>> {
  return tentar(async () => {
    const corretora = await corretoraComBovespa(corretoraIn)
    const { db } = await somenteAdmin()
    const c = String(conta ?? '').replace(/\D/g, '')
    if (!c) throw new Error('Essa linha não tem número de conta: ela liga sozinha quando o cadastro da Genial trouxer a conta')
    const { data: cli, error: e0 } = await db.from('clientes').select('id').eq('id', String(clienteId ?? '')).maybeSingle()
    if (e0) falha(e0, 'clientes')
    if (!cli) throw new Error('Cliente não encontrado')
    const { data: neg, error: e1 } = await db.from('bovespa_negocios').select('conta_digito, id_cliente, assessor_norm, id_assessor')
      .eq('corretora', corretora).eq('conta', c).order('data', { ascending: false }).limit(1).maybeSingle()
    if (e1) {
      if (relacaoAusente(e1)) throw new Error(SEM_S65)
      falha(e1, 'bovespa_negocios')
    }
    const n = (neg as Row | null) ?? {}
    const { data: ex, error: e2 } = await db.from('contas').select('id, cliente_id, clientes(nome)').eq('corretora', corretora).eq('conta', c).maybeSingle()
    if (e2) falha(e2, 'contas')
    const atual = ex as Row | null
    if (atual?.cliente_id && atual.cliente_id !== clienteId) {
      const dono = ((atual.clientes as Row | null)?.nome as string | undefined) ?? 'outro cliente'
      throw new Error(`A conta ${c} já pertence a ${dono}`)
    }
    const { error: e3 } = atual
      ? await db.from('contas').update({ cliente_id: clienteId, updated_at: new Date().toISOString() }).eq('id', String(atual.id))
      : await db.from('contas').insert({
          corretora, conta: c, cliente_id: clienteId, conta_digito: str(n.conta_digito), id_cliente: str(n.id_cliente),
          id_assessor: str(n.id_assessor), assessor_norm: str(n.assessor_norm), assessor_nome: str(n.assessor_norm),
        })
    if (e3) falha(e3, 'contas')
    // conta principal, lotes e Bovespa da corretora com a conta nova (os três primeiros como no "Vincular" dos lotes)
    for (const [fn, args] of [
      ['marcar_contas_principais', { p_corretora: corretora }],
      ['vincular_lotes', { p_corretora: corretora, p_importacao_id: null }],
      ['recalcular_lotes', { p_corretora: corretora, p_importacao_id: null }],
      ['vincular_bovespa', { p_corretora: corretora, p_importacao_id: null }],
    ] as [string, Record<string, unknown>][]) {
      const { error } = await db.rpc(fn, args)
      if (error) falha(error, fn)
    }
    revalidar(corretora)
    return { conta: c }
  })
}
