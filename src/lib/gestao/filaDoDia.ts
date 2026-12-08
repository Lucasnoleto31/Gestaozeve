// Ativação › a Fila do dia e os Retornos agendados (S73). Pedido de 07/12/2026, resumo aprovado em 08/12
// ("Pode aplicar"): "A fila do dia tem sempre 10 clientes, nem mais nem menos (se não tiver 10 elegíveis,
// mostra os que tiver). A lista do dia fica fixa depois de montada: não muda ao longo do dia nem quando ela
// marca um resultado." Prioridade: "primeiro os retornos do dia (hoje ou atrasados), depois clientes novos
// em risco/parados, do mais crítico para o menos".
// Como ficou no resumo aprovado:
//  - entra quem está em Chamar hoje na lista da pessoa (listaDe: os clientes dela e as contas novas sem
//    responsável), 10 por pessoa em cada corretora;
//  - primeiro os retornos vencidos, o mais atrasado primeiro: quem já teve tentativa nesta rodada (contato
//    com resultado; a cadência, "respondeu" e os detalhes) ou tem retorno combinado vencido;
//  - depois os que ainda não tiveram tentativa, do mais crítico para o menos: conta nova (até 14 dias, a mais
//    nova primeiro), quem parou e quem está em queda (a maior média de lotes dos 3 meses primeiro), quem nunca
//    operou e migrou há mais de 14 dias, e por último os inativos. O contato sem resultado (o da automação) não
//    é tentativa (decisão 3a): quem só teve esse contato entra como "novo".
//  - a fila é montada uma vez por dia e guardada no banco (montar_fila_do_dia, S73); o aplicativo manda os
//    candidatos na ordem e o banco leva os 10 primeiros que não estão na fila de outra pessoa hoje.
// Só funções puras (testes em filaDoDia.test.ts); quem lê e grava no banco é consultasAtivacao.ts.
import { ABA_PADRAO, type AbaAtivacao, type LinhaParaChamar } from './ativacao'
import { DIAS_CONTA_NOVA, ehPessoa, quandoChamar, somarDiasUteis, type QuandoChamar } from './chamarHoje'
import { diaComSemana } from './contatos'
import { horaBrasil } from './mensagens'
import { diasEntre, somarDias } from './meses'
import { resultadoCurto, type ResultadoDoContato } from './origens'
import type { Tentativa } from './cadencia'
import { normTexto } from '@/lib/texto'

export const TAMANHO_DA_FILA = 10
// Quantos candidatos vão para o banco. A conta nova sem responsável aparece na lista de todas as pessoas e
// fica na fila de quem abrir primeiro: os candidatos a mais cobrem os que já estiverem na fila de outra pessoa.
export const CANDIDATOS_DA_FILA = 60

export type MotivoNaFila = 'retorno' | 'novo'
// O que a ordem dos novos precisa de cada cliente e a linha não traz: a média de lotes dos 3 meses anteriores
// ao de referência (clientes_lista.lotes_media_3m) e se quem parou já é inativo (parado há mais de 3 meses: a
// clientes_lista tira o risco "parou" dele)
export type Criticidade = { media3m: number | null; inativo: boolean }
// O que vai para montar_fila_do_dia (os nomes são os do banco)
export type CandidatoDaFila = { cliente_id: string; motivo: MotivoNaFila; tentativa: number; chamar_em: string | null }

// A pessoa da fila no banco: o nome do filtro sem acento, caixa nem espaço sobrando (a comparação do filtro da página)
export const chaveDaPessoa = (filtro: string): string => normTexto(filtro)

// ── A aba que abre ──────────────────────────────────────────────────────────
// "Com o filtro em Todos (o seu login) ou com ?grupo= no endereço, a página continua abrindo em Para chamar.
// A Fila do dia abre primeiro só com o filtro numa pessoa." O filtro numa pessoa sem nada no endereço é o de
// quem entra com o próprio login. Com qualquer filtro no endereço (?ativacao=, ?situacao=, ?busca=, ?grupo=,
// ?etapa=) a página abre em Para chamar, como antes: a automação abre a página com filtros no endereço, no
// login do Lucas, e usa os botões de Para chamar. Sem a S73, sempre Para chamar.
type FiltrosDoEndereco = Partial<Record<'ativacao' | 'situacao' | 'busca' | 'grupo' | 'etapa', string | null | undefined>>
export const temFiltroNoEndereco = (q: FiltrosDoEndereco): boolean =>
  [q.ativacao, q.situacao, q.busca, q.grupo, q.etapa].some(v => typeof v === 'string' && v.trim() !== '')
