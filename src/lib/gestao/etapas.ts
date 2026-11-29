// Etapas de entrada do cliente novo (S70). Lucas, 29/11/2026, resumindo o pedido: Conta aberta, Vínculo
// confirmado e Primeiro giro são automáticas ("o sistema já sabe"); Termo de ciência, Plataforma liberada, Robô
// configurado e Simulador feito são manuais, as duas últimas com "não se aplica"; as manuais são configuradas em
// Parâmetros "como os Status de lead"; a coluna Etapa em Para chamar é só para quem nunca operou, e as mesmas
// etapas aparecem na aba Cadastro da ficha.
// A etapa é informação ao lado: não muda quem está na lista, a ordem dela, os contatos da rodada, o Perdido nem
// a conta de nenhum número. As automáticas não são gravadas: saem de como a conta está agora (a conta no export,
// o status Migrado com a data de migração e o primeiro lote). No banco (S70) ficam só as etapas manuais e as
// marcas de cada cliente: cumprida, com o dia em que foi cumprida, ou "não se aplica".
// Só funções puras (testes em etapas.test.ts); quem lê o banco é consultasEtapas.ts e quem grava, acoesEtapas.ts.
import { fmtNum } from '@/lib/format'
import { normTexto } from '@/lib/texto'
import type { LinhaParaChamar, LinhaPerdido } from './ativacao'
import { DATA_MINIMA_DO_CONTATO } from './contatos'
import { diasEntre, ehIso, mesCurto } from './meses'

// ── O que está no banco ─────────────────────────────────────────────────────
export const ESTADOS_DA_MARCA = ['cumprida', 'nao_se_aplica'] as const
export type EstadoDaMarca = (typeof ESTADOS_DA_MARCA)[number]
export const estadoValido = (v: unknown): EstadoDaMarca | null => ESTADOS_DA_MARCA.find(e => e === v) ?? null

// Uma etapa manual (ativacao_etapas). `corretora` vazia = vale para todas.
export type EtapaDeEntrada = {
  id: string
  nome: string                     // "Termo de ciência": a ficha, a janela e Parâmetros
  nome_curto: string               // "Termo": a coluna Etapa e o endereço (?etapa=)
  ordem: number
  aceita_nao_se_aplica: boolean
  ativo: boolean
  corretora: string | null
}
// A marca de um cliente numa etapa (cliente_etapas). `data` = o dia em que a etapa foi cumprida (vazio em
// "não se aplica"); `por` = quem marcou (só a ficha lê; a linha de Para chamar não leva).
export type MarcaDeEtapa = { etapa_id: string; estado: EstadoDaMarca; data: string | null; por?: string | null }

const texto = (v: unknown): string => (v == null ? '' : String(v)).trim()
// Uma linha de ativacao_etapas como a API devolve
export const etapaDaLinha = (r: Record<string, unknown>): EtapaDeEntrada => ({
  id: String(r.id), nome: texto(r.nome), nome_curto: texto(r.nome_curto), ordem: Number(r.ordem ?? 0) || 0,
  aceita_nao_se_aplica: r.aceita_nao_se_aplica === true, ativo: r.ativo !== false, corretora: texto(r.corretora) || null,
})

const naOrdem = (a: EtapaDeEntrada, b: EtapaDeEntrada) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, 'pt-BR') || a.id.localeCompare(b.id)
const daCorretora = (e: EtapaDeEntrada, corretora: string) => e.corretora == null || e.corretora === corretora
// As etapas de uma corretora em Parâmetros: as de todas e as dela, ativas ou não, na ordem
export const etapasDaTela = (etapas: readonly EtapaDeEntrada[], corretora: string): EtapaDeEntrada[] =>
  etapas.filter(e => daCorretora(e, corretora)).sort(naOrdem)
// As que valem na Ativação e na ficha: só as ativas
export const etapasDaCorretora = (etapas: readonly EtapaDeEntrada[], corretora: string): EtapaDeEntrada[] =>
  etapasDaTela(etapas, corretora).filter(e => e.ativo)

