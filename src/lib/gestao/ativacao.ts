// Ativação: a lista única de quem precisa ser chamado até girar. Lucas, 23/11/2026: "É a lista única de quem
// precisa ser chamado. Quando o cliente gira, ele sai da lista sozinho." e "Calcule isso a partir dos lotes,
// não grave um 'feito' fixo. Se a importação for desfeita ou substituída e o lote sumir, o cliente volta pra
// lista." Por isso nada daqui é gravado: quem está na lista, quem foi ativado e se um Perdido ainda vale saem
// sempre de como os lotes estão agora (a clientes_lista e os dias com lote operado). De novo no banco, só a
// marca de Perdido (S63) e, se ele quiser, o histórico de quem era o responsável (S64).
// Só funções puras (testes em ativacao.test.ts); quem lê o banco é consultasAtivacao.ts.
import { CORRETORA_LABEL, type Corretora } from '@/lib/corretoras'
import { MESES_LONGOS, fmtNum } from '@/lib/format'
import { diaBrasil } from '@/lib/periodo'
import { mesmaPessoa, normTexto } from '@/lib/texto'
import { numeroParam } from './btg'
import { diasEntre, somarDias, somarMeses, type MesRef } from './meses'
import { momentoDoCliente, type ClienteDoMomento } from './momentoCliente'
import { diasAteOGiro, type DiasAteOGiro, type PrimeiroGiroDoCliente } from './diasAteOGiro'
import { mediana, type MarcaDeEtapa } from './etapas'
import { SEM_CADENCIA, cadenciaDaRodada, type Tentativa } from './cadencia'
import type { ResultadoDoContato } from './origens'
import type { ClienteRow } from './tipos'

// ── Tabela que ainda não existe no banco ────────────────────────────────────
// A marca de Perdido (S63) e o histórico do responsável (S64) são lidos com tolerância: antes do script a
// API responde que a tabela não existe e a tela segue sem ela. Só esse erro conta. Coluna que falta, ou
// qualquer outro "does not exist", é erro de verdade e tem de aparecer: engolido, todo Perdido voltaria
// calado para a lista. Serve ao erro inteiro (com código) e ao que sobrou dele numa mensagem (a leitura
// paginada lança só o texto).
export const relacaoAusente = (e: { code?: string; message: string } | null | undefined): boolean =>
  !!e && (e.code === 'PGRST205' || e.code === '42P01' || /could not find the table/i.test(e.message)
    || (/relation \S+ does not exist/i.test(e.message) && !/column/i.test(e.message)))

// ── Quem entra na lista ─────────────────────────────────────────────────────
// "Use as regras que já existem, não crie outra conta. Os números têm que bater com os cartões de Clientes."
// Nunca operou = o cartão "Nunca operaram". Parou de operar = a etiqueta "Parou há X dias" (risco "parou")
// mais o cartão "Inativos", que ele pediu para incluir: quem fica parado mais de 3 meses perde o risco e
// sumiria da lista justo quando mais precisa ser chamado. Operando, Em abertura e Recusaram ficam de fora.
// Em queda (ainda gira, abaixo da média): entra com a S73 no banco (`comQueda`). Pedido de 07/12/2026,
// "Clientes em risco e clientes que pararam de girar entram na tela de ativação", e a decisão 1a de 08/12:
// entram, e os contatos deles contam a partir do dia 1º do mês de referência (o banco só marca queda depois
// de passado um quarto do mês). Sem a S73, ficam de fora como antes.
export const TIPOS_NA_LISTA = ['nunca', 'parou', 'queda'] as const
export type TipoNaLista = (typeof TIPOS_NA_LISTA)[number]

export function tipoNaLista(c: ClienteDoMomento, comQueda = false): TipoNaLista | null {
  const momento = momentoDoCliente(c)
  if (momento === 'nunca') return 'nunca'
  if (c.risco === 'parou' || momento === 'inativo') return 'parou'
  return comQueda && c.risco === 'em queda' ? 'queda' : null
}
export const naListaDeAtivacao = (c: ClienteDoMomento, comQueda = false): boolean => tipoNaLista(c, comQueda) != null

// O que as regras leem de cada cliente: campos que a clientes_lista devolve
export type ClienteDaAtivacao = Pick<ClienteRow,
  'cliente_id' | 'nome' | 'telefone' | 'status' | 'situacao' | 'risco' | 'lotes_media_3m' | 'dias_sem_giro' | 'data_migracao' | 'ultimo_giro' | 'ativador'>

// Uma linha de "Para chamar", já com os contatos da rodada (é o que vai para o navegador)
export type LinhaParaChamar = {
  cliente_id: string
  nome: string
  telefone: string | null
  tipo: TipoNaLista
  data_migracao: string | null
  ultimo_giro: string | null
  dias_sem_giro: number | null     // contados até o último dia lançado, como na tela Clientes
  ativador: string | null          // responsável pela ativação (campo "Campanha de ativação" da ficha)
  contatos: number                 // só os da rodada atual
  ultimoContato: string | null     // o último da rodada
  // O que a lista de hoje (chamarHoje.ts) lê a mais. Nenhum destes entra na conta dos contatos da rodada.
  primeiroContato: string | null   // o primeiro da rodada
  proximo: string | null           // retorno combinado na ficha (cliente_corretora.proximo_contato, S59)
  foraUltimo: string | null        // último contato da rodada feito fora desta lista: na outra corretora ou pela tela de Leads
  foraOnde: string | null          // onde foi: o código da corretora ('BTG', 'GENIAL', 'XP') ou ONDE_LEAD
  foraContatos: number             // quantos contatos da rodada há nesse mesmo lugar (0 = nenhum de fora)
  // O resultado do contato (S69; os quatro ficam vazios enquanto ela não rodar). Também não entram na contagem.
  resultado: ResultadoDoContato | null         // o que vale na rodada: o informado por último
  resultadoEm: string | null                   // o dia em que ele foi informado
  ultimoId: string | null                      // o id do último contato da rodada nesta corretora: é nele que a tela informa o resultado depois
  ultimoResultado: ResultadoDoContato | null   // o resultado desse contato (null = não informado)
  // As etapas de entrada (S70): as marcas do cliente nas etapas manuais, só de quem nunca operou (vazio sem a S70
  // e para quem parou). Informação ao lado: nenhuma regra da lista lê isto. A etapa sai de etapas.ts.
  etapasMarcadas: MarcaDeEtapa[]
  // A cadência de não resposta (S73, cadencia.ts): quantas tentativas sem resposta seguidas há no fim da rodada e
  // a última tentativa (contato com resultado). Sem a S73, 0 e null: a lista fica como era.
  semResposta: number
  ultimaTentativa: Tentativa | null
}
export const CAMPOS_PARA_CHAMAR = [
  'cliente_id', 'nome', 'telefone', 'tipo', 'data_migracao', 'ultimo_giro', 'dias_sem_giro', 'ativador', 'contatos', 'ultimoContato',
  'primeiroContato', 'proximo', 'foraUltimo', 'foraOnde', 'foraContatos', 'resultado', 'resultadoEm', 'ultimoId', 'ultimoResultado', 'etapasMarcadas',
  'semResposta', 'ultimaTentativa',
] as const satisfies readonly (keyof LinhaParaChamar)[]

// ── Contatos da rodada ──────────────────────────────────────────────────────
// "Na lista, conte só os contatos da rodada atual: desde que a conta migrou (quem nunca operou) ou depois
// do último giro (quem parou). O total histórico continua na ficha." Quem nunca operou está na primeira
// rodada: valem todos os contatos dele na corretora (inclusive o de antes da migração e o de quem migrou sem
// data). Quem parou: só os de depois do último giro. O contato tem data e não tem hora; o do mesmo dia do
// último giro fica na rodada antiga (o cliente ainda operou naquele dia). Quem está em queda (S73) continua
// operando, e o giro não fecha a rodada dele: valem os contatos do mês de referência (`mes`, o dia 1º).
export type ContatosDaRodada = { contatos: number; ultimoContato: string | null }

// O fim da rodada anterior: contato até este dia (inclusive) é de outra rodada; null = valem todos
export function corteDaRodada(tipo: TipoNaLista, ultimoGiro: string | null, mes?: string | null): string | null {
  if (tipo === 'parou') return ultimoGiro?.slice(0, 10) ?? null
  if (tipo === 'queda') return mes ? somarDias(`${mes.slice(0, 7)}-01`, -1) : null
  return null
}

