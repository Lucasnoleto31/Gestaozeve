'use server'

// Grava a tabela de níveis, a régua de pontos e quem está no modelo de remuneração por níveis (S62), editados em
// Comissões › Pagamentos e regras. Só o admin. A conta fica em remuneracao.ts; as leituras, em consultasRemuneracao.ts.
import { revalidatePath } from 'next/cache'
import { mesmaPessoa } from '@/lib/texto'
import { fmtDate, hojeBrasil } from '@/lib/periodo'
import { relacaoAusente } from './ativacao'
import { falha, somenteAdmin } from './guard'
import { mesAtual, mesCurto, parseMes } from './meses'
import type { Resultado } from './tipos'

const SEM_S62 = 'A tabela de níveis ainda não existe no banco: rode a S62 (supabase-s62-remuneracao-niveis.sql) no Supabase.'
const SEM_S75 = 'A lista de contas que não contam ainda não existe no banco: rode a S75 (supabase-s75-comissao-nao-conta.sql) no Supabase.'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const semTabela = (e: { code?: string; message: string } | null) => !!e && (['PGRST205', 'PGRST204', '42P01', '42703'].includes(e.code ?? '') || /does not exist|could not find/i.test(e.message))

export type NivelForm = {
  nivel: number; pontosMin: number; fixo: number; abertura: number; ativacao: number
  reativacaoVolta: number; reativacao3Meses: number; bonus1AnoPct: number; bonusDepoisPct: number   // bônus em % (5 = 5 %)
}

const valido = (v: number, max = 1e7) => Number.isFinite(v) && v >= 0 && v <= max

// Uma tabela nova vale a partir do mês escolhido; os meses anteriores seguem a tabela de antes
export async function salvarTabelaNiveis(vigenciaIn: string, niveis: NivelForm[]): Promise<Resultado<{ vigencia: string }>> {
  try {
    const { db } = await somenteAdmin()
    const vigencia = parseMes(vigenciaIn)
    if (!vigencia) throw new Error('Escolha o mês em que a tabela passa a valer.')
    if (niveis.length < 1 || niveis.length > 9) throw new Error('A tabela precisa ter de 1 a 9 níveis.')
    const ordem = [...niveis].sort((a, b) => a.nivel - b.nivel)
    ordem.forEach((n, i) => {
      if (n.nivel !== i + 1) throw new Error('Os níveis precisam ser 1, 2, 3… sem pular.')
      const nums = [n.pontosMin, n.fixo, n.abertura, n.ativacao, n.reativacaoVolta, n.reativacao3Meses]
      if (!nums.every(v => valido(v)) || !valido(n.bonus1AnoPct, 100) || !valido(n.bonusDepoisPct, 100)) throw new Error(`Nível ${n.nivel}: use números a partir de zero (bônus até 100 %).`)
      if (i === 0 && n.pontosMin !== 0) throw new Error('O Nível 1 começa em 0 ponto.')
      if (i > 0 && n.pontosMin <= ordem[i - 1].pontosMin) throw new Error(`Nível ${n.nivel}: os pontos precisam ser maiores que os do Nível ${n.nivel - 1}.`)
    })
    const linhas = ordem.map(n => ({
      vigencia, nivel: n.nivel, pontos_min: n.pontosMin, fixo: n.fixo, abertura: n.abertura, ativacao: n.ativacao,
      reativacao_volta: n.reativacaoVolta, reativacao_3meses: n.reativacao3Meses, bonus_1ano: n.bonus1AnoPct / 100, bonus_depois: n.bonusDepoisPct / 100,
      updated_at: new Date().toISOString(),
    }))
    const { error } = await db.from('remuneracao_niveis').upsert(linhas, { onConflict: 'vigencia,nivel' })
    if (error) { if (semTabela(error)) throw new Error(SEM_S62); falha(error, 'remuneracao_niveis') }
    const { error: e2 } = await db.from('remuneracao_niveis').delete().eq('vigencia', vigencia).gt('nivel', ordem.length)
    if (e2) falha(e2, 'remuneracao_niveis')
    revalidatePath('/comissoes')
    return { ok: true, dados: { vigencia } }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Erro inesperado' }
  }
}

