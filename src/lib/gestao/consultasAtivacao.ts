// Leituras da página Ativação (só servidor). As regras ficam em ativacao.ts (funções puras); aqui entra o
// que elas precisam do banco. Lucas, 23/11/2026: "Use as regras que já existem, não crie outra conta. Os
// números têm que bater com os cartões de Clientes." e "Calcule isso a partir dos lotes, não grave um
// 'feito' fixo." Por isso a lista sai da mesma clientes_lista da tela Clientes (com o mesmo mês), os
// contatos saem de cliente_contatos ("o mesmo registro de contatos da ficha, sem tabela nova") e os
// ativados saem dos lotes do mês, lidos pelo mesmo predicado do giro. De novo no banco só a marca de
// Perdido (S63) e, se ele quiser, o histórico do responsável (S64): as duas tabelas são lidas com
// tolerância (antes do script, vem vazio e um aviso).
import { cache } from 'react'
import { isCorretora, podeVerCorretora, type Corretora } from '@/lib/corretoras'
import { fmtDate, hojeBrasil } from '@/lib/periodo'
import { normTexto } from '@/lib/texto'
import { clientesLista, funcaoAusente, mapCliente, responsaveisAtivos, todasAsLinhas } from './consultas'
import { equipe, falha, num, str, type Admin } from './guard'
import { diasDeAcoes } from './consultasGiroAcoes'
import { somarDias, somarMeses, type MesRef } from './meses'
import {
  ONDE_LEAD, datasPorCliente, diasParadoDe, girosPorCliente, historicoPorCliente, montarAtivados, montarParaChamar, relacaoAusente, responsavelNaData,
  type ContatoComResultado, type ContatoDeFora, type EventoDeComissao, type LinhaAtivado, type LinhaParaChamar, type LinhaPerdido,
  type MarcaPerdido, type PeriodoAtivador, type VinculoAtivador,
} from './ativacao'
import { ehPessoa, listaDe, quandoChamar, type RegistroDeContato } from './chamarHoje'
import { candidatosDaFila, chaveDaPessoa, lerFilaGravada, type Criticidade, type MotivoNaFila } from './filaDoDia'
import { etapasDaLista, inicioDosLotes } from './consultasEtapas'
import { primeirosGiros } from './consultasPrimeirosGiros'
import { primeirasDoMes, type DiasDosAtivados } from './diasAteOGiro'
import type { EtapaDeEntrada } from './etapas'
import { resultadoValido, type ResultadoDoContato } from './origens'
import { lerNaoContam } from './consultasNaoConta'
import { separarNaoContam } from './remuneracao'
import type { ClienteRow } from './tipos'

type Row = Record<string, unknown>
type Erro = { code?: string; message: string } | null

// Coluna que ainda não existe (comissionado é da S39 e nivel_desde da S62). A tabela que ainda não existe
// (S63 ou S64 não rodaram) é relacaoAusente, em ativacao.ts.
export const colunaAusente = (e: Erro): boolean =>
  !!e && (e.code === '42703' || e.code === 'PGRST204' || /column .* does not exist|could not find the .* column/i.test(e.message))