// ── As automáticas e os nomes ───────────────────────────────────────────────
export const NOME_CONTA_ABERTA = 'Conta aberta'
export const NOME_VINCULO = 'Vínculo confirmado'
export const NOME_PRIMEIRO_GIRO = 'Primeiro giro'
export const TEXTO_ETAPA_NAO_INFORMADA = 'etapa não informada'
// No endereço (?etapa=): o nome curto de uma etapa manual, ou um destes dois. Por isso nenhuma etapa pode ter
// estes nomes curtos (nem "Primeiro giro"): o filtro não saberia qual é qual.
export const ETAPA_GIRO = 'giro'
export const ETAPA_SEM = 'sem'
// já na forma de comparar (normTexto: maiúsculas, sem acento)
export const NOMES_CURTOS_RESERVADOS: readonly string[] = [ETAPA_GIRO, ETAPA_SEM, NOME_PRIMEIRO_GIRO].map(normTexto)
export const MAX_NOME = 60
export const MAX_NOME_CURTO = 20   // o nome curto mora numa coluna estreita da lista
// O nome curto vira botão em cada linha de Para chamar, e a rotina automática acha os botões da linha pelo texto
// ("Registrar contato", "Perdido", "atribuir", "trocar"): nenhuma etapa pode ter esses nomes dentro do dela.
export const PALAVRAS_DOS_BOTOES: readonly string[] = ['Registrar contato', 'Perdido', 'atribuir', 'trocar']

// ── Em que etapa o cliente está ─────────────────────────────────────────────
// A primeira manual ativa, na ordem, ainda não cumprida nem "não se aplica"; com todas feitas, Primeiro giro.
// Cliente sem nenhuma marca (nas etapas que valem) fica como "etapa não informada" e não conta dias: ninguém
// marcou nada ainda. `desde` = a data mais recente entre a migração e as etapas cumpridas (é dela que contam os
// dias na etapa); null quando não há nenhuma das duas. Sem etapa manual ativa, todo cliente está no Primeiro giro.
// `etapas` = etapasDaCorretora; marca de etapa desativada ou de outra corretora não conta.
export type EtapaAtual =
  | { tipo: 'nao_informada' }
  | { tipo: 'manual'; etapa: EtapaDeEntrada; desde: string | null }
  | { tipo: 'giro'; desde: string | null }

export function etapaAtual(etapas: readonly EtapaDeEntrada[], marcas: readonly MarcaDeEtapa[], migracao: string | null): EtapaAtual {
  const valem = new Set(etapas.map(e => e.id))
  const feitas = new Map(marcas.filter(m => valem.has(m.etapa_id)).map(m => [m.etapa_id, m]))
  if (etapas.length > 0 && feitas.size === 0) return { tipo: 'nao_informada' }
  let desde = migracao ? migracao.slice(0, 10) : null
  for (const m of feitas.values()) if (m.estado === 'cumprida' && m.data && (desde == null || m.data > desde)) desde = m.data.slice(0, 10)
  const pendente = etapas.find(e => !feitas.has(e.id))
  return pendente ? { tipo: 'manual', etapa: pendente, desde } : { tipo: 'giro', desde }
}

// Há quantos dias o cliente está na etapa (null = não conta: etapa não informada, ou sem data nenhuma)
export const diasNaEtapa = (a: EtapaAtual, hoje: string): number | null =>
  (a.tipo === 'nao_informada' || !a.desde ? null : Math.max(0, diasEntre(a.desde, hoje)))
export const nomeDaEtapa = (a: EtapaAtual): string =>
  (a.tipo === 'manual' ? a.etapa.nome_curto : a.tipo === 'giro' ? NOME_PRIMEIRO_GIRO : TEXTO_ETAPA_NAO_INFORMADA)
// 'desde hoje', 'há 1 dia', 'há 12 dias'
export const haDias = (n: number): string => (n <= 0 ? 'desde hoje' : n === 1 ? 'há 1 dia' : `há ${fmtNum(n)} dias`)

// ── O filtro do endereço ────────────────────────────────────────────────────
// O valor que a etapa tem no endereço (?etapa=)
export const chaveDaEtapa = (a: EtapaAtual): string => (a.tipo === 'manual' ? a.etapa.nome_curto : a.tipo === 'giro' ? ETAPA_GIRO : ETAPA_SEM)
// O que veio no endereço, casado com as etapas que valem (sem acento nem caixa) e com a grafia delas; qualquer
// outra coisa (etapa renomeada, desativada, ou sem a S70) = todas
export function etapaDoFiltro(v: string | null | undefined, etapas: readonly EtapaDeEntrada[] | null): string {
  if (!etapas || !v?.trim()) return ''
  const k = normTexto(v)
  if (k === normTexto(ETAPA_GIRO)) return ETAPA_GIRO
  if (k === normTexto(ETAPA_SEM)) return ETAPA_SEM
  return etapas.find(e => normTexto(e.nome_curto) === k)?.nome_curto ?? ''
}
// A etiqueta do filtro ligado (celular): "Etapa: Termo", "Etapa: Primeiro giro", "Etapa não informada"
export const rotuloDoFiltroDeEtapa = (chave: string): string =>
  (chave === ETAPA_SEM ? 'Etapa não informada' : `Etapa: ${chave === ETAPA_GIRO ? NOME_PRIMEIRO_GIRO : chave}`)