export function contatosDaRodada(tipo: TipoNaLista, ultimoGiro: string | null, datas: readonly string[], mes?: string | null): ContatosDaRodada {
  const corte = corteDaRodada(tipo, ultimoGiro, mes)
  let contatos = 0, ultimoContato: string | null = null
  for (const d of datas) {
    if (corte != null && d <= corte) continue
    contatos++
    if (ultimoContato == null || d > ultimoContato) ultimoContato = d
  }
  return { contatos, ultimoContato }
}

// As datas de contato de cada cliente (cliente_contatos da corretora: cliente_id e data), em ordem
export function datasPorCliente(contatos: readonly { cliente_id: string; data: string }[]): Map<string, string[]> {
  const m = new Map<string, string[]>()
  for (const c of contatos) {
    const dia = c.data.slice(0, 10), x = m.get(c.cliente_id)
    if (x) x.push(dia); else m.set(c.cliente_id, [dia])
  }
  for (const x of m.values()) x.sort()
  return m
}

// O primeiro contato da rodada: a mesma regra de contatosDaRodada, olhando para o começo
export function primeiroContatoDaRodada(tipo: TipoNaLista, ultimoGiro: string | null, datas: readonly string[], mes?: string | null): string | null {
  const corte = corteDaRodada(tipo, ultimoGiro, mes)
  let primeiro: string | null = null
  for (const d of datas) {
    if (corte != null && d <= corte) continue
    if (primeiro == null || d < primeiro) primeiro = d
  }
  return primeiro
}

// ── Resultado do contato (S69) ──────────────────────────────────────────────
// Lucas, 29/11/2026: "Ao registrar contato, um campo opcional 'Resultado' com lista fechada [...]. Começa em
// 'não informado'; o registro com um clique continua funcionando." O resultado é de cada contato; na lista
// vale o último INFORMADO da rodada (a rodada é a de contatosDaRodada): entre os contatos com resultado, o
// que foi informado por último e, no mesmo dia, o do contato mais novo. Um contato posterior sem resultado
// não apaga o resultado. O que a regra faz com ele está em chamarHoje.ts (quandoChamar).
// `contatos` = os contatos do cliente na corretora, na ordem em que foram gravados.
// `criadoEm` (created_at): o instante da gravação, para a cadência dizer a hora da última tentativa (S73)
export type ContatoComResultado = { id: string; data: string; resultado: ResultadoDoContato | null; resultadoEm: string | null; criadoEm?: string | null }
export type ResultadoDaRodada = Pick<LinhaParaChamar, 'resultado' | 'resultadoEm' | 'ultimoId' | 'ultimoResultado'>

export function resultadoDaRodada(tipo: TipoNaLista, ultimoGiro: string | null, contatos: readonly ContatoComResultado[], mes?: string | null): ResultadoDaRodada {
  const corte = corteDaRodada(tipo, ultimoGiro, mes)
  let ultimo: { id: string; dia: string; resultado: ResultadoDoContato | null } | null = null
  let vale: { resultado: ResultadoDoContato; em: string; dia: string } | null = null
  for (const c of contatos) {
    const dia = c.data.slice(0, 10)
    if (corte != null && dia <= corte) continue
    // no mesmo dia, o gravado por último (a lista vem na ordem da gravação)
    if (!ultimo || dia >= ultimo.dia) ultimo = { id: c.id, dia, resultado: c.resultado }
    if (!c.resultado) continue
    const em = c.resultadoEm?.slice(0, 10) ?? dia
    if (!vale || em > vale.em || (em === vale.em && dia >= vale.dia)) vale = { resultado: c.resultado, em, dia }
  }
  return { resultado: vale?.resultado ?? null, resultadoEm: vale?.em ?? null, ultimoId: ultimo?.id ?? null, ultimoResultado: ultimo?.resultado ?? null }
}

// ── Contato feito fora desta lista ──────────────────────────────────────────
// A mesma pessoa pode ter sido chamada por outro caminho: o cadastro tem conta nas duas corretoras (o
// contato fica na lista da outra) ou alguém registrou pela tela de Leads depois de a conta migrar. Esses
// contatos NÃO entram na contagem da rodada ("o mesmo registro de contatos da ficha", por corretora); só
// servem para a lista de hoje não mandar chamar de novo quem acabou de ser chamado. Vale o que cai na
// rodada: de quem parou, só depois do último giro; do lead, só o de DEPOIS do dia da migração (até o dia em
// que a conta migra, o contato é a conversa de quem vendeu, não a ativação: 30 dos 63 contatos de lead em
// clientes da lista do BTG eram do próprio dia da migração e seguravam a conta nova fora de Chamar hoje).
export const ONDE_LEAD = 'lead'
export type ContatoDeFora = { data: string; onde: string }   // onde = código da corretora ou ONDE_LEAD
// O último contato de fora que vale na rodada e quantos há nesse mesmo lugar (a outra corretora ou o lead)
export type UltimoDeFora = ContatoDeFora & { contatos: number }

export function ultimoDeFora(l: Pick<LinhaParaChamar, 'tipo' | 'data_migracao' | 'ultimo_giro'>, contatos: readonly ContatoDeFora[], mes?: string | null): UltimoDeFora | null {
  const corte = corteDaRodada(l.tipo, l.ultimo_giro, mes)
  let ultimo: ContatoDeFora | null = null
  const porLugar = new Map<string, number>()
  for (const c of contatos) {
    const dia = c.data.slice(0, 10)
    if (corte != null && dia <= corte) continue
    if (c.onde === ONDE_LEAD && l.data_migracao != null && dia <= l.data_migracao.slice(0, 10)) continue
    porLugar.set(c.onde, (porLugar.get(c.onde) ?? 0) + 1)
    if (!ultimo || dia > ultimo.data) ultimo = { data: dia, onde: c.onde }
  }
  return ultimo && { ...ultimo, contatos: porLugar.get(ultimo.onde) ?? 1 }
}

// Quando começou a rodada: a migração (nunca operou), o último giro (parou) ou o dia 1º do mês (em queda;
// sem o mês, o último giro)
export const inicioDaRodada = (l: Pick<LinhaParaChamar, 'tipo' | 'data_migracao' | 'ultimo_giro'>, mes?: string | null): string | null =>
  (l.tipo === 'nunca' ? l.data_migracao : l.tipo === 'queda' && mes ? `${mes.slice(0, 7)}-01` : l.ultimo_giro)

// ── Ordem padrão ────────────────────────────────────────────────────────────
// "Ordem padrão: quem está há mais tempo sem contato primeiro." Quem não teve nenhum contato na rodada vem
// antes de todos, do que espera há mais tempo (rodada mais antiga; sem data de início, primeiro); depois,
// pelo último contato mais antigo. Empate: nome.
export function ordenarParaChamar<T extends Pick<LinhaParaChamar, 'nome' | 'tipo' | 'data_migracao' | 'ultimo_giro' | 'contatos' | 'ultimoContato'>>(linhas: readonly T[]): T[] {
  const antigoPrimeiro = (a: string | null, b: string | null) => (a === b ? 0 : a == null ? -1 : b == null ? 1 : a < b ? -1 : 1)
  return [...linhas].sort((a, b) => {
    const semA = a.contatos === 0, semB = b.contatos === 0
    if (semA !== semB) return semA ? -1 : 1
    const porData = semA ? antigoPrimeiro(inicioDaRodada(a), inicioDaRodada(b)) : antigoPrimeiro(a.ultimoContato, b.ultimoContato)
    return porData || a.nome.localeCompare(b.nome, 'pt-BR')
  })
}

// ── Perdido ─────────────────────────────────────────────────────────────────
// "Perdido aqui quer dizer só 'ninguém precisa mais chamar'. Não muda o status da conta, não apaga o cliente
// e não mexe em receita nem comissão." A marca (S63) guarda o último giro do cliente na hora em que foi
// feita (giro_ref) e vale enquanto ele está na lista sem ter operado depois dela. "Se um cliente marcado
// como Perdido girar, ele conta como ativado e sai de Perdidos. Se depois ele parar de novo, volta pra lista
// [...] numa rodada nova": só um dia operado depois do giro_ref acaba com a marca. Se a importação for
// desfeita e o último giro voltar para trás, a marca continua (ou volta a valer), sem nada gravado.
// Quem está em queda (S73) continua operando: a marca dele leva no giro_ref o último dia do mês em que foi
// feita (marcarPerdido) e vale até ele operar no mês seguinte, quando começa a rodada nova.
export type MarcaPerdido = {
  cliente_id: string
  marcado_em: string               // dia de Brasília em que foi marcado
  motivo: string | null
  marcado_por_nome: string | null
  responsavel: string | null       // responsável pela ativação quando foi marcado
  giro_ref: string | null          // último giro do cliente quando foi marcado (null = nunca tinha operado)
}