export const abaQueAbre = (d: { comS73: boolean; filtro: string; filtroNoEndereco: boolean }): AbaAtivacao =>
  d.comS73 && ehPessoa(d.filtro) && !d.filtroNoEndereco ? 'fila' : ABA_PADRAO

// Retorno: quem já teve tentativa nesta rodada (a próxima é a da cadência, ou a espera do resultado) ou tem
// retorno combinado na ficha
export const ehRetorno = (l: Pick<LinhaParaChamar, 'ultimaTentativa'>, q: Pick<QuandoChamar, 'retorno'>): boolean => q.retorno != null || l.ultimaTentativa != null

// O grau de criticidade de quem ainda não teve tentativa: 0 conta nova (até 14 dias), 1 parou ou em queda,
// 2 nunca operou e migrou há mais de 14 dias (ou sem data), 3 inativo
export function grauDeCriticidade(l: Pick<LinhaParaChamar, 'tipo' | 'data_migracao'>, inativo: boolean, hoje: string): 0 | 1 | 2 | 3 {
  if (l.tipo === 'nunca') return l.data_migracao && diasEntre(l.data_migracao.slice(0, 10), hoje) <= DIAS_CONTA_NOVA ? 0 : 2
  return l.tipo === 'parou' && inativo ? 3 : 1
}

type Item = { linha: LinhaParaChamar; q: QuandoChamar; grau: number; media3m: number }
// datas e números com o vazio por último
const crescente = (a: string | number | null, b: string | number | null) => (a === b ? 0 : a == null ? 1 : b == null ? -1 : a < b ? -1 : 1)
const decrescente = (a: string | null, b: string | null) => (a === b ? 0 : a == null ? 1 : b == null ? -1 : a > b ? -1 : 1)
// Dentro do mesmo grau: a conta mais nova primeiro (conta nova e nunca operou); a maior média de lotes dos 3
// meses, e depois quem parou há menos tempo (parou e em queda); quem parou há menos tempo (inativo)
function porCriticidade(a: Item, b: Item): number {
  if (a.grau !== b.grau) return a.grau - b.grau
  if (a.grau === 0 || a.grau === 2) return decrescente(a.linha.data_migracao?.slice(0, 10) ?? null, b.linha.data_migracao?.slice(0, 10) ?? null)
  if (a.grau === 1 && b.media3m !== a.media3m) return b.media3m - a.media3m
  return crescente(a.linha.dias_sem_giro, b.linha.dias_sem_giro)
}
const porNome = (a: Item, b: Item) => a.linha.nome.localeCompare(b.linha.nome, 'pt-BR') || a.linha.cliente_id.localeCompare(b.linha.cliente_id)

// Os candidatos da fila de hoje, na ordem: `linhas` = a lista da pessoa (listaDe), `criticidade` por cliente.
// Só quem está em Chamar hoje. Retornos primeiro, o mais atrasado na frente (a criticidade desempata); depois
// os novos pela criticidade. A tentativa é a próxima da cadência (1 para quem ainda não teve tentativa ou
// respondeu por último); `chamar_em` = o dia em que devia ser chamado (vazio = nenhum contato ainda).
export function candidatosDaFila(linhas: readonly LinhaParaChamar[], criticidade: ReadonlyMap<string, Criticidade>, hoje: string, limite = CANDIDATOS_DA_FILA): CandidatoDaFila[] {
  const retornos: Item[] = [], novos: Item[] = []
  for (const linha of linhas) {
    const q = quandoChamar(linha, hoje)
    if (q.grupo !== 'hoje') continue
    const c = criticidade.get(linha.cliente_id)
    const item: Item = { linha, q, grau: grauDeCriticidade(linha, c?.inativo ?? false, hoje), media3m: c?.media3m ?? 0 }
    if (ehRetorno(linha, q)) retornos.push(item); else novos.push(item)
  }
  retornos.sort((a, b) => crescente(a.q.chamarEm, b.q.chamarEm) || porCriticidade(a, b) || porNome(a, b))
  novos.sort((a, b) => porCriticidade(a, b) || porNome(a, b))
  return [...retornos, ...novos].slice(0, Math.max(0, limite)).map(({ linha, q }) => ({
    cliente_id: linha.cliente_id, motivo: ehRetorno(linha, q) ? 'retorno' : 'novo', tentativa: linha.semResposta + 1, chamar_em: q.chamarEm,
  }))
}

// ── A fila gravada ──────────────────────────────────────────────────────────
export type ItemDaFila = { posicao: number; cliente_id: string; motivo: MotivoNaFila; tentativa: number; chamar_em: string | null }
export type FilaGravada = { dia: string; nome: string | null; montadaEm: string | null; montadaPorNome: string | null; itens: ItemDaFila[] }

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const data = (v: unknown): string | null => { const t = texto(v); return t && /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : null }