export type ReguaForm = {
  pontosAtivacaoGenial: number; pontosAtivacaoBtg: number; pontosReativacao: number; reaisPorPonto: number
  genialRetencaoPct: number; genialPisCofinsPct: number; genialIrPct: number; genialPlataformaLote: number
}

export async function salvarRegua(vigenciaIn: string, f: ReguaForm): Promise<Resultado<{ vigencia: string }>> {
  try {
    const { db } = await somenteAdmin()
    const vigencia = parseMes(vigenciaIn)
    if (!vigencia) throw new Error('Escolha o mês em que a régua passa a valer.')
    if (![f.pontosAtivacaoGenial, f.pontosAtivacaoBtg, f.pontosReativacao, f.genialPlataformaLote].every(v => valido(v, 1000))) throw new Error('Pontos e plataforma: números a partir de zero.')
    if (!(f.reaisPorPonto > 0)) throw new Error('O líquido que vale 1 ponto precisa ser maior que zero.')
    if (![f.genialRetencaoPct, f.genialPisCofinsPct, f.genialIrPct].every(v => valido(v, 100))) throw new Error('Percentuais da Genial: de 0 a 100.')
    const { error } = await db.from('remuneracao_regua').upsert({
      vigencia, pontos_ativacao_genial: f.pontosAtivacaoGenial, pontos_ativacao_btg: f.pontosAtivacaoBtg, pontos_ativacao_xp: f.pontosAtivacaoGenial,
      pontos_reativacao: f.pontosReativacao, reais_por_ponto: f.reaisPorPonto, genial_retencao_pct: f.genialRetencaoPct, genial_pis_cofins_pct: f.genialPisCofinsPct,
      genial_ir_pct: f.genialIrPct, genial_plataforma_lote: f.genialPlataformaLote, updated_at: new Date().toISOString(),
    }, { onConflict: 'vigencia' })
    if (error) { if (semTabela(error)) throw new Error(SEM_S62); falha(error, 'remuneracao_regua') }
    revalidatePath('/comissoes')
    return { ok: true, dados: { vigencia } }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Erro inesperado' }
  }
}

// Põe ou tira uma pessoa do modelo. nivelDesde vazio = fora do modelo (volta a comissão por conta);
// trabalhaDesde = primeiro mês trabalhado (os meses antes dele não entram na média de pontos)
export async function salvarPessoaNoModelo(nome: string, nivelDesdeIn: string, trabalhaDesdeIn: string): Promise<Resultado<null>> {
  try {
    const { db } = await somenteAdmin()
    const nivelDesde = nivelDesdeIn.trim() ? parseMes(nivelDesdeIn) : null
    const trabalhaDesde = trabalhaDesdeIn.trim() ? parseMes(trabalhaDesdeIn) : null
    if (nivelDesdeIn.trim() && !nivelDesde) throw new Error('Mês de entrada no modelo inválido.')
    if (trabalhaDesdeIn.trim() && !trabalhaDesde) throw new Error('Mês de início do trabalho inválido.')
    if (nivelDesde && trabalhaDesde && trabalhaDesde > nivelDesde) throw new Error('O início do trabalho não pode ser depois da entrada no modelo.')
    const { data, error } = await db.from('responsaveis').update({ nivel_desde: nivelDesde, trabalha_desde: trabalhaDesde }).eq('nome', nome).select('nome')
    if (error) { if (semTabela(error)) throw new Error(SEM_S62); falha(error, 'responsaveis') }
    if (!data?.length) throw new Error(`${nome} não está em Parâmetros › Responsáveis.`)
    revalidatePath('/comissoes')
    return { ok: true, dados: null }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Erro inesperado' }
  }
}