// ── Marcar ──────────────────────────────────────────────────────────────────
// A data de uma etapa cumprida: padrão hoje, nunca futura. O campo de data aceita o ano com dois dígitos
// ("0026-11-27"): é erro de digitação, como no contato. null = a data serve.
export function erroNaData(data: string | null | undefined, hoje: string): string | null {
  const d = (data ?? '').slice(0, 10)
  if (!ehIso(d) || Number.isNaN(new Date(d + 'T12:00:00').getTime())) return 'Informe o dia em que a etapa foi cumprida'
  if (d < DATA_MINIMA_DO_CONTATO) return 'Confira o ano da data'
  if (d > hoje) return 'A data não pode ser futura'
  return null
}
// As marcas depois de marcar (marca) ou desmarcar (null) uma etapa
export function aposMarca(marcas: readonly MarcaDeEtapa[], etapaId: string, marca: MarcaDeEtapa | null): MarcaDeEtapa[] {
  const resto = marcas.filter(m => m.etapa_id !== etapaId)
  return marca ? [...resto, marca] : resto
}

// ── Parâmetros ──────────────────────────────────────────────────────────────
export type CamposDaEtapa = Omit<EtapaDeEntrada, 'id'>
// Os campos como vieram da tela, conferidos: nome e nome curto preenchidos e curtos, nome curto fora dos
// reservados e sem repetir outra etapa (sem acento nem caixa: o endereço não distingue), ordem inteira.
// `outras` = as etapas que já existem (todas as corretoras), menos a que está sendo editada.
export function conferirEtapa(v: Partial<Record<keyof CamposDaEtapa, unknown>>, outras: readonly Pick<EtapaDeEntrada, 'nome_curto'>[]): { ok: true; campos: CamposDaEtapa } | { ok: false; erro: string } {
  const nome = texto(v.nome).replace(/\s+/g, ' '), curto = texto(v.nome_curto).replace(/\s+/g, ' ')
  if (!nome) return { ok: false, erro: 'Informe o nome da etapa' }
  if (!curto) return { ok: false, erro: 'Informe o nome curto, o que aparece na coluna Etapa' }
  if (nome.length > MAX_NOME) return { ok: false, erro: `O nome tem de ter até ${MAX_NOME} letras` }
  if (curto.length > MAX_NOME_CURTO) return { ok: false, erro: `O nome curto tem de ter até ${MAX_NOME_CURTO} letras` }
  if (NOMES_CURTOS_RESERVADOS.includes(normTexto(curto))) return { ok: false, erro: `"${curto}" é um nome que o sistema já usa: escolha outro nome curto` }
  const palavra = PALAVRAS_DOS_BOTOES.find(p => normTexto(nome).includes(normTexto(p)) || normTexto(curto).includes(normTexto(p)))
  if (palavra) return { ok: false, erro: `O nome não pode ter "${palavra}": é o texto de um botão da Ativação que a rotina automática procura` }
  if (outras.some(e => normTexto(e.nome_curto) === normTexto(curto))) return { ok: false, erro: `Já existe uma etapa com o nome curto "${curto}"` }
  const ordem = Number(v.ordem)
  return {
    ok: true,
    campos: {
      nome, nome_curto: curto, ordem: Number.isFinite(ordem) ? Math.min(999, Math.max(0, Math.trunc(ordem))) : 0,
      aceita_nao_se_aplica: v.aceita_nao_se_aplica === true, ativo: v.ativo !== false, corretora: texto(v.corretora) || null,
    },
  }
}