// O que montar_fila_do_dia devolve, conferido: o que não tiver a forma esperada é recusado (null), em vez de
// virar uma fila pela metade
export function lerFilaGravada(v: unknown): FilaGravada | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  const dia = data(o.dia)
  if (!dia || !Array.isArray(o.itens)) return null
  const itens: ItemDaFila[] = []
  for (const x of o.itens) {
    if (!x || typeof x !== 'object') return null
    const i = x as Record<string, unknown>
    const id = texto(i.cliente_id), posicao = Number(i.posicao), tentativa = Number(i.tentativa)
    if (!id || !Number.isInteger(posicao) || posicao < 1) return null
    itens.push({ posicao, cliente_id: id, motivo: i.motivo === 'retorno' ? 'retorno' : 'novo', tentativa: Number.isInteger(tentativa) && tentativa >= 1 ? tentativa : 1, chamar_em: data(i.chamar_em) })
  }
  itens.sort((a, b) => a.posicao - b.posicao)
  return { dia, nome: texto(o.nome), montadaEm: texto(o.montada_em), montadaPorNome: texto(o.montada_por_nome), itens }
}

// ── O cartão ────────────────────────────────────────────────────────────────
// Como cada cliente da fila está agora. A fila não muda: quem operou ou foi marcado como perdido durante o
// dia continua no cartão, com a marca ("Quem operar ou for marcado como perdido durante o dia continua no
// cartão, com a marca").
//  - chamar: ainda sem tentativa hoje;
//  - feito: já teve tentativa hoje (por esta fila, por Para chamar ou por outro aparelho);
//  - perdido: marcado como perdido (por esta fila ou por qualquer outro caminho);
//  - operou: saiu da lista sem marca, porque operou (ou porque a conta deixou de estar na lista da corretora).
export type EstadoNaFila = 'chamar' | 'feito' | 'perdido' | 'operou'
export function estadoNaFila(l: Pick<LinhaParaChamar, 'ultimaTentativa'> | null, perdido: boolean, hoje: string): EstadoNaFila {
  if (perdido) return 'perdido'
  if (!l) return 'operou'
  return l.ultimaTentativa?.dia === hoje ? 'feito' : 'chamar'
}

// Os nomes do resultado nesta tela seguem os botões ("Chamou e não respondeu", "Sem interesse / número
// errado"); os outros são os de sempre
export function resultadoNaFila(r: ResultadoDoContato): string {
  if (r === 'sem_resposta') return 'não respondeu'
  if (r === 'nao_quer') return 'sem interesse'
  if (r === 'numero_incorreto') return 'número errado'
  return resultadoCurto(r)
}

const hora = (t: Pick<Tentativa, 'em'>) => (t.em ? ` às ${horaBrasil(new Date(t.em))}` : '')

// Antes da tentativa de hoje: "Tentativa 3 · última: qui 03/12 às 10:14, não respondeu · próximo contato:
// hoje". Quem ainda não teve tentativa diz o último contato sem resultado, ou que não teve contato nenhum; o
// retorno atrasado diz desde quando ("próximo contato: hoje (era sex 04/12)"). `chamarEm` = o dia de chamar de
// agora (quandoChamar): se alguém combinou um retorno depois de a fila ser montada, o cartão diz o dia dele.
// `combinado` = o dia é o do retorno combinado na ficha ("próximo contato: hoje (combinado)"), como no cartão feito.
export function textoDaTentativa(l: Pick<LinhaParaChamar, 'semResposta' | 'ultimaTentativa' | 'ultimoContato'>, chamarEm: string | null, hoje: string, combinado = false): string {
  const t = l.ultimaTentativa
  const ultima = t ? `última: ${diaComSemana(t.dia)}${hora(t)}, ${resultadoNaFila(t.resultado)}`
    : l.ultimoContato ? `último contato: ${diaComSemana(l.ultimoContato)}, sem resultado` : 'nenhum contato ainda'
  const marca = combinado ? ' (combinado)' : ''
  const proximo = !chamarEm || chamarEm === hoje ? `próximo contato: hoje${marca}`
    : chamarEm < hoje ? `próximo contato: hoje (${combinado ? 'combinado para' : 'era'} ${diaComSemana(chamarEm)})`
    : `próximo contato: ${diaComSemana(chamarEm)}${marca}`
  return `Tentativa ${l.semResposta + 1} · ${ultima} · ${proximo}`
}