// ── Contas que não contam (S75) ──────────────────────────────────────────────
// O admin tira um cliente da comissão de uma pessoa da equipe (e devolve com "Volta a contar"). Só o admin que não
// está na remuneração por níveis: quem está no modelo não mexe nem nas próprias contas nem nas de outra pessoa (tirar
// a conta de alguém pode passar o cliente para a base de quem marcou). A conferência é pelo nome do usuário, como no
// resto do sistema; por isso cada marca e cada "Volta a contar" grava também o usuário, e a desfeita fica como histórico.
async function pessoaDaLista(db: Awaited<ReturnType<typeof somenteAdmin>>['db'], pessoa: string, quem: string | null | undefined): Promise<{ nome: string; entrada: string }> {
  const { data, error } = await db.from('responsaveis').select('nome, nivel_desde')
  if (error) { if (semTabela(error)) throw new Error(SEM_S62); falha(error, 'responsaveis') }
  const todos = (data ?? []) as { nome: string; nivel_desde: string | null }[]
  const r = todos.find(x => x.nome === pessoa)
  if (!r) throw new Error(`${pessoa} não está em Parâmetros › Responsáveis.`)
  if (!r.nivel_desde) throw new Error(`${r.nome} não está na remuneração por níveis: a lista vale só para quem está no modelo.`)
  if (todos.some(x => x.nivel_desde && mesmaPessoa(quem, x.nome))) throw new Error('Só um admin que não está na remuneração por níveis pode tirar ou devolver contas da comissão.')
  const entrada = parseMes(r.nivel_desde)
  if (!entrada) throw new Error(`A entrada de ${r.nome} no modelo de níveis está sem mês: confira em Parâmetros › Responsáveis.`)
  return { nome: r.nome, entrada }
}

// desdeIn = o 1º mês em que a conta não conta ('YYYY-MM-01'): da entrada da pessoa no modelo até o mês atual; os
// meses de antes ficam como foram pagos (Lucas, 22/12/2026: "Só de dezembro em diante")
export async function naoContarNaComissao(clienteId: string, pessoaIn: string, motivoIn: string, desdeIn: string): Promise<Resultado<null>> {
  try {
    const { db, profile } = await somenteAdmin()
    if (!UUID.test(clienteId)) throw new Error('Cliente inválido.')
    const motivo = motivoIn.trim().replace(/\s+/g, ' ')
    if (motivo.length < 3) throw new Error('Escreva o motivo (só o admin vê).')
    if (motivo.length > 300) throw new Error('O motivo pode ter até 300 letras.')
    const { nome: pessoa, entrada } = await pessoaDaLista(db, pessoaIn, profile.nome)
    const desde = parseMes(desdeIn)
    if (!desde || !/^\d{4}-\d{2}-01$/.test(desdeIn)) throw new Error('Escolha o mês a partir do qual a conta não conta.')
    if (desde < entrada) throw new Error(`O mês não pode ser antes da entrada de ${pessoa} no modelo de níveis (${mesCurto(entrada)}).`)
    if (desde > mesAtual()) throw new Error('O mês não pode ser depois do mês atual.')
    // uma linha nova a cada marca: a desfeita antes fica como histórico (o banco aceita uma só que vale por vez)
    const { error } = await db.from('comissao_nao_conta').insert({
      cliente_id: clienteId, pessoa, motivo, desde, marcado_em: fmtDate(hojeBrasil()), marcado_por: profile.user_id, marcado_por_nome: profile.nome,
    })
    if (error) {
      if (relacaoAusente(error)) throw new Error(SEM_S75)
      if (error.code === '23503') throw new Error('Cliente não encontrado.')
      if (error.code === '23505') throw new Error(`Esta conta já não conta para ${pessoa}.`)
      falha(error, 'comissao_nao_conta')
    }
    revalidatePath('/', 'layout')
    return { ok: true, dados: null }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Erro inesperado' }
  }
}

// A linha fica na tabela, com quem desfez (o usuário) e quando
export async function voltarAContarNaComissao(clienteId: string, pessoaIn: string): Promise<Resultado<null>> {
  try {
    const { db, profile } = await somenteAdmin()
    if (!UUID.test(clienteId)) throw new Error('Cliente inválido.')
    const { nome: pessoa } = await pessoaDaLista(db, pessoaIn, profile.nome)
    const agora = new Date().toISOString()
    const { data, error } = await db.from('comissao_nao_conta')
      .update({ desfeito_em: agora, desfeito_por: profile.user_id, desfeito_por_nome: profile.nome, updated_at: agora })
      .eq('cliente_id', clienteId).eq('pessoa', pessoa).is('desfeito_em', null).select('cliente_id')
    if (error) { if (relacaoAusente(error)) throw new Error(SEM_S75); falha(error, 'comissao_nao_conta') }
    if (!data?.length) throw new Error(`Esta conta já conta para ${pessoa}.`)
    revalidatePath('/', 'layout')
    return { ok: true, dados: null }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Erro inesperado' }
  }
}