export function perdidoValido(marca: Pick<MarcaPerdido, 'giro_ref'>, c: (ClienteDoMomento & { ultimo_giro: string | null }) | null | undefined, comQueda = false): boolean {
  if (!c || tipoNaLista(c, comQueda) == null) return false
  return c.ultimo_giro == null || (marca.giro_ref != null && c.ultimo_giro.slice(0, 10) <= marca.giro_ref.slice(0, 10))
}

// O giro_ref gravado com a marca (marcarPerdido): o último giro do cliente; para quem está em queda, o último
// dia do mês de `hoje` (a marca vale o mês inteiro, mesmo com ele operando, e cai quando ele opera no seguinte)
export function giroRefDaMarca(tipo: TipoNaLista, ultimoGiro: string | null | undefined, hoje: string): string | null {
  if (tipo === 'queda') return somarDias(somarMeses(`${hoje.slice(0, 7)}-01`, 1), -1)
  return ultimoGiro?.slice(0, 10) ?? null
}

// As marcas que ainda valem, por cliente (a regra de perdidoValido para a lista inteira).
export function marcasValidas<M extends Pick<MarcaPerdido, 'cliente_id' | 'giro_ref'>>(
  marcas: readonly M[], clientes: readonly (ClienteDoMomento & { cliente_id: string; ultimo_giro: string | null })[], comQueda = false,
): Map<string, M> {
  const porId = new Map(clientes.map(c => [c.cliente_id, c]))
  const out = new Map<string, M>()
  for (const m of marcas) if (perdidoValido(m, porId.get(m.cliente_id), comQueda)) out.set(m.cliente_id, m)
  return out
}

// Uma linha da aba Perdidos: a marca que ainda vale, com o cliente e os contatos da rodada
export type LinhaPerdido = {
  cliente_id: string
  nome: string
  telefone: string | null
  tipo: TipoNaLista
  data_migracao: string | null
  ultimo_giro: string | null
  dias_sem_giro: number | null
  responsavel: string | null       // responsável pela ativação quando foi marcado
  contatos: number
  ultimoContato: string | null
  motivo: string | null
  marcado_em: string
  marcado_por_nome: string | null
}
export const CAMPOS_PERDIDO = [
  'cliente_id', 'nome', 'telefone', 'tipo', 'data_migracao', 'ultimo_giro', 'dias_sem_giro', 'responsavel', 'contatos', 'ultimoContato',
  'motivo', 'marcado_em', 'marcado_por_nome',
] as const satisfies readonly (keyof LinhaPerdido)[]

const limpo = (v: string | null | undefined): string | null => v?.trim() || null

// O que a lista de hoje lê além dos contatos da corretora (tudo opcional: sem eles a lista é a de sempre)
export type ExtrasDaLista = {
  retornos?: ReadonlyMap<string, string>                      // cliente_id → retorno combinado (proximo_contato)
  deFora?: ReadonlyMap<string, readonly ContatoDeFora[]>      // cliente_id → contatos na outra corretora e pelo lead
  resultados?: ReadonlyMap<string, readonly ContatoComResultado[]>   // cliente_id → os contatos daqui com o resultado (S69); sem ela, não vem
  etapas?: ReadonlyMap<string, readonly MarcaDeEtapa[]>       // cliente_id → as marcas nas etapas de entrada (S70); sem ela, não vem
  // S73: quem está em queda entra na lista, com a rodada no mês de referência (`mes`, o dia 1º), e cada linha
  // leva a cadência de não resposta (`cadencia`). Sem a S73, nem um nem outro.
  comQueda?: boolean
  mes?: string | null
  cadencia?: boolean
}

// A lista inteira de uma corretora: "Para chamar" = quem está na lista menos as marcas que valem (na ordem
// padrão); "Perdidos" = as marcas que valem, da mais nova para a mais antiga. `contatos` = datasPorCliente.
export function montarParaChamar(
  clientes: readonly ClienteDaAtivacao[], contatos: ReadonlyMap<string, readonly string[]>, marcas: readonly MarcaPerdido[] = [], extras: ExtrasDaLista = {},
): { paraChamar: LinhaParaChamar[]; perdidos: LinhaPerdido[] } {
  const marcaDe = new Map(marcas.map(m => [m.cliente_id, m]))
  const comQueda = extras.comQueda ?? false, mes = extras.mes ?? null
  const paraChamar: LinhaParaChamar[] = [], perdidos: LinhaPerdido[] = []
  for (const c of clientes) {
    const tipo = tipoNaLista(c, comQueda)
    if (!tipo) continue
    const datas = contatos.get(c.cliente_id) ?? []
    const comum = {
      cliente_id: c.cliente_id, nome: c.nome, telefone: c.telefone, tipo, data_migracao: c.data_migracao, ultimo_giro: c.ultimo_giro, dias_sem_giro: c.dias_sem_giro,
      ...contatosDaRodada(tipo, c.ultimo_giro, datas, mes),
    }
    const marca = marcaDe.get(c.cliente_id)
    if (marca && perdidoValido(marca, c, comQueda)) {
      perdidos.push({ ...comum, responsavel: limpo(marca.responsavel), motivo: limpo(marca.motivo), marcado_em: marca.marcado_em.slice(0, 10), marcado_por_nome: limpo(marca.marcado_por_nome) })
    } else {
      const fora = ultimoDeFora(comum, extras.deFora?.get(c.cliente_id) ?? [], mes)
      // o retorno combinado numa rodada que já acabou (marcado antes de o cliente operar pela última vez, ou
      // num mês anterior para quem está em queda) não vale para a rodada nova: nada o apaga no banco quando o
      // cliente opera
      const retorno = extras.retornos?.get(c.cliente_id)?.slice(0, 10) ?? null
      const corte = corteDaRodada(tipo, c.ultimo_giro, mes)
      const deOutraRodada = retorno != null && corte != null && retorno <= corte
      const comResultado = extras.resultados?.get(c.cliente_id) ?? []
      paraChamar.push({
        ...comum, ativador: limpo(c.ativador), primeiroContato: primeiroContatoDaRodada(tipo, c.ultimo_giro, datas, mes),
        proximo: deOutraRodada ? null : retorno, foraUltimo: fora?.data ?? null, foraOnde: fora?.onde ?? null, foraContatos: fora?.contatos ?? 0,
        ...resultadoDaRodada(tipo, c.ultimo_giro, comResultado, mes),
        etapasMarcadas: tipo === 'nunca' ? [...(extras.etapas?.get(c.cliente_id) ?? [])] : [],
        ...(extras.cadencia ? cadenciaDaRodada(comResultado, corte) : SEM_CADENCIA),
      })
    }
  }
  perdidos.sort((a, b) => b.marcado_em.localeCompare(a.marcado_em) || a.nome.localeCompare(b.nome, 'pt-BR'))
  return { paraChamar: ordenarParaChamar(paraChamar), perdidos }
}

// ── Ativados (saída automática) ─────────────────────────────────────────────
// "Na prática, ativação é o primeiro giro do cliente, ou um giro depois de ele ter ficado parado o suficiente
// pra entrar na lista." A conta sai dos dias com lote operado de cada cliente no mês, do último dia operado
// antes do mês e dos dias lançados na corretora (qualquer lote: é o relógio do "Parou há X dias").
//  - primeira: o cliente nunca tinha operado;
//  - volta: no último dia lançado antes de ele operar, a tela já mostrava "Parou há X dias" (X = parâmetro
//    Risco "parou"). Medir até o dia lançado, e não até o dia do giro, é o que impede a parcial de inventar
//    ativado: quem estava a 7 dias na sexta e opera na segunda nunca chegou a entrar na lista.
// O mesmo cliente pode ter mais de um evento no mês (operou pela primeira vez, parou e voltou).
export type GiroDoDia = { dia: string; lotes: number }
export type TipoDeAtivacao = 'primeira' | 'volta'
export type EventoAtivado = {
  dia: string                      // o dia do giro
  lotes: number                    // lotes operados no dia (todas as contas do cliente)
  tipo: TipoDeAtivacao
  giroAnterior: string | null      // volta: o último dia operado antes deste
  diasParado: number | null        // volta: dias corridos entre o giro anterior e este
}