// ── Ficha: quem já operou ───────────────────────────────────────────────────
const ddmmaa = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`
// O primeiro dia com lote operado no extrato que a ficha já leu. null quando o extrato veio cortado no teto (o
// dia mais antigo pode estar fora) ou não tem lote operado.
export function primeiroGiroDoExtrato(extrato: readonly { data: string; lotes_operados: number }[], completo: boolean): string | null {
  if (!completo) return null
  let primeiro: string | null = null
  for (const l of extrato) if (l.lotes_operados > 0 && (primeiro == null || l.data < primeiro)) primeiro = l.data.slice(0, 10)
  return primeiro
}
// "Entrada concluída · primeiro giro em 12/03/26". Migração anterior ao primeiro dia de lotes guardados da
// corretora (na Genial os lotes começam em 02/01/2026): o primeiro giro pode ser de antes, e a linha diz
// "antes de jan/26" no lugar da data. Sem a data (só operou em ações, ou a leitura falhou): só "Entrada concluída".
export function textoDaEntradaConcluida(d: { primeiroGiro: string | null; migracao: string | null; inicioDosLotes: string | null }): string {
  const migrou = d.migracao?.slice(0, 10) ?? null
  if (migrou && d.inicioDosLotes && migrou < d.inicioDosLotes.slice(0, 10)) return `Entrada concluída · primeiro giro antes de ${mesCurto(d.inicioDosLotes)}`
  return d.primeiroGiro ? `Entrada concluída · primeiro giro em ${ddmmaa(d.primeiroGiro)}` : 'Entrada concluída'
}

// ── Ativados › Onde estão parados · hoje ────────────────────────────────────
// Quem migrou há até 60 dias e ainda não operou, pela etapa em que está hoje: uma linha por etapa manual ativa,
// Primeiro giro, etapa não informada e, em linha própria, os que foram tirados da lista pelo Perdido (S63), para
// o total bater com quem migrou no período sem operar. A mediana é dos dias na etapa e só aparece com 5
// clientes ou mais na linha; a etapa não informada e os tirados da lista não contam dias.
export const DIAS_DO_QUADRO = 60
export const MINIMO_PARA_MEDIANA = 5
export type TipoDaLinhaParada = 'manual' | 'giro' | 'sem' | 'perdidos'
export type LinhaParada = { chave: string; rotulo: string; tipo: TipoDaLinhaParada; clientes: number; mediana: number | null }
export type QuadroDosParados = { linhas: LinhaParada[]; total: number; maior: LinhaParada | null }

// A mediana arredondada; null com menos valores que o mínimo
export function mediana(valores: readonly number[], minimo = MINIMO_PARA_MEDIANA): number | null {
  if (valores.length === 0 || valores.length < minimo) return null
  const v = [...valores].sort((a, b) => a - b), meio = v.length >> 1
  return Math.round(v.length % 2 ? v[meio] : (v[meio - 1] + v[meio]) / 2)
}

export function ondeEstaoParados(d: {
  linhas: readonly Pick<LinhaParaChamar, 'tipo' | 'data_migracao' | 'etapasMarcadas'>[]   // Para chamar (sem os tirados da lista)
  perdidos: readonly Pick<LinhaPerdido, 'tipo' | 'data_migracao'>[] | null                // null = sem a S63: a linha não aparece
  etapas: readonly EtapaDeEntrada[]                                                      // etapasDaCorretora
  hoje: string
}): QuadroDosParados {
  const doPeriodo = (l: { tipo: string; data_migracao: string | null }) => {
    if (l.tipo !== 'nunca' || !l.data_migracao) return false
    const n = diasEntre(l.data_migracao.slice(0, 10), d.hoje)
    return n >= 0 && n <= DIAS_DO_QUADRO
  }
  const conta = new Map<string, number>(), dias = new Map<string, number[]>()
  for (const l of d.linhas) {
    if (!doPeriodo(l)) continue
    const a = etapaAtual(d.etapas, l.etapasMarcadas, l.data_migracao)
    const k = a.tipo === 'manual' ? a.etapa.id : a.tipo === 'giro' ? ETAPA_GIRO : ETAPA_SEM
    conta.set(k, (conta.get(k) ?? 0) + 1)
    const n = diasNaEtapa(a, d.hoje)
    if (n != null) { const x = dias.get(k); if (x) x.push(n); else dias.set(k, [n]) }
  }
  const linha = (k: string, chave: string, rotulo: string, tipo: TipoDaLinhaParada): LinhaParada =>
    ({ chave, rotulo, tipo, clientes: conta.get(k) ?? 0, mediana: tipo === 'manual' || tipo === 'giro' ? mediana(dias.get(k) ?? []) : null })
  const linhas = [
    ...d.etapas.map(e => linha(e.id, e.nome_curto, e.nome, 'manual')),
    linha(ETAPA_GIRO, ETAPA_GIRO, NOME_PRIMEIRO_GIRO, 'giro'),
    linha(ETAPA_SEM, ETAPA_SEM, 'Etapa não informada', 'sem'),
    ...(d.perdidos ? [{ chave: 'perdidos', rotulo: 'Perdidos', tipo: 'perdidos' as const, clientes: d.perdidos.filter(doPeriodo).length, mediana: null }] : []),
  ]
  // a etapa com mais gente (só as etapas de verdade; no empate, a que vem antes)
  const maior = linhas.reduce<LinhaParada | null>((m, l) => ((l.tipo === 'manual' || l.tipo === 'giro') && l.clientes > 0 && (!m || l.clientes > m.clientes) ? l : m), null)
  return { linhas, total: linhas.reduce((n, l) => n + l.clientes, 0), maior }
}