// Depois da tentativa de hoje: "✓ não respondeu às 10:32 · próximo contato: qui 17/12". "Sem interesse /
// número errado" leva o cliente para Perdidos ("marcado como Perdido"); sem a marca, ele fica em Para decidir.
export function textoDoFeito(l: LinhaParaChamar, hoje: string, perdido: boolean): string {
  const t = l.ultimaTentativa
  if (!t || t.dia !== hoje) return ''
  const q = quandoChamar(l, hoje)
  const depois = perdido ? 'marcado como Perdido'
    : q.grupo === 'decidir' ? 'agora em Para decidir'
    : q.chamarEm && q.chamarEm > hoje ? `próximo contato: ${diaComSemana(q.chamarEm)}${q.retorno ? ' (combinado)' : ''}` : ''
  return `✓ ${resultadoNaFila(t.resultado)}${hora(t)}${depois ? ` · ${depois}` : ''}`
}

// A marca de quem foi tirado da lista com o cartão na fila: "Marcado como Perdido hoje por Milena: sem
// interesse." (pela fila ou por qualquer outro caminho; o mesmo texto antes e depois de o servidor confirmar)
export function textoDoPerdido(p: { motivo: string | null; marcado_em: string; marcado_por_nome: string | null }, hoje: string): string {
  const dia = p.marcado_em.slice(0, 10)
  const motivo = p.motivo?.trim()
  return `Marcado como Perdido ${dia === hoje ? 'hoje' : diaComSemana(dia)}${p.marcado_por_nome ? ` por ${p.marcado_por_nome}` : ''}${motivo ? `: ${motivo.toLowerCase()}` : ''}.`
}
// Quem saiu da lista sem a marca de Perdido. Com giro nos 7 dias antes da fila, operou (o lote de ontem pode
// chegar depois de a fila ser montada); sem isso, a conta deixou a lista por outro motivo (a situação dela mudou)
export function textoDeQuemSaiu(ultimoGiro: string | null, dia: string): string {
  const giro = ultimoGiro?.slice(0, 10) ?? null
  return giro && giro >= somarDias(dia, -7) ? `Operou e saiu da lista · último giro ${diaComSemana(giro)}.` : 'Saiu da lista: não precisa mais ser chamado.'
}

// ── Retornos agendados ──────────────────────────────────────────────────────
// "Aba 'Retornos agendados': a agenda dia a dia, com quem volta, a tentativa e o motivo. Avisa quando um dia
// tem mais de 10 (os que sobram entram primeiro no dia seguinte)." Entra quem é retorno (ehRetorno) e tem dia
// de chamar: o de hoje junta os vencidos (com `atrasado`); depois, um dia por data. O aviso só existe com uma
// pessoa no filtro (`comAviso`): a fila é de cada pessoa. O dia seguinte é o próximo dia útil.
export type ItemDaAgenda = {
  cliente_id: string; nome: string
  chamarEm: string                 // o dia em que ele volta (vencido: o dia em que devia ter voltado)
  tentativa: number                // a próxima tentativa
  ultima: Tentativa | null         // a última tentativa (o motivo da volta)
  combinado: boolean               // o dia é o do retorno combinado na ficha
}
export type DiaDaAgenda = { dia: string; itens: ItemDaAgenda[]; atrasados: number; sobram: number; sobraVaiPara: string | null }

export function agendaDeRetornos(linhas: readonly LinhaParaChamar[], hoje: string, comAviso: boolean): DiaDaAgenda[] {
  const porDia = new Map<string, ItemDaAgenda[]>()
  for (const l of linhas) {
    const q = quandoChamar(l, hoje)
    if ((q.grupo !== 'hoje' && q.grupo !== 'chamados') || !q.chamarEm || !ehRetorno(l, q)) continue
    const dia = q.chamarEm < hoje ? hoje : q.chamarEm
    const item: ItemDaAgenda = { cliente_id: l.cliente_id, nome: l.nome, chamarEm: q.chamarEm, tentativa: l.semResposta + 1, ultima: l.ultimaTentativa, combinado: q.retorno != null }
    const x = porDia.get(dia); if (x) x.push(item); else porDia.set(dia, [item])
  }
  return [...porDia].sort((a, b) => a[0].localeCompare(b[0])).map(([dia, itens]) => {
    itens.sort((a, b) => a.chamarEm.localeCompare(b.chamarEm) || a.nome.localeCompare(b.nome, 'pt-BR') || a.cliente_id.localeCompare(b.cliente_id))
    const sobram = comAviso ? Math.max(0, itens.length - TAMANHO_DA_FILA) : 0
    return { dia, itens, atrasados: itens.filter(i => i.chamarEm < hoje).length, sobram, sobraVaiPara: sobram > 0 ? somarDiasUteis(dia, 1) : null }
  })
}