export const DIAS_PARADO_PADRAO = 10
// O parâmetro risco_dias_parado como a clientes_lista lê: vazio ou inválido vale 10
export function diasParadoDe(valor: string | null | undefined): number {
  const v = numeroParam(valor)
  return v != null && v >= 0 ? v : DIAS_PARADO_PADRAO
}

// Lotes operados de cada cliente por dia, em ordem. As linhas já vêm do banco pelo predicado do giro (conta
// para receita, sem zeragem, posição e ação, qtd > 0); aqui só se soma por dia, em todas as contas do cliente.
// Desde a S66 entram também os dias com negócio em ações (bolsa = true, sem lote): o dia conta como giro
// (Lucas, 27/11/2026: quem só opera ações conta como ativação "em tudo"), com 0 lotes.
export function girosPorCliente(lotes: readonly { cliente_id: string | null; data: string; qtd: number; bolsa?: boolean }[]): Map<string, GiroDoDia[]> {
  const soma = new Map<string, Map<string, number>>()
  for (const l of lotes) {
    if (!l.cliente_id || !(l.qtd > 0 || l.bolsa)) continue
    const dia = l.data.slice(0, 10)
    let dias = soma.get(l.cliente_id)
    if (!dias) { dias = new Map(); soma.set(l.cliente_id, dias) }
    dias.set(dia, (dias.get(dia) ?? 0) + (l.qtd > 0 ? l.qtd : 0))
  }
  const out = new Map<string, GiroDoDia[]>()
  for (const [id, dias] of soma) out.set(id, [...dias].map(([dia, lotes]) => ({ dia, lotes })).sort((a, b) => a.dia.localeCompare(b.dia)))
  return out
}

const emOrdem = (dias: readonly string[]): string[] => [...new Set(dias.map(d => d.slice(0, 10)))].sort()

// O último dia lançado antes de `dia` (a lista em ordem crescente)
function ultimoAntes(diasEmOrdem: readonly string[], dia: string): string | null {
  let de = 0, ate = diasEmOrdem.length
  while (de < ate) { const meio = (de + ate) >> 1; if (diasEmOrdem[meio] < dia) de = meio + 1; else ate = meio }
  return de > 0 ? diasEmOrdem[de - 1] : null
}

function eventosEmOrdem(giros: readonly GiroDoDia[], giroAntes: string | null, lancados: readonly string[], diasParado: number): EventoAtivado[] {
  const out: EventoAtivado[] = []
  let anterior = giroAntes
  for (const g of giros) {
    if (anterior != null && g.dia <= anterior) continue
    if (anterior == null) out.push({ dia: g.dia, lotes: g.lotes, tipo: 'primeira', giroAnterior: null, diasParado: null })
    else {
      const lancado = ultimoAntes(lancados, g.dia)
      if (lancado != null && lancado > anterior && diasEntre(anterior, lancado) >= diasParado) {
        out.push({ dia: g.dia, lotes: g.lotes, tipo: 'volta', giroAnterior: anterior, diasParado: diasEntre(anterior, g.dia) })
      }
    }
    anterior = g.dia
  }
  return out
}

// Os eventos de um cliente no mês. `giros` = os dias operados dele no mês; `giroAntes` = o último dia operado
// antes do mês (null = nunca tinha operado); `diasLancados` = os dias com lote na corretora, desde antes do mês.
export function eventosDoCliente(giros: readonly GiroDoDia[], giroAntes: string | null, diasLancados: readonly string[], diasParado: number): EventoAtivado[] {
  const porDia = new Map<string, number>()
  for (const g of giros) porDia.set(g.dia.slice(0, 10), (porDia.get(g.dia.slice(0, 10)) ?? 0) + g.lotes)
  const ordenados = [...porDia].map(([dia, lotes]) => ({ dia, lotes })).sort((a, b) => a.dia.localeCompare(b.dia))
  return eventosEmOrdem(ordenados, giroAntes ? giroAntes.slice(0, 10) : null, emOrdem(diasLancados), diasParado)
}

// ── Responsável na data ─────────────────────────────────────────────────────
// "Trocar o responsável pela ativação depois que o cliente já girou não pode mudar pra quem foi a comissão" e
// a aba Ativados mostra "quem era o responsável". Com o histórico (S64) vale o período que cobre o dia. Sem
// ele só existe o par de hoje (quem e desde quando): se a pessoa entrou depois do giro, não dá para saber
// quem estava antes, e a tela diz "não registrado" em vez de dar o giro a quem chegou depois.
export type VinculoAtivador = { ativador: string | null; ativador_desde: string | null }
export type PeriodoAtivador = { cliente_id: string; ativador: string; desde: string | null; ate: string | null }
// null = sem responsável · semData = está no campo sem data de entrada · naoRegistrado = não dá para saber
export type ResponsavelNaData = { nome: string; semData?: true } | { naoRegistrado: true } | null

// Data ou data e hora do banco → dia de Brasília. A S64 grava o ativador_desde, que é só uma data, como
// meia-noite UTC: lida no fuso de Brasília cairia na véspera. Um now() do gatilho nunca cai em meia-noite
// UTC exata, então esse instante vale como "o dia, sem hora". A conta é pelo instante, não pelo texto: a
// API pode escrever a mesma meia-noite UTC como 21:00-03:00 da véspera, e lida pelo texto a pessoa
// ganharia o giro do dia anterior à entrada dela.
const DATA_HORA_COM_FUSO = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?\s?(Z|[+-]\d{2}(?::?\d{2})?)$/i
// O dia (UTC) quando o texto é uma meia-noite UTC exata, em qualquer fuso; null quando não é
function diaDaMeiaNoiteUtc(v: string): string | null {
  const m = DATA_HORA_COM_FUSO.exec(v.trim())
  if (!m || m[4] !== '00' || /[1-9]/.test(m[5] ?? '')) return null
  const fuso = m[6].toUpperCase() === 'Z' ? null : m[6]
  const deslocamento = fuso ? (fuso[0] === '-' ? -1 : 1) * (Number(fuso.slice(1, 3)) * 60 + Number(fuso.replace(':', '').slice(3, 5) || 0)) : 0
  const minutosUtc = Number(m[2]) * 60 + Number(m[3]) - deslocamento
  return minutosUtc % 1440 === 0 ? somarDias(m[1], minutosUtc / 1440) : null
}
function diaDe(v: string | null | undefined): string | null {
  if (!v) return null
  if (v.length <= 10) return v
  return diaDaMeiaNoiteUtc(v) ?? diaBrasil(v)
}

// `historico` = os períodos deste cliente (historicoPorCliente). A troca feita no dia vale para o giro do
// dia, como no motor de comissões (a data do lote não tem hora): o período que fecha no dia já não cobre o
// dia, o que abre nele cobre.
export function responsavelNaData(dia: string, atual: VinculoAtivador | null | undefined, historico: readonly Pick<PeriodoAtivador, 'ativador' | 'desde' | 'ate'>[] = []): ResponsavelNaData {
  const periodos = historico.filter(p => limpo(p.ativador))
  if (periodos.length) {
    let achado: { nome: string; desde: string | null } | null = null
    let primeiro: string | null = null, semInicio = false
    for (const p of periodos) {
      const desde = diaDe(p.desde), ate = diaDe(p.ate)
      if (desde == null) semInicio = true
      else if (primeiro == null || desde < primeiro) primeiro = desde
      if ((desde == null || desde <= dia) && (ate == null || ate > dia)) {
        // o mais recente ganha; no empate, o que veio depois na lista
        if (!achado || (desde ?? '') >= (achado.desde ?? '')) achado = { nome: p.ativador.trim(), desde }
      }
    }
    if (achado) return achado.desde == null ? { nome: achado.nome, semData: true } : { nome: achado.nome }
    // nenhum período cobre o dia: antes do primeiro registro não dá para saber; depois, não havia ninguém
    return !semInicio && primeiro != null && dia < primeiro ? { naoRegistrado: true } : null
  }
  const nome = limpo(atual?.ativador)
  if (!nome) return null
  const desde = diaDe(atual?.ativador_desde)
  if (desde == null) return { nome, semData: true }
  return desde <= dia ? { nome } : { naoRegistrado: true }
}