type Consulta<T> = (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>

// Leitura paginada que devolve null quando a tabela ainda não existe (em vez de derrubar a página)
async function lerSeExistir<T>(consulta: Consulta<T>, contexto: string): Promise<T[] | null> {
  try {
    return await todasAsLinhas<T>(consulta, contexto)
  } catch (e) {
    if (e instanceof Error && relacaoAusente({ message: e.message })) return null
    throw e
  }
}

const hojeIso = () => fmtDate(hojeBrasil())
const limpo = (v: unknown): string | null => str(v)?.trim() || null

// ── Leituras de base (uma vez por requisição) ───────────────────────────────
// A página pede a lista, os cartões e a aba no mesmo carregamento: cada leitura abaixo vai ao banco uma vez
// só por requisição (cache do React), para os números saírem todos da mesma foto.

// A lista de clientes de hoje: a mesma chamada da tela Clientes, com o mesmo mês
const listaAtual = cache((corretora: Corretora, mes: string): Promise<ClienteRow[]> => clientesLista(corretora, mes))

// Os contatos de cliente (cliente_contatos) de todas as corretoras. Leitura paginada e em ordem: o resumo
// que as outras telas usam lê uma página só e traz apenas o total histórico, que não serve à rodada. Vêm as
// corretoras todas porque a lista de hoje (chamarHoje.ts) precisa saber se o mesmo cadastro foi chamado na
// outra; a nota, quem gravou e quando servem para dizer até quando vão os registros da automação. Antes
// da S52, vazio.
// Com a S69 cada contato traz também o id (é nele que o resultado é informado depois), o resultado e o dia
// em que foi informado. Antes dela as duas colunas não existem: a leitura é refeita como sempre foi, os três
// vêm vazios e `semS69` avisa a tela (a falta de coluna é conferida aqui, antes da de tabela: lerSeExistir só
// engole a tabela ausente).
type ContatoLido = RegistroDeContato & { id: string | null; cliente_id: string; corretora: string; data: string; resultado: ResultadoDoContato | null; resultadoEm: string | null }
const contatosDeClientes = cache(async (): Promise<{ contatos: ContatoLido[]; semS69: boolean }> => {
  const { db } = await equipe()
  // na ordem em que foram gravados (o id é sorteado): o contato novo vai sempre para o fim e não embaralha as páginas
  let linhas: Row[] | null, semS69 = false
  try {
    linhas = await lerSeExistir<Row>((de, ate) => db.from('cliente_contatos').select('id, cliente_id, corretora, data, nota, criado_por_nome, created_at, resultado, resultado_em')
      .order('created_at').order('id').range(de, ate), 'cliente_contatos')
  } catch (e) {
    if (!(e instanceof Error && colunaAusente({ message: e.message }))) throw e
    semS69 = true
    linhas = await lerSeExistir<Row>((de, ate) => db.from('cliente_contatos').select('cliente_id, corretora, data, nota, criado_por_nome, created_at')
      .order('created_at').order('id').range(de, ate), 'cliente_contatos')
  }
  if (!linhas) semS69 = true   // sem a tabela dos contatos não há onde gravar resultado
  const contatos = (linhas ?? []).map<ContatoLido>(r => {
    const resultado = semS69 ? null : resultadoValido(r.resultado)
    return {
      id: semS69 ? null : str(r.id), cliente_id: String(r.cliente_id), corretora: String(r.corretora), data: String(r.data).slice(0, 10),
      nota: str(r.nota), criado_por_nome: str(r.criado_por_nome), created_at: str(r.created_at),
      resultado, resultadoEm: resultado ? str(r.resultado_em)?.slice(0, 10) ?? null : null,
    }
  })
  return { contatos, semS69 }
})

// As datas de contato de cada cliente na corretora (é o que a rodada conta)
const datasDeContato = cache(async (corretora: Corretora): Promise<Map<string, string[]>> =>
  datasPorCliente((await contatosDeClientes()).contatos.filter(c => c.corretora === corretora)))

// O retorno combinado de cada cliente na corretora (cliente_corretora.proximo_contato, S59), que a ficha e,
// com a S69, os atalhos de "Chamar de novo" da lista preenchem. Antes da S59 a coluna não existe: ninguém tem retorno.
const retornosCombinados = cache(async (corretora: Corretora): Promise<Map<string, string>> => {
  const { db } = await equipe()
  try {
    const linhas = await todasAsLinhas<Row>((de, ate) => db.from('cliente_corretora').select('cliente_id, proximo_contato')
      .eq('corretora', corretora).not('proximo_contato', 'is', null).order('cliente_id').range(de, ate), 'cliente_corretora')
    return new Map(linhas.map(r => [String(r.cliente_id), String(r.proximo_contato).slice(0, 10)]))
  } catch (e) {
    if (e instanceof Error && colunaAusente({ message: e.message })) return new Map()
    throw e
  }
})

// Contatos registrados pela tela de Leads em lead que já virou cliente (leads.cliente_id): as datas por
// cliente. Vem a história inteira (808 linhas em nov/26, uma página): quem decide o que vale na rodada é
// ultimoDeFora, pela migração e pelo último giro, e a linha mostra quantos são. Antes da S47, nenhum.
const contatosPeloLead = cache(async (): Promise<Map<string, string[]>> => {
  const { db } = await equipe()
  const linhas = await lerSeExistir<Row>((de, ate) => db.from('lead_contatos').select('data, leads!inner(cliente_id)')
    .not('leads.cliente_id', 'is', null).order('created_at').order('id').range(de, ate), 'lead_contatos')
  const out = new Map<string, string[]>()
  for (const r of linhas ?? []) {
    // a API devolve o lead como objeto (a ligação é de muitos contatos para um lead); se vier em lista, vale o primeiro
    const lead = (Array.isArray(r.leads) ? r.leads[0] : r.leads) as Row | null | undefined
    const id = str(lead?.cliente_id)
    if (!id) continue
    const dia = String(r.data).slice(0, 10), x = out.get(id)
    if (x) x.push(dia); else out.set(id, [dia])
  }
  return out
})

// As marcas de Perdido da corretora, como estão gravadas (quem decide se ainda valem é ativacao.ts)
const lerMarcas = cache(async (corretora: Corretora): Promise<{ marcas: MarcaPerdido[]; semS63: boolean }> => {
  const { db } = await equipe()
  const linhas = await lerSeExistir<Row>((de, ate) => db.from('ativacao_perdidos')
    .select('cliente_id, marcado_em, motivo, marcado_por_nome, responsavel, giro_ref')
    .eq('corretora', corretora).order('cliente_id').range(de, ate), 'ativacao_perdidos')
  if (!linhas) return { marcas: [], semS63: true }
  return {
    semS63: false,
    marcas: linhas.map(r => ({
      cliente_id: String(r.cliente_id), marcado_em: String(r.marcado_em).slice(0, 10), motivo: limpo(r.motivo),
      marcado_por_nome: limpo(r.marcado_por_nome), responsavel: limpo(r.responsavel), giro_ref: str(r.giro_ref)?.slice(0, 10) ?? null,
    })),
  }
})

// Leitura de apoio: o retorno combinado e o contato pelo lead só adiam ou explicam uma linha. Se uma delas
// falhar (tempo esgotado, a ligação entre as duas tabelas fora do cache da API), a lista de quem chamar, os
// Perdidos e os Ativados não podem cair junto: segue sem ela, o erro vai para o log do servidor e a tela
// avisa que a lista pode mandar chamar quem já foi chamado por outro caminho.
async function leituraDeApoio<T>(leitura: () => Promise<T>, vazio: T, contexto: string): Promise<{ dados: T; falhou: boolean }> {
  try {
    return { dados: await leitura(), falhou: false }
  } catch (e) {
    console.error(`Ativação: não foi possível ler ${contexto}`, e)
    return { dados: vazio, falhou: true }
  }
}

// S73 (a fila do dia, a cadência de não resposta e quem está em queda na lista): a tabela da fila existe? Só
// a falta da tabela desliga a parte nova; qualquer outro erro é erro de verdade e aparece.
const comS73 = cache(async (): Promise<boolean> => {
  const { db } = await equipe()
  const { error } = await db.from('ativacao_fila_dia').select('id').limit(1)
  if (error) { if (relacaoAusente(error)) return false; falha(error, 'ativacao_fila_dia') }
  return true
})
// A página pergunta antes de ler a lista, para saber se a aba que abre pode ser a Fila do dia (a mesma leitura
// da lista: não vai ao banco de novo na mesma requisição)
export const filaDoDiaNoBanco = (): Promise<boolean> => comS73()

// A lista inteira da corretora já montada: "Para chamar" na ordem padrão e os Perdidos que ainda valem.
// Cada linha leva também o retorno combinado e o último contato do mesmo cadastro fora desta lista: o da
// outra corretora (só as que quem está logado pode ver) e o da tela de Leads.
// S70: as etapas de entrada e as marcas de cada cliente, lidas com tolerância (consultasEtapas.ts). Sem a S70,
// ou se a leitura falhar, a lista é montada sem elas e a parte nova fica desligada; só a falta do script
// liga o aviso do administrador.
const base = cache(async (corretora: Corretora, mesPadrao: string) => {
  const { profile } = await equipe()
  const [clientes, lidos, marcas, responsaveis, retornos, peloLead, etapas, s73] = await Promise.all([
    listaAtual(corretora, mesPadrao), contatosDeClientes(), lerMarcas(corretora), responsaveisAtivos(),
    leituraDeApoio(() => retornosCombinados(corretora), new Map<string, string>(), 'os retornos combinados'),
    leituraDeApoio(() => contatosPeloLead(), new Map<string, string[]>(), 'os contatos pelo lead'),
    etapasDaLista(corretora), comS73(),
  ])
  const todos = lidos.contatos
  const daqui = todos.filter(c => c.corretora === corretora)
  const deFora = new Map<string, ContatoDeFora[]>()
  const guardar = (id: string, c: ContatoDeFora) => { const x = deFora.get(id); if (x) x.push(c); else deFora.set(id, [c]) }
  for (const c of todos) if (c.corretora !== corretora && isCorretora(c.corretora) && podeVerCorretora(profile, c.corretora)) guardar(c.cliente_id, { data: c.data, onde: c.corretora })
  for (const [id, datas] of peloLead.dados) for (const data of datas) guardar(id, { data, onde: ONDE_LEAD })
  // S69: o resultado de cada contato desta corretora, na ordem em que foram gravados. Sem ela a lista é montada
  // sem isto e nenhuma linha tem resultado.
  let resultados: Map<string, ContatoComResultado[]> | undefined
  if (!lidos.semS69) {
    resultados = new Map()
    for (const c of daqui) {
      if (!c.id) continue
      const x = resultados.get(c.cliente_id), contato = { id: c.id, data: c.data, resultado: c.resultado, resultadoEm: c.resultadoEm, criadoEm: c.created_at }
      if (x) x.push(contato); else resultados.set(c.cliente_id, [contato])
    }
  }
  const comEtapas = etapas.estado === 'ok' ? etapas.dados : null
  return {
    ...montarParaChamar(clientes, datasPorCliente(daqui), marcas.marcas, {
      retornos: retornos.dados, deFora, resultados, etapas: comEtapas?.marcas, comQueda: s73, mes: mesPadrao, cadencia: s73,
    }), semS63: marcas.semS63, responsaveis, hoje: hojeIso(),
    // S73: cada cliente da corretora como a clientes_lista o devolve (a ordem da fila do dia e quem saiu da lista); não vai para o navegador
    porCliente: new Map(clientes.map(c => [c.cliente_id, c])),
    semApoio: retornos.falhou || peloLead.falhou, semS69: lidos.semS69, semS73: !s73,
    registros: daqui.map<RegistroDeContato>(c => ({ nota: c.nota, criado_por_nome: c.criado_por_nome, created_at: c.created_at })),
    etapas: comEtapas?.etapas ?? null, semS70: etapas.estado === 'sem_s70',
  }
})

// ── Para chamar ─────────────────────────────────────────────────────────────
export type DadosParaChamar = {
  paraChamar: LinhaParaChamar[]   // quem está na lista, na ordem padrão, sem os Perdidos (todos os responsáveis)
  perdidos: LinhaPerdido[]        // as marcas que ainda valem, da mais nova para a mais antiga
  semS63: boolean                 // a tabela dos Perdidos ainda não existe: sem botão "Perdido" e sem a aba
  atendentes: string[]            // quem atende clientes (opções do filtro e da atribuição)
  responsaveis: string[]          // todos os nomes ativos (para achar quem está logado: ativacaoPadrao)
  registros: RegistroDeContato[]  // nota, quem gravou e quando, de cada contato da corretora (ultimoRegistroEmLote); não vai para o navegador
  semApoio: boolean               // os retornos combinados ou os contatos pelo lead não puderam ser lidos agora: a lista saiu sem eles
  semS69: boolean                 // o resultado do contato ainda não está no banco: a lista e a tela ficam como eram
  etapas: EtapaDeEntrada[] | null // S70: as etapas manuais que valem na corretora, na ordem; null = a parte das etapas fica desligada
  semS70: boolean                 // as etapas de entrada ainda não estão no banco (o aviso do administrador)
  semS73: boolean                 // a fila do dia ainda não está no banco: sem as abas novas, sem cadência e sem quem está em queda
  usuario: string                 // nome de quem está logado
  hoje: string                    // dia de Brasília
}

// `mesPadrao` = await mesReferencia(corretora): o mês da tela Clientes sem ?mes=, nunca o mês escolhido na
// página (a lista é sempre a de hoje). Vai para o navegador com compactar(linhas, CAMPOS_PARA_CHAMAR).
export async function dadosParaChamar(corretora: Corretora, mesPadrao: MesRef): Promise<DadosParaChamar> {
  const { profile } = await equipe()
  const b = await base(corretora, mesPadrao)
  return {
    paraChamar: b.paraChamar, perdidos: b.perdidos, semS63: b.semS63,
    atendentes: b.responsaveis.filter(r => r.atende_clientes).map(r => r.nome),
    responsaveis: b.responsaveis.map(r => r.nome), registros: b.registros, semApoio: b.semApoio, semS69: b.semS69,
    etapas: b.etapas, semS70: b.semS70, semS73: b.semS73, usuario: profile.nome, hoje: b.hoje,
  }
}

// ── Fila do dia (S73) ───────────────────────────────────────────────────────
// Um cliente da fila de hoje como a tela o desenha. A fila não muda depois de montada: quem saiu da lista
// continua no cartão, com a marca (`linha` null; `perdido` com a marca, ou sem ela = operou). `ativador` = o
// responsável de agora (a fila não muda quando ele muda).
export type ItemDaFilaNaTela = {
  posicao: number
  cliente_id: string
  motivo: MotivoNaFila
  tentativa: number                // a tentativa quando a fila foi montada
  chamarEm: string | null          // o dia em que ele devia ser chamado, quando a fila foi montada
  linha: LinhaParaChamar | null    // a linha de Para chamar de agora; null = saiu da lista
  perdido: Pick<LinhaPerdido, 'motivo' | 'marcado_em' | 'marcado_por_nome'> | null
  nome: string
  telefone: string | null
  situacao: Pick<LinhaParaChamar, 'tipo' | 'data_migracao' | 'ultimo_giro' | 'dias_sem_giro'> | null   // null = operou (saiu da lista)
  ultimoGiro: string | null
  ativador: string | null
}
export type DadosDaFila =
  | { estado: 'ok'; dia: string; montadaEm: string | null; montadaPorNome: string | null; itens: ItemDaFilaNaTela[]; foraDaFila: number }
  | { estado: 'sem_s73' } | { estado: 'sem_pessoa' } | { estado: 'erro'; erro: string }

// A fila de hoje da pessoa do filtro, montada na primeira vez que alguém a abre no dia (montar_fila_do_dia, S73):
// o aplicativo manda os candidatos na ordem (candidatosDaFila, sobre a lista da pessoa) e o banco grava os 10
// primeiros que ainda não estão na fila de outra pessoa; das outras vezes, o banco devolve a fila gravada e
// ignora os candidatos. `foraDaFila` = quantos da lista da pessoa estão em Chamar hoje e não entraram na fila.
// `filtro` = o valor do seletor (o nome como aparece nele).
export async function dadosDaFila(corretora: Corretora, mesPadrao: MesRef, filtro: string): Promise<DadosDaFila> {
  const { db, profile } = await equipe()
  const b = await base(corretora, mesPadrao)
  if (b.semS73) return { estado: 'sem_s73' }
  if (!ehPessoa(filtro)) return { estado: 'sem_pessoa' }
  const linhas = listaDe(b.paraChamar, filtro, b.hoje)
  const criticidade = new Map<string, Criticidade>()
  for (const l of linhas) {
    const c = b.porCliente.get(l.cliente_id)
    criticidade.set(l.cliente_id, { media3m: c?.lotes_media_3m ?? null, inativo: l.tipo === 'parou' && c?.risco !== 'parou' })
  }
  const { data, error } = await db.rpc('montar_fila_do_dia', {
    p_corretora: corretora, p_pessoa: chaveDaPessoa(filtro), p_nome: filtro, p_itens: candidatosDaFila(linhas, criticidade, b.hoje),
    p_montada_por: profile.user_id, p_montada_por_nome: profile.nome,
  })
  if (error) {
    console.error('Ativação: não foi possível montar a fila do dia', error)
    return { estado: 'erro', erro: funcaoAusente(error) ? 'A função da fila do dia não está no banco. Rode a S73 inteira no Supabase.' : error.message }
  }
  const fila = lerFilaGravada(data)
  if (!fila) return { estado: 'erro', erro: 'O banco devolveu a fila do dia num formato inesperado.' }
  const daLista = new Map(b.paraChamar.map(l => [l.cliente_id, l]))
  const marcados = new Map(b.perdidos.map(l => [l.cliente_id, l]))
  const naFila = new Set(fila.itens.map(i => i.cliente_id))
  const itens = fila.itens.map<ItemDaFilaNaTela>(i => {
    const l = daLista.get(i.cliente_id) ?? null, p = marcados.get(i.cliente_id) ?? null, c = b.porCliente.get(i.cliente_id)
    const visto = l ?? p
    return {
      posicao: i.posicao, cliente_id: i.cliente_id, motivo: i.motivo, tentativa: i.tentativa, chamarEm: i.chamar_em,
      linha: l, perdido: p ? { motivo: p.motivo, marcado_em: p.marcado_em, marcado_por_nome: p.marcado_por_nome } : null,
      nome: visto?.nome ?? c?.nome ?? 'Cliente', telefone: visto?.telefone ?? c?.telefone ?? null,
      situacao: visto ? { tipo: visto.tipo, data_migracao: visto.data_migracao, ultimo_giro: visto.ultimo_giro, dias_sem_giro: visto.dias_sem_giro } : null,
      ultimoGiro: (visto?.ultimo_giro ?? c?.ultimo_giro)?.slice(0, 10) ?? null,
      ativador: l ? l.ativador : limpo(c?.ativador),
    }
  })
  const foraDaFila = linhas.filter(l => !naFila.has(l.cliente_id) && quandoChamar(l, b.hoje).grupo === 'hoje').length
  return { estado: 'ok', dia: fila.dia, montadaEm: fila.montadaEm, montadaPorNome: fila.montadaPorNome, itens, foraDaFila }
}

// ── Perdidos ────────────────────────────────────────────────────────────────
export type DadosPerdidos = { perdidos: LinhaPerdido[]; semS63: boolean; hoje: string }

// As marcas que ainda valem (todos os meses e responsáveis; o filtro é filtrarPerdidos). É a mesma leitura
// de dadosParaChamar: chamadas na mesma requisição não vão ao banco de novo.
export async function dadosPerdidos(corretora: Corretora, mesPadrao: MesRef): Promise<DadosPerdidos> {
  await equipe()
  const b = await base(corretora, mesPadrao)
  return { perdidos: b.perdidos, semS63: b.semS63, hoje: hojeIso() }
}

// ── Ativados ────────────────────────────────────────────────────────────────
// Último dia operado de cada cliente até o fim do mês anterior ao escolhido: a coluna ultimo_giro da mesma
// clientes_lista, pedida com o mês anterior (só as duas colunas, para não trafegar a lista inteira)
async function giroAntesDoMes(db: Admin, corretora: Corretora, mes: MesRef): Promise<Map<string, string | null>> {
  // (a função devolve várias linhas; o tipo gerado para rpc().select() não sabe disso)
  const linhas = await todasAsLinhas<Row>((de, ate) => db.rpc('clientes_lista', { p_corretora: corretora, p_mes_ref: somarMeses(mes, -1) })
    .select('cliente_id, ultimo_giro').range(de, ate) as unknown as ReturnType<Consulta<Row>>, 'clientes_lista')
  return new Map(linhas.map(r => [String(r.cliente_id), str(r.ultimo_giro)?.slice(0, 10) ?? null]))
}

// Os lotes operados do mês, pelo predicado do giro que o banco usa (lotes_mes.ultimo_giro e o motor de
// comissões): conta para a receita, não é zeragem, posição nem ação, e tem quantidade. Qualquer diferença
// aqui faria a aba Ativados discordar dos cartões de Clientes. Em ordem de id, para a paginação não pular
// nem repetir linha.
async function lotesDoMes(db: Admin, corretora: Corretora, mes: MesRef): Promise<{ cliente_id: string; data: string; qtd: number }[]> {
  const linhas = await todasAsLinhas<Row>((de, ate) => db.from('lotes').select('cliente_id, data, qtd')
    .eq('corretora', corretora).not('cliente_id', 'is', null).eq('conta_para_receita', true)
    .eq('zeragem', false).eq('posicao', false).eq('acoes', false).gt('qtd', 0)
    .gte('data', mes).lt('data', somarMeses(mes, 1)).order('id').range(de, ate), 'lotes')
  return linhas.map(l => ({ cliente_id: String(l.cliente_id), data: String(l.data).slice(0, 10), qtd: num(l.qtd) }))
}

// Dias com lote lançado na corretora (qualquer lote: é o relógio do "Parou há X dias"), de 45 dias antes do
// mês até o fim dele, para achar o último dia lançado antes de cada giro
async function diasLancados(db: Admin, corretora: Corretora, mes: MesRef): Promise<string[]> {
  const { data, error } = await db.rpc('dias_com_lotes', { p_corretora: corretora, p_inicio: somarDias(mes, -45), p_fim: somarDias(somarMeses(mes, 1), -1) })
  if (error) falha(error, 'dias_com_lotes')
  return ((data ?? []) as Row[]).map(r => String(r.dia).slice(0, 10))
}

// O X do "Parou há X dias" (Parâmetros › Risco "parou"), lido na hora como a clientes_lista lê
async function diasParadoDaCorretora(db: Admin, corretora: Corretora): Promise<number> {
  const { data, error } = await db.from('parametros').select('valor').eq('corretora', corretora).eq('chave', 'risco_dias_parado').maybeSingle()
  if (error) falha(error, 'parametros')
  return diasParadoDe(data ? str((data as Row).valor) : null)
}

// Quem está no campo "Campanha de ativação" hoje e desde quando, por cliente
export async function vinculosDeHoje(db: Admin, corretora: Corretora): Promise<Map<string, VinculoAtivador>> {
  const linhas = await todasAsLinhas<Row>((de, ate) => db.from('cliente_corretora').select('cliente_id, ativador, ativador_desde')
    .eq('corretora', corretora).not('ativador', 'is', null).order('cliente_id').range(de, ate), 'cliente_corretora')
  return new Map(linhas.map(r => [String(r.cliente_id), { ativador: limpo(r.ativador), ativador_desde: str(r.ativador_desde)?.slice(0, 10) ?? null }]))
}

// Os períodos de cada responsável (S64, opcional). Sem a tabela: null, e vale só o par de hoje.
export async function historicoDoResponsavel(db: Admin, corretora: Corretora): Promise<PeriodoAtivador[] | null> {
  const linhas = await lerSeExistir<Row>((de, ate) => db.from('ativador_historico').select('cliente_id, ativador, desde, ate')
    .eq('corretora', corretora).order('id').range(de, ate), 'ativador_historico')
  return linhas && linhas.map(r => ({ cliente_id: String(r.cliente_id), ativador: String(r.ativador ?? ''), desde: str(r.desde), ate: str(r.ate) }))
}

// As pessoas de quem o aplicativo lê eventos de comissão: quem é comissionado (Parâmetros › Responsáveis) e
// quem está no modelo de níveis (nivel_desde), como em Comissões. Só lê; sem as colunas, ninguém.
// `estrito` = sem essa tolerância: é a leitura da trava da troca de responsável (veja pessoasDaComissao).
async function lerPessoasDaComissao(db: Admin, estrito = false): Promise<string[]> {
  const [com, niv] = await Promise.all([
    db.from('responsaveis').select('nome').eq('comissionado', true),
    db.from('responsaveis').select('nome').not('nivel_desde', 'is', null),
  ])
  const nomes = new Map<string, string>()
  for (const q of [com, niv]) {
    if (q.error) { if (!estrito && colunaAusente(q.error)) continue; falha(q.error, 'responsaveis') }
    for (const r of (q.data ?? []) as Row[]) { const n = limpo(r.nome); if (n && !nomes.has(normTexto(n))) nomes.set(normTexto(n), n) }
  }
  return [...nomes.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'))
}

// Para a trava da troca de responsável (acoesAtivacao.ts), sem tolerância: ali "não consegui ler" não pode
// virar "ninguém tem comissão a proteger". Na aba Ativados a mesma falha só deixa a coluna Comissão sem
// evento; na ação, deixaria passar a troca que apaga a comissão de alguém. Qualquer erro sobe e a troca
// não acontece.
export async function pessoasDaComissao(): Promise<string[]> {
  const { db } = await equipe()
  return lerPessoasDaComissao(db, true)
}

// Os eventos de uma pessoa na corretora, como o motor de comissões calcula agora (comissao_eventos). Só lê:
// "Não mude nenhuma regra do motor de comissões sem meu ok." Antes da S39 (função ausente), nenhum; com
// `estrito`, a função ausente é erro como outro qualquer (a mesma resposta vem de um cache de esquema velho).
async function lerEventosDeComissao(db: Admin, pessoa: string, corretora: Corretora, estrito = false): Promise<EventoDeComissao[]> {
  try {
    const linhas = await todasAsLinhas<Row>((de, ate) => db.rpc('comissao_eventos', { p_parceiro: pessoa, p_corretora: corretora }).range(de, ate), 'comissao_eventos')
    return linhas.map(r => ({ pessoa, cliente_id: String(r.cliente_id), tipo: String(r.tipo ?? ''), data: String(r.data ?? '').slice(0, 10) }))
  } catch (e) {
    if (!estrito && e instanceof Error && funcaoAusente({ message: e.message })) return []
    throw e
  }
}

// Todos os eventos (abertura, ativação e reativação) da pessoa na corretora, em toda a história. Também é
// da trava da troca: leitura sem tolerância, como pessoasDaComissao.
// S75: sem os clientes tirados da comissão da pessoa (Comissões › Extrato), que já não rendem nada a ela; a trava
// não os protege. Sem a S75, nenhum sai; se a lista não puder ser lida, o erro sobe e a troca não acontece.
export async function eventosDeComissaoDe(pessoa: string, corretora: Corretora): Promise<EventoDeComissao[]> {
  const { db } = await equipe()
  const [eventos, naoConta] = await Promise.all([lerEventosDeComissao(db, pessoa, corretora, true), lerNaoContam(db)])
  return separarNaoContam(eventos, naoConta.marcas).contam
}

// Desde quando quem está no campo "Campanha de ativação" do cliente está nele (cliente_corretora.ativador_desde);
// null = sem data de entrada (a ficha grava o nome sem a data). Também é da trava da troca, sem tolerância.
export async function entradaDoResponsavel(corretora: Corretora, clienteId: string): Promise<string | null> {
  const { db } = await equipe()
  const { data, error } = await db.from('cliente_corretora').select('ativador_desde').eq('cliente_id', clienteId).eq('corretora', corretora).maybeSingle()
  if (error) falha(error, 'cliente_corretora')
  return str((data as Row | null)?.ativador_desde)?.slice(0, 10) ?? null
}

// Os ativados de um mês. `completo` = com os contatos até o giro, a comissão e os dias até o giro de cada linha (aba
// Ativados); sem ele, só os eventos e quem era o responsável (o cartão "ativados no mês" da aba padrão não lê comissão).
// Os dias até o giro (diasAteOGiro.ts) leem o primeiro dia de lotes guardados e, com a S71, os primeiros giros de cada
// cliente: as duas leituras são tolerantes (sem elas a coluna mostra o motivo e a frase fica sem a comparação).
async function ativadosDoMes(db: Admin, corretora: Corretora, mes: MesRef, mesPadrao: MesRef, completo: boolean): Promise<{ linhas: LinhaAtivado[]; semS64: boolean; pessoas: string[]; ateOGiro: DiasDosAtivados }> {
  const fim = somarMeses(mes, 1)
  // S75: a conta tirada da comissão de uma pessoa deixa de mostrar o evento dela na coluna Comissão (e no filtro
  // "Com evento de comissão"); a de outra pessoa no mesmo cliente continua
  const comissoesDoMes = async (): Promise<{ pessoas: string[]; eventos: EventoDeComissao[] }> => {
    const [pessoas, naoConta] = await Promise.all([lerPessoasDaComissao(db), lerNaoContam(db)])
    const porPessoa = await Promise.all(pessoas.map(p => lerEventosDeComissao(db, p, corretora)))
    const doMes = porPessoa.flat().filter(e => (e.tipo === 'ativacao' || e.tipo === 'reativacao') && e.data >= mes && e.data < fim)
    return { pessoas, eventos: separarNaoContam(doMes, naoConta.marcas).contam }
  }
  const [clientes, giroAntes, lotes, acoes, dias, diasParado, vinculos, historico, contatos, comissoes, inicio, primeiros] = await Promise.all([
    listaAtual(corretora, mesPadrao), giroAntesDoMes(db, corretora, mes), lotesDoMes(db, corretora, mes),
    // S66: o dia com negócio em ações também é giro ("em tudo"); antes da S66, nenhum
    diasDeAcoes(db, corretora, mes, somarDias(fim, -1)), diasLancados(db, corretora, mes),
    diasParadoDaCorretora(db, corretora), vinculosDeHoje(db, corretora), historicoDoResponsavel(db, corretora),
    completo ? datasDeContato(corretora) : undefined,
    completo ? comissoesDoMes() : undefined,
    completo ? inicioDosLotes(corretora) : undefined,
    completo ? primeirosGiros(corretora) : undefined,
  ])
  const s71 = primeiros?.estado === 'ok' ? primeiros.dados : null
  const linhas = montarAtivados({
    clientes, giros: girosPorCliente([...lotes, ...acoes.map(a => ({ ...a, qtd: 0, bolsa: true }))]), giroAntes, diasLancados: dias, diasParado, vinculos,
    historico: historico ?? [], contatos, comissoes: comissoes?.eventos,
    inicioDosLotes: inicio, primeirosGiros: s71 ? new Map(s71.map(g => [g.cliente_id, g])) : undefined,
  })
  // S71: as primeiras operações do mês anterior, com quem era o responsável no dia (para a comparação da frase seguir
  // o filtro de responsável, como o resto da aba)
  const periodos = s71 ? historicoPorCliente(historico ?? []) : null
  const anteriores = s71 && periodos
    ? primeirasDoMes(s71, somarMeses(mes, -1), inicio ?? null).map(p => ({ responsavel: responsavelNaData(p.dia, vinculos.get(p.cliente_id), periodos.get(p.cliente_id)), dias: p.dias }))
    : null
  return {
    linhas, semS64: historico == null, pessoas: comissoes?.pessoas ?? [],
    ateOGiro: { inicioDosLotes: inicio ?? null, comS71: s71 != null, anteriores, semS71: primeiros?.estado === 'sem_s71' },
  }
}

export type DadosAtivados = {
  linhas: LinhaAtivado[]     // um evento por linha, do giro mais novo para o mais antigo (todos os responsáveis)
  semS64: boolean            // sem o histórico: o responsável na data sai só de quem está no campo hoje
  pessoasLidas: string[]     // de quem os eventos de comissão foram lidos (comissionados e quem está no modelo)
  ateOGiro: DiasDosAtivados  // os dias até o giro: o primeiro dia de lotes guardados e, com a S71, o mês anterior
  hoje: string
}

// A aba Ativados de um mês (`mes` = o mês escolhido na página; `mesPadrao` = await mesReferencia(corretora),
// de onde saem o nome, o telefone e o status de hoje). É a única leitura que consulta o motor de comissões.
// Filtro: filtrarAtivados; vai para o navegador com compactar(linhas, CAMPOS_ATIVADO).
export async function dadosAtivados(corretora: Corretora, mes: MesRef, mesPadrao: MesRef): Promise<DadosAtivados> {
  const { db } = await equipe()
  const r = await ativadosDoMes(db, corretora, mes, mesPadrao, true)
  return { linhas: r.linhas, semS64: r.semS64, pessoasLidas: r.pessoas, ateOGiro: r.ateOGiro, hoje: hojeIso() }
}

// ── O cartão "Ativados em <mês>" de Para chamar ─────────────────────────────
// Os eventos do mês de referência, de todos os responsáveis, sem os contatos nem a comissão: o cartão conta
// com ativadosNoMes (ativacao.ts). É a leitura pesada da aba padrão (todos os lotes operados do mês e a
// lista de clientes do mês anterior) e serve a um número só. Por isso fica fora do caminho da lista: a
// página a começa junto com as outras leituras e só o cartão espera por ela, para a lista e a resposta de
// cada clique ("Registrar contato", "Perdido", "trocar") não esperarem os lotes. A lista de clientes de
// hoje é a mesma da página (guardada por requisição): não vai ao banco de novo.
export async function ativadosDoMesDeReferencia(corretora: Corretora, mesPadrao: MesRef): Promise<LinhaAtivado[]> {
  const { db } = await equipe()
  return (await ativadosDoMes(db, corretora, mesPadrao, mesPadrao, false)).linhas
}

// ── Para as ações ───────────────────────────────────────────────────────────
// O cliente como a lista o vê agora (clientes_lista com o mês de referência do banco), relido no servidor
// antes de gravar: a ação nunca confia no navegador para o último giro nem para o responsável. null = o
// cliente não tem conta nesta corretora. Não passa pelo cache da requisição de propósito.
export async function clienteDaAtivacao(corretora: Corretora, clienteId: string): Promise<ClienteRow | null> {
  const { db } = await equipe()
  const { data, error } = await db.rpc('clientes_lista', { p_corretora: corretora, p_mes_ref: null, p_cliente_id: clienteId })
  if (error) falha(error, 'clientes_lista')
  const r = ((data ?? []) as Row[])[0]
  return r ? mapCliente(r) : null
}