export function historicoPorCliente(periodos: readonly PeriodoAtivador[]): Map<string, PeriodoAtivador[]> {
  const m = new Map<string, PeriodoAtivador[]>()
  for (const p of periodos) { const x = m.get(p.cliente_id); if (x) x.push(p); else m.set(p.cliente_id, [p]) }
  return m
}

// ── Contatos até o giro ─────────────────────────────────────────────────────
// "quantos contatos foram feitos até ali": na primeira operação, todos até o dia do giro; na volta, os de
// depois do giro anterior até o dia do giro (a rodada que acabou ali).
export function contatosAteOGiro(e: Pick<EventoAtivado, 'tipo' | 'dia' | 'giroAnterior'>, datas: readonly string[]): number {
  const desde = e.tipo === 'volta' ? e.giroAnterior : null
  return datas.reduce((n, d) => (d <= e.dia && (desde == null || d > desde) ? n + 1 : n), 0)
}

// ── Comissão do evento ──────────────────────────────────────────────────────
// "mostre em cada linha se gerou evento de comissão, qual (ativação ou reativação) e pra quem foi, lendo os
// eventos que já existem." Só se lê o motor: vale todo evento de ativação ou reativação do mesmo cliente no
// mesmo dia, de qualquer pessoa (o mesmo giro pode gerar evento para mais de uma). A abertura não entra.
export type TipoDeComissao = 'ativacao' | 'reativacao'
export type EventoDeComissao = { pessoa: string; cliente_id: string; tipo: string; data: string }
export type ComissaoDaLinha = { tipo: TipoDeComissao; pessoa: string }

export const chaveDoGiro = (clienteId: string, dia: string): string => `${clienteId}|${dia.slice(0, 10)}`

// Os eventos por cliente e dia (chaveDoGiro): a ativação antes da reativação, depois por nome
export function comissoesPorGiro(eventos: readonly EventoDeComissao[]): Map<string, ComissaoDaLinha[]> {
  const m = new Map<string, ComissaoDaLinha[]>()
  for (const e of eventos) {
    if (e.tipo !== 'ativacao' && e.tipo !== 'reativacao') continue
    const chave = chaveDoGiro(e.cliente_id, e.data), lista = m.get(chave) ?? []
    if (lista.some(x => x.tipo === e.tipo && x.pessoa === e.pessoa)) continue
    lista.push({ tipo: e.tipo, pessoa: e.pessoa })
    m.set(chave, lista)
  }
  for (const lista of m.values()) lista.sort((a, b) => a.tipo.localeCompare(b.tipo) || a.pessoa.localeCompare(b.pessoa, 'pt-BR'))
  return m
}

// ── A aba Ativados ──────────────────────────────────────────────────────────
// Uma linha por evento, já com o cliente, quem era o responsável, os contatos até o giro e a comissão
export type LinhaAtivado = EventoAtivado & {
  cliente_id: string
  nome: string
  telefone: string | null
  responsavel: ResponsavelNaData
  contatos: number                 // até o giro
  comissao: ComissaoDaLinha[]      // vazio = sem evento
  // Da migração ao giro, só na primeira operação: os dias ou o motivo de ficar fora da conta (diasAteOGiro.ts). null
  // na volta e quando a conta não foi pedida (o cartão do mês de Para chamar). Informação ao lado: nada aqui decide
  // quem é Ativado.
  diasAteGiro: DiasAteOGiro | null
}
export const CAMPOS_ATIVADO = [
  'cliente_id', 'nome', 'telefone', 'dia', 'lotes', 'tipo', 'giroAnterior', 'diasParado', 'responsavel', 'contatos', 'comissao', 'diasAteGiro',
] as const satisfies readonly (keyof LinhaAtivado)[]

export type DadosDosAtivados = {
  clientes: readonly Pick<ClienteDaAtivacao, 'cliente_id' | 'nome' | 'telefone' | 'status' | 'data_migracao'>[]   // a lista de hoje
  giros: ReadonlyMap<string, readonly GiroDoDia[]>            // girosPorCliente dos lotes do mês
  giroAntes: ReadonlyMap<string, string | null>               // último giro de cada cliente até o mês anterior
  diasLancados: readonly string[]                             // dias com lote na corretora, desde antes do mês
  diasParado: number                                          // diasParadoDe(risco_dias_parado)
  vinculos: ReadonlyMap<string, VinculoAtivador>              // cliente_corretora de hoje
  historico?: readonly PeriodoAtivador[]                      // S64; vazio enquanto ela não existir
  contatos?: ReadonlyMap<string, readonly string[]>           // datasPorCliente
  comissoes?: readonly EventoDeComissao[]                     // só a aba Ativados lê (o cartão do mês não precisa)
  // Os dias até o giro, também só da aba Ativados: sem `inicioDosLotes` (undefined) o campo fica vazio em todas as linhas
  inicioDosLotes?: string | null                              // o primeiro dia com lote guardado na corretora (null = não deu para ler)
  primeirosGiros?: ReadonlyMap<string, PrimeiroGiroDoCliente> // S71, por cliente; sem ela, não vem
}

// Os ativados do mês, do giro mais novo para o mais antigo. Só cliente com a conta migrada hoje: a lista é
// de quem migrou, e o giro de conta em abertura não é ativação.
export function montarAtivados(d: DadosDosAtivados): LinhaAtivado[] {
  const lancados = emOrdem(d.diasLancados)
  const historico = historicoPorCliente(d.historico ?? [])
  const comissoes = comissoesPorGiro(d.comissoes ?? [])
  const out: LinhaAtivado[] = []
  for (const c of d.clientes) {
    if (c.status !== 'Migrado') continue
    const giros = d.giros.get(c.cliente_id)
    if (!giros?.length) continue
    const datas = d.contatos?.get(c.cliente_id) ?? []
    for (const e of eventosEmOrdem(giros, d.giroAntes.get(c.cliente_id)?.slice(0, 10) ?? null, lancados, d.diasParado)) {
      out.push({
        ...e, cliente_id: c.cliente_id, nome: c.nome, telefone: c.telefone,
        responsavel: responsavelNaData(e.dia, d.vinculos.get(c.cliente_id), historico.get(c.cliente_id)),
        contatos: contatosAteOGiro(e, datas),
        comissao: comissoes.get(chaveDoGiro(c.cliente_id, e.dia)) ?? [],
        diasAteGiro: d.inicioDosLotes === undefined ? null
          : diasAteOGiro(e, c.data_migracao, { inicioDosLotes: d.inicioDosLotes, primeiro: d.primeirosGiros?.get(c.cliente_id) }),
      })
    }
  }
  return out.sort((a, b) => b.dia.localeCompare(a.dia) || a.nome.localeCompare(b.nome, 'pt-BR'))
}

// ── Filtro por responsável pela ativação ────────────────────────────────────
// No endereço (?ativacao=): o nome, "sem" (sem responsável, o mesmo valor da tela Clientes) ou "todos".
// "Todos" precisa ser explícito porque sem o parâmetro a tela abre em quem está logado.
export const FILTRO_TODOS = 'todos'
export const FILTRO_SEM = 'sem'

// O nome está no filtro? A comparação é a do motor de comissões (sem acento, caixa nem espaço sobrando)
export function nomeNoFiltro(nome: string | null | undefined, filtro: string): boolean {
  if (!filtro || filtro === FILTRO_TODOS) return true
  const n = limpo(nome)
  if (filtro === FILTRO_SEM) return !n
  return !!n && normTexto(n) === normTexto(filtro)
}

// Na aba Ativados o filtro olha quem era o responsável na data; "não registrado" só aparece em "todos"
export function ativadoNoFiltro(r: ResponsavelNaData, filtro: string): boolean {
  if (!filtro || filtro === FILTRO_TODOS) return true
  if (r == null) return filtro === FILTRO_SEM
  return 'nome' in r && filtro !== FILTRO_SEM && nomeNoFiltro(r.nome, filtro)
}

const doMes = (dia: string, mes: MesRef) => dia.slice(0, 7) === mes.slice(0, 7)

// Para chamar: por responsável e, se pedido, por situação (nunca | parou)
export const filtrarParaChamar = <T extends Pick<LinhaParaChamar, 'ativador' | 'tipo'>>(linhas: readonly T[], filtro: string, situacao: TipoNaLista | '' = ''): T[] =>
  linhas.filter(l => nomeNoFiltro(l.ativador, filtro) && (!situacao || l.tipo === situacao))
export const filtrarAtivados = <T extends Pick<LinhaAtivado, 'responsavel'>>(linhas: readonly T[], filtro: string): T[] =>
  linhas.filter(l => ativadoNoFiltro(l.responsavel, filtro))
// Perdidos: pelo responsável de quando foi marcado e, com mês escolhido, pelo dia da marca
export const filtrarPerdidos = <T extends Pick<LinhaPerdido, 'responsavel' | 'marcado_em'>>(linhas: readonly T[], filtro: string, mes: MesRef | null = null): T[] =>
  linhas.filter(l => nomeNoFiltro(l.responsavel, filtro) && (!mes || doMes(l.marcado_em, mes)))

// "abre já filtrado em quem está logado, com opção de ver todos": vale a pessoa logada quando ela é
// responsável pela ativação de pelo menos um cliente da lista desta corretora; senão, todos (o
// administrador, que não tem cliente atribuído, abriria numa lista vazia).
export function ativacaoPadrao(usuario: string | null | undefined, responsaveis: readonly string[], linhas: readonly Pick<LinhaParaChamar, 'ativador'>[]): string {
  const eu = responsaveis.find(r => mesmaPessoa(r, usuario))
  return eu && linhas.some(l => nomeNoFiltro(l.ativador, eu)) ? eu : FILTRO_TODOS
}

// As opções do seletor: Todos, cada atendente (mais quem ainda aparece em algum cliente e saiu da lista de
// atendentes, como na tela Clientes) e Sem responsável
export function opcoesDeAtivacao(atendentes: readonly string[], emUso: readonly (string | null | undefined)[] = []): { valor: string; label: string }[] {
  const nomes = new Map<string, string>()
  for (const nome of [...atendentes, ...emUso]) { const n = limpo(nome); if (n && !nomes.has(normTexto(n))) nomes.set(normTexto(n), n) }
  return [
    { valor: FILTRO_TODOS, label: 'Todos' },
    ...[...nomes.values()].sort((a, b) => a.localeCompare(b, 'pt-BR')).map(n => ({ valor: n, label: n })),
    { valor: FILTRO_SEM, label: 'Sem responsável' },
  ]
}

// ── O que vem do endereço ───────────────────────────────────────────────────
// S73: a Fila do dia e os Retornos agendados só existem com a S73 no banco (ABAS_DA_S73). A aba que abre sem
// ?aba= continua sendo Para chamar (ABA_PADRAO), menos para quem entra com o próprio login: aí a página abre
// na Fila do dia (abaQueAbre, em filaDoDia.ts).
export const ABAS_ATIVACAO = ['fila', 'chamar', 'retornos', 'ativados', 'perdidos'] as const
export type AbaAtivacao = (typeof ABAS_ATIVACAO)[number]
export const ABA_PADRAO: AbaAtivacao = 'chamar'
export const ABAS_DA_S73: readonly AbaAtivacao[] = ['fila', 'retornos']
export const ROTULO_DA_ABA: Record<AbaAtivacao, string> = { fila: 'Fila do dia', chamar: 'Para chamar', retornos: 'Retornos agendados', ativados: 'Ativados', perdidos: 'Perdidos' }

export const abaAtivacao = (v: string | null | undefined, padrao: AbaAtivacao = ABA_PADRAO): AbaAtivacao => ABAS_ATIVACAO.find(a => a === v) ?? padrao
// Situação: nunca | parou; qualquer outra coisa = as duas
export const situacaoAtivacao = (v: string | null | undefined): TipoNaLista | '' => TIPOS_NA_LISTA.find(t => t === v) ?? ''
// Responsável: o que veio no endereço ou, sem nada, o padrão (ativacaoPadrao)
export const filtroAtivacao = (v: string | null | undefined, padrao: string): string => v?.trim() || padrao

// Os grupos da lista de hoje (as regras estão em chamarHoje.ts). No endereço (?grupo=) mostra um só; sem o
// parâmetro, ou com qualquer outra coisa, a lista vem inteira, um grupo embaixo do outro: nenhuma linha
// some sem alguém pedir.
export const GRUPOS_DA_LISTA = ['hoje', 'chamados', 'decidir', 'antiga'] as const
export type GrupoDaLista = (typeof GRUPOS_DA_LISTA)[number]
export const grupoAtivacao = (v: string | null | undefined): GrupoDaLista | '' => GRUPOS_DA_LISTA.find(g => g === v) ?? ''

// O endereço de uma aba. Leva o responsável para todas; situação, busca, grupo e etapa (S70) só existem em
// "Para chamar" e o mês só em Ativados e Perdidos (em "Para chamar" a lista é sempre a de hoje). A aba padrão
// não vai para o endereço; o responsável vai sempre que for informado, porque sem ele vale quem está logado.
// `padrao` (S73) = a aba que abre sem ?aba= naquele endereço (abaQueAbre); null = a aba vai sempre.
export function hrefAtivacao(base: string, p: { aba?: AbaAtivacao; ativacao?: string | null; situacao?: TipoNaLista | '' | null; busca?: string | null; grupo?: GrupoDaLista | '' | null; etapa?: string | null; mes?: string | null; padrao?: AbaAtivacao | null } = {}): string {
  const aba = p.aba ?? ABA_PADRAO
  const padrao = p.padrao === undefined ? ABA_PADRAO : p.padrao
  const q = new URLSearchParams()
  if (p.ativacao) q.set('ativacao', p.ativacao)
  if (aba === 'chamar') {
    if (p.situacao) q.set('situacao', p.situacao)
    if (p.busca?.trim()) q.set('busca', p.busca.trim())
    if (p.grupo) q.set('grupo', p.grupo)
    if (p.etapa?.trim()) q.set('etapa', p.etapa.trim())
  } else if (p.mes && (aba === 'ativados' || aba === 'perdidos')) q.set('mes', p.mes.slice(0, 7))
  if (aba !== padrao) q.set('aba', aba)
  const qs = q.toString()
  return qs ? `${base}/ativacao?${qs}` : `${base}/ativacao`
}

// ── Textos das células ──────────────────────────────────────────────────────
// Dentro da coluna "Responsável pela ativação" basta "sem responsável". Fora dela (frase do topo, etiqueta
// do filtro, lista vazia) vai o nome inteiro: "Não confundir com Assessor nem com Responsável do cliente",
// que é outro campo e tem filtro próprio na tela Clientes.
export const TEXTO_SEM_RESPONSAVEL = 'sem responsável'
export const SEM_RESPONSAVEL_PELA_ATIVACAO = 'sem responsável pela ativação'
export const TEXTO_NAO_REGISTRADO = 'não registrado'
export const TEXTO_SEM_EVENTO = 'sem evento'

const tantos = (v: number, um: string, varios: string) => `${fmtNum(v)} ${v === 1 ? um : varios}`
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const ddmmaa = (iso: string) => `${ddmm(iso)}/${iso.slice(2, 4)}`

// ── Troca do responsável (a trava da comissão) ──────────────────────────────
// "Trocar o responsável pela ativação depois que o cliente já girou não pode mudar pra quem foi a comissão."
// O motor de comissões calcula o evento por quem está no campo hoje e desde quando, e a atribuição grava
// "desde hoje". Trocar pode, então, (1) apagar a ativação ou a reativação que a pessoa de antes já tem com
// o cliente e (2) dar a quem entra o giro do próprio dia, se o cliente já operou hoje. O motor não muda:
// nos dois casos a troca é recusada e a decisão fica com o Lucas. A regra mora aqui, pura, para os testes
// a segurarem; a ação (acoesAtivacao.ts) só lê o banco, pergunta e grava.
export const RECUSA_FORA_DA_LISTA = 'Este cliente não está mais na lista para chamar (voltou a operar ou mudou de situação). Atualize a página.'

// De quem os eventos de comissão têm de ser lidos antes da troca: quem está no campo hoje, quando o nome
// gravado vai mudar (outra pessoa ou a mesma com outra grafia: a atribuição regrava a data do mesmo jeito)
// e o aplicativo lê os eventos dela (`pessoasLidas` = os comissionados e quem está no modelo de níveis; a
// comparação é a do motor, sem acento nem caixa). null = ninguém a conferir.
export function quemConferirNaTroca(atual: string | null | undefined, novo: string, pessoasLidas: readonly string[]): string | null {
  const a = limpo(atual)
  if (!a || a === novo.trim()) return null
  return pessoasLidas.find(p => normTexto(p) === normTexto(a)) ?? null
}

export type PedidoDeTroca = {
  clienteId: string
  naLista: boolean                        // o cliente, relido no servidor, ainda está na lista (naListaDeAtivacao)
  atual: string | null | undefined        // quem está no campo hoje
  novo: string                            // quem vai entrar
  eventosDeQuemSai?: readonly EventoDeComissao[]   // os eventos de quemConferirNaTroca (de todos os clientes dela); sem ninguém a conferir, vazio
  // Só quando há alguém a conferir (quemConferirNaTroca): a pessoa está no campo sem data de entrada (foi
  // posta pela ficha, que não grava a data) e o cliente já operou alguma vez (`ultimoGiro` = o último dia)
  semDataDeEntrada?: boolean
  ultimoGiro?: string | null
}
export type DecisaoDaTroca = { acao: 'trocar' } | { acao: 'nada' } | { acao: 'recusar'; motivo: string }

// A decisão, na ordem: nome vazio (esta página não tira ninguém do campo); cliente fora da lista (operou ou
// mudou de situação depois que a tela foi aberta: atribuir agora daria a quem entra o giro de hoje); mesmo
// nome (nada a gravar); quem sai já tem ativação ou reativação deste cliente (vale o evento mais recente,
// de qualquer origem). A recusa diz "pode apagar": quando a pessoa também é dona do cliente por outra
// origem (ficha, assessor, responsável ou lead), o evento dela não depende deste campo e a troca não o
// apagaria, mas daqui não dá para distinguir, e na dúvida não se mexe em comissão.
// Por último, a conta "sem data de entrada" de cliente que já operou: o motor não tem evento para ela (sem
// a data não conta ativação de campanha), então a regra de cima não a vê. Mas o nome no campo é o único
// registro de quem estava com o cliente quando ele operou; trocado, a tela passa a dizer "não registrado" e
// uma correção futura da data daria a ativação a quem entrou. Enquanto o Lucas não decide essas contas, a
// troca delas também é recusada.
export function decidirTroca(d: PedidoDeTroca): DecisaoDaTroca {
  const recusar = (motivo: string): DecisaoDaTroca => ({ acao: 'recusar', motivo })
  const novo = d.novo.trim(), atual = limpo(d.atual)
  if (!novo) return recusar('Escolha o responsável pela ativação')
  if (!d.naLista) return recusar(RECUSA_FORA_DA_LISTA)
  if (atual === novo) return { acao: 'nada' }
  const id = d.clienteId.toLowerCase()
  const evento = atual == null ? undefined : (d.eventosDeQuemSai ?? [])
    .filter(e => e.cliente_id.toLowerCase() === id && (e.tipo === 'ativacao' || e.tipo === 'reativacao'))
    .sort((a, b) => b.data.localeCompare(a.data))[0]
  if (evento) {
    return recusar(`${atual} já tem ${evento.tipo === 'reativacao' ? 'reativação' : 'ativação'} deste cliente (${ddmmaa(evento.data)}); trocar agora pode apagar essa comissão. Fale com o Lucas antes.`)
  }
  if (atual != null && d.semDataDeEntrada && d.ultimoGiro) {
    return recusar(`${atual} está neste campo sem data de entrada e o cliente já operou (último giro ${ddmmaa(d.ultimoGiro.slice(0, 10))}); trocar agora apaga o registro de quem estava com ele. Fale com o Lucas antes.`)
  }
  return { acao: 'trocar' }
}

// Coluna Situação. Os Inativos usam o mesmo "Parou há X dias" (em dias, não em meses): na lista os dois são
// o mesmo caso. Os dias de quem parou são os da tela Clientes (até o último dia lançado); os de quem nunca
// operou contam da migração até hoje.
export function situacaoDaLinha(l: Pick<LinhaParaChamar, 'tipo' | 'data_migracao' | 'ultimo_giro' | 'dias_sem_giro'>, hoje: string): { texto: string; apoio: string } {
  if (l.tipo === 'nunca') {
    if (!l.data_migracao) return { texto: 'Nunca operou', apoio: 'migrado sem data' }
    const dias = diasEntre(l.data_migracao.slice(0, 10), hoje)
    return { texto: 'Nunca operou', apoio: dias <= 0 ? 'migrou hoje' : `migrou há ${tantos(dias, 'dia', 'dias')}` }
  }
  // S73: ainda gira, abaixo da média dos 3 meses (o mesmo "Em queda" da tela Clientes)
  if (l.tipo === 'queda') return { texto: 'Em queda', apoio: l.ultimo_giro ? `último giro ${ddmmaa(l.ultimo_giro)}` : '' }
  return {
    texto: l.dias_sem_giro ? `Parou há ${tantos(l.dias_sem_giro, 'dia', 'dias')}` : 'Parou',
    apoio: l.ultimo_giro ? `último giro ${ddmmaa(l.ultimo_giro)}` : '',
  }
}

export const textoResponsavel = (nome: string | null | undefined): string => limpo(nome) ?? TEXTO_SEM_RESPONSAVEL

// Coluna Contatos: "3 · último 20/11", "3 · hoje" ou "nenhum". O último contato leva o ano quando não é o
// de hoje ("1 · último 15/12/25"): para quem nunca operou valem todos os contatos, e um de dezembro
// passado, sem o ano, pareceria recente.
export function textoContatos(l: Pick<LinhaParaChamar, 'contatos' | 'ultimoContato'>, hoje?: string): string {
  if (!l.contatos || !l.ultimoContato) return 'nenhum'
  const ultimo = l.ultimoContato
  const quando = hoje && ultimo === hoje ? 'hoje' : `último ${hoje && ultimo.slice(0, 4) !== hoje.slice(0, 4) ? ddmmaa(ultimo) : ddmm(ultimo)}`
  return `${fmtNum(l.contatos)} · ${quando}`
}

// "A linha atualiza na hora, sem recarregar a página": o contato de hoje entra na rodada (a ação devolve o
// total histórico, que não serve aqui)
export const aposContato = <T extends Pick<LinhaParaChamar, 'contatos' | 'ultimoContato'>>(l: T, hoje: string): T =>
  ({ ...l, contatos: l.contatos + 1, ultimoContato: l.ultimoContato && l.ultimoContato > hoje ? l.ultimoContato : hoje })
// Para perguntar "Já tem contato de hoje. Registrar outro?" antes do segundo clique no mesmo dia
export const temContatoHoje = (l: Pick<LinhaParaChamar, 'contatos' | 'ultimoContato'>, hoje: string): boolean =>
  l.contatos > 0 && l.ultimoContato != null && l.ultimoContato >= hoje

// Coluna "O que foi" da aba Ativados
export function oQueFoi(e: Pick<EventoAtivado, 'tipo' | 'diasParado'>): string {
  if (e.tipo === 'primeira') return 'Primeira operação'
  return e.diasParado ? `Voltou depois de ${tantos(e.diasParado, 'dia', 'dias')}` : 'Voltou a operar'
}

// Coluna "Responsável na data": "Milena", "Milena · sem data de entrada", "não registrado", "sem responsável"
export function textoResponsavelNaData(r: ResponsavelNaData): string {
  if (r == null) return TEXTO_SEM_RESPONSAVEL
  if (!('nome' in r)) return TEXTO_NAO_REGISTRADO
  return r.semData ? `${r.nome} · sem data de entrada` : r.nome
}

const ROTULO_COMISSAO: Record<TipoDeComissao, string> = { ativacao: 'Ativação', reativacao: 'Reativação' }
// Coluna Comissão: "Ativação · Milena", vários com " e ", ou "sem evento"
export const textoComissao = (lista: readonly ComissaoDaLinha[]): string =>
  (lista.length ? lista.map(c => `${ROTULO_COMISSAO[c.tipo]} · ${c.pessoa}`).join(' e ') : TEXTO_SEM_EVENTO)

// ── Resultado por pessoa ────────────────────────────────────────────────────
// "O resultado por pessoa (quantos ativou, contatos em média) é pelo responsável pela ativação do cliente,
// não por quem estava logado ao registrar o contato." O grupo é quem era o responsável na data; quem está no
// campo sem data de entrada conta no nome dela. A média é de todas as linhas do grupo, inclusive as sem contato.
// A mediana de dias até o giro (diasAteOGiro.ts) é só das primeiras operações que entram na conta: `comDias` diz
// quantas são e a mediana só existe com 5 ou mais (null abaixo disso).
export type TipoDeGrupo = 'nome' | 'sem' | 'nao_registrado'
export type NumerosDoResumo = { ativados: number; mediaContatos: number; comEvento: number; medianaDias: number | null; comDias: number }
export type ResumoDaPessoa = NumerosDoResumo & { grupo: string; tipo: TipoDeGrupo }

export function grupoDoResponsavel(r: ResponsavelNaData): { grupo: string; tipo: TipoDeGrupo } {
  if (r == null) return { grupo: TEXTO_SEM_RESPONSAVEL, tipo: 'sem' }
  return 'nome' in r ? { grupo: r.nome, tipo: 'nome' } : { grupo: TEXTO_NAO_REGISTRADO, tipo: 'nao_registrado' }
}

// As pessoas primeiro (quem mais ativou em cima), depois "sem responsável" e "não registrado"; e o total
export function resumoPorPessoa(linhas: readonly Pick<LinhaAtivado, 'responsavel' | 'contatos' | 'comissao' | 'diasAteGiro'>[]): { pessoas: ResumoDaPessoa[]; total: NumerosDoResumo } {
  type Soma = { grupo: string; tipo: TipoDeGrupo; ativados: number; contatos: number; comEvento: number; dias: number[] }
  const fechar = (s: Pick<Soma, 'ativados' | 'contatos' | 'comEvento' | 'dias'>): NumerosDoResumo => ({
    ativados: s.ativados, mediaContatos: s.ativados ? Math.round((s.contatos / s.ativados) * 10) / 10 : 0, comEvento: s.comEvento,
    medianaDias: mediana(s.dias), comDias: s.dias.length,
  })
  const grupos = new Map<string, Soma>()
  const total = { ativados: 0, contatos: 0, comEvento: 0, dias: [] as number[] }
  for (const l of linhas) {
    const g = grupoDoResponsavel(l.responsavel)
    const chave = g.tipo === 'nome' ? `nome:${normTexto(g.grupo)}` : g.tipo
    let s = grupos.get(chave)
    if (!s) { s = { ...g, ativados: 0, contatos: 0, comEvento: 0, dias: [] }; grupos.set(chave, s) }
    const dias = l.diasAteGiro && 'dias' in l.diasAteGiro ? l.diasAteGiro.dias : null
    for (const x of [s, total]) { x.ativados++; x.contatos += l.contatos; if (l.comissao.length) x.comEvento++; if (dias != null) x.dias.push(dias) }
  }
  const ordem: Record<TipoDeGrupo, number> = { nome: 0, sem: 1, nao_registrado: 2 }
  const pessoas = [...grupos.values()]
    .sort((a, b) => ordem[a.tipo] - ordem[b.tipo] || b.ativados - a.ativados || a.grupo.localeCompare(b.grupo, 'pt-BR'))
    .map(s => ({ grupo: s.grupo, tipo: s.tipo, ...fechar(s) }))
  return { pessoas, total: fechar(total) }
}

// ── O cartão "Ativados em <mês>" de "Para chamar" ───────────────────────────
// Os cartões dos grupos e a frase de "Para chamar" são da lista de hoje (chamarHoje.ts). Este é o único
// que sai dos lotes do mês, a leitura pesada da aba: só ele espera por ela (a lista e a resposta de cada
// clique não). Segue o filtro de responsável: conta por quem era o responsável na data do giro.
// `ativados` = os eventos do mês de referência (montarAtivados), de todos os responsáveis; `mes` = o mês de
// referência (o da tela Clientes sem ?mes=)
export const ativadosNoMes = (ativados: readonly Pick<LinhaAtivado, 'responsavel' | 'dia'>[], { filtro, mes }: { filtro: string; mes: MesRef }): number =>
  ativados.filter(l => doMes(l.dia, mes) && ativadoNoFiltro(l.responsavel, filtro)).length

// ── As frases do topo ───────────────────────────────────────────────────────
const naCorretora = (c: Corretora) => (c === 'BTG' ? 'no BTG' : `na ${CORRETORA_LABEL[c]}`)
const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const comFiltro = (filtro: string) => !!filtro && filtro !== FILTRO_TODOS
// 'novembro'; com o ano quando não é o de hoje ('novembro de 2025')
function nomeDoMes(mes: MesRef, hoje?: string): string {
  const nome = MESES_LONGOS[parseInt(mes.slice(5, 7), 10) - 1] ?? mes.slice(0, 7)
  return hoje && hoje.slice(0, 4) !== mes.slice(0, 4) ? `${nome} de ${mes.slice(0, 4)}` : nome
}

// (A frase de "Para chamar" é a da lista de hoje: fraseDaLista, em chamarHoje.ts.)
// Ativados: "Em novembro, 36 ativados no BTG: 30 primeiras operações e 6 voltas." Com uma pessoa no filtro,
// "14 ativados com Milena" (ela era a responsável na data; a frase não diz que foi ela quem ativou).
export function fraseAtivados(d: { linhas: readonly Pick<LinhaAtivado, 'responsavel' | 'tipo'>[]; filtro: string; corretora: Corretora; mes: MesRef; hoje?: string }): string {
  const lista = filtrarAtivados(d.linhas, d.filtro)
  const total = lista.length, primeiras = lista.filter(l => l.tipo === 'primeira').length, voltas = total - primeiras
  const quem = !comFiltro(d.filtro) ? '' : d.filtro === FILTRO_SEM ? ` ${SEM_RESPONSAVEL_PELA_ATIVACAO}` : ` com ${d.filtro}`
  const abre = `Em ${nomeDoMes(d.mes, d.hoje)}, ${total === 0 ? 'nenhum ativado' : tantos(total, 'ativado', 'ativados')}${quem} ${naCorretora(d.corretora)}`
  if (total === 0) return `${abre}.`
  const p = primeiras === 0 ? 'nenhuma primeira operação' : tantos(primeiras, 'primeira operação', 'primeiras operações')
  const v = voltas === 0 ? 'nenhuma volta' : tantos(voltas, 'volta', 'voltas')
  return `${abre}: ${p} e ${v}.`
}

// O motivo que mais aparece nas marcas (sem acento nem caixa na comparação; no empate, ordem alfabética),
// com a grafia da primeira vez em que apareceu; null quando nenhuma tem motivo
export function motivoMaisComum(linhas: readonly Pick<LinhaPerdido, 'motivo'>[]): string | null {
  const conta = new Map<string, { texto: string; n: number }>()
  for (const l of linhas) {
    const texto = limpo(l.motivo)
    if (!texto) continue
    const x = conta.get(normTexto(texto))
    if (x) x.n++; else conta.set(normTexto(texto), { texto, n: 1 })
  }
  return [...conta.values()].sort((a, b) => b.n - a.n || a.texto.localeCompare(b.texto, 'pt-BR'))[0]?.texto ?? null
}

// "Sem resposta" → "sem resposta" no meio da frase; sigla no começo ("BTG não aceitou") fica como está
const noMeioDaFrase = (s: string) => (s.length > 1 && s[1] !== s[1].toLowerCase() ? s : s.charAt(0).toLowerCase() + s.slice(1))

// Perdidos: "12 clientes marcados como perdidos no BTG; motivo mais comum: sem resposta." Com mês escolhido
// a frase abre com ele; sem mês, são todas as marcas que ainda valem.
export function frasePerdidos(d: { linhas: readonly Pick<LinhaPerdido, 'responsavel' | 'marcado_em' | 'motivo'>[]; filtro: string; corretora: Corretora; mes?: MesRef | null; hoje?: string }): string {
  const lista = filtrarPerdidos(d.linhas, d.filtro, d.mes ?? null)
  const total = lista.length
  const de = !comFiltro(d.filtro) ? '' : d.filtro === FILTRO_SEM ? ` ${SEM_RESPONSAVEL_PELA_ATIVACAO}` : ` de ${d.filtro}`
  const quantos = total === 0 ? `nenhum cliente${de} marcado como perdido` : total === 1 ? `1 cliente${de} marcado como perdido` : `${fmtNum(total)} clientes${de} marcados como perdidos`
  const abre = `${d.mes ? `Em ${nomeDoMes(d.mes, d.hoje)}, ${quantos}` : maiuscula(quantos)} ${naCorretora(d.corretora)}`
  const motivo = motivoMaisComum(lista)
  return motivo ? `${abre}; ${total === 1 ? 'motivo' : 'motivo mais comum'}: ${noMeioDaFrase(motivo)}.` : `${abre}.`
}
