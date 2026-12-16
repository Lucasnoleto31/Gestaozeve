// Ficha do cliente › Giro: as contas sobre os lançamentos do cliente lidos direto da tabela de lotes
// (consultasFichaGiro.ts). Pedido do Lucas de 29/11/2026: o giro por família do ativo (WIN, WDO, Outros), o ritmo
// de 30 e 90 dias (lotes por dia útil e dias com giro), com o gráfico dos 90 dias, e o dia com lote e sem corretagem.
// Em 30/11/2026, a previsão do mês seguinte no ritmo de cada janela (no BTG, com o mês ainda em prévia, pelo R$ por
// lote do último mês fechado).
// É só informação ao lado do que a ficha já mostra: lotes, zerados, receita, pontos, risco e nível continuam
// com a conta de sempre. Só funções puras (testes em fichaGiro.test.ts).
import { temListaPropria, type Corretora } from '@/lib/corretoras'
import { FAMILIAS, familiaDoAtivo, produtoDoAtivo, type Familia } from './ativos'
import { bloqueadoNoDia, type Bloqueio } from './bloqueio'
import { diasUteis } from './btg'
import type { FechamentoDoCliente } from './fechamento'
import { somarDias, somarMeses } from './meses'
import { receitaDoVolume, type RegraBovespa } from './receitaBovespa'
import type { ClienteMensalRow, PorAtivoRow } from './tipos'

// Um lançamento do cliente como está na tabela de lotes (só os que contam para a receita)
export type LoteDaFicha = {
  id: string
  data: string                   // 'AAAA-MM-DD'
  produto: string | null         // as 3 primeiras letras do ativo
  qtd: number
  zeragem: boolean
  posicao: boolean
  acoes: boolean
  tarifa: number                 // em uso: a ajustada à mão, se houver, senão a do cadastro
  tarifa_manual: number | null
  zeragem_rs: number
  assessor_norm: string | null
}

// Lotes operados de um lançamento, pela conta do banco (v_lotes): zeragem, posição e ação não são lote
export const lotesOperados = (l: Pick<LoteDaFicha, 'qtd' | 'zeragem' | 'posicao' | 'acoes'>) => (l.zeragem || l.posicao || l.acoes ? 0 : l.qtd)

// O dia mais antigo de uma lista de lançamentos (o extrato da ficha): de onde a leitura dos lotes começa
export const primeiroDia = (lancamentos: { data: string }[]) =>
  lancamentos.reduce<string | null>((m, l) => (m == null || l.data < m ? l.data : m), null)

// ── Por família ─────────────────────────────────────────────────────────────
export type FatiaDaFamilia = {
  familia: Familia
  lotesMes: number
  pctMes: number | null          // null = sem lote no mês (ou sem a leitura do mês)
  lotesHistorico: number
  pctHistorico: number | null
}
export type PorFamilia = {
  fatias: FatiaDaFamilia[]       // sempre WIN, WDO e Outros, nesta ordem
  totalMes: number | null        // null = a leitura do mês não veio: o cartão fica só com o histórico
  totalHistorico: number
  outros: { produto: string; lotes: number }[]   // o que há dentro de Outros no histórico, do maior para o menor
}

// Os lotes do cliente por família: no histórico (o resumo por ativo que a ficha já lê) e no mês de referência
// (os lançamentos do mês). A soma das três famílias do mês é a linha "Lotes operados" do Mês a mês.
export function porFamilia(porAtivo: Pick<PorAtivoRow, 'ativo' | 'lotes'>[], lotesDoMes: LoteDaFicha[] | null): PorFamilia {
  const historico: Record<Familia, number> = { WIN: 0, WDO: 0, Outros: 0 }
  const mes: Record<Familia, number> = { WIN: 0, WDO: 0, Outros: 0 }
  const outros = new Map<string, number>()
  for (const a of porAtivo) {
    if (!(a.lotes > 0)) continue   // ação e posição não têm lote: não entram em família nenhuma
    const familia = familiaDoAtivo(a.ativo)
    historico[familia] += a.lotes
    if (familia === 'Outros') {
      // lançamento sem ativo vem do resumo como um traço: aqui ele ganha nome
      const produto = produtoDoAtivo(a.ativo), p = /^[A-Z0-9]/.test(produto) ? produto : 'sem ativo'
      outros.set(p, (outros.get(p) ?? 0) + a.lotes)
    }
  }
  for (const l of lotesDoMes ?? []) mes[familiaDoAtivo(l.produto)] += lotesOperados(l)
  const totalHistorico = FAMILIAS.reduce((s, f) => s + historico[f], 0)
  const totalMes = lotesDoMes ? FAMILIAS.reduce((s, f) => s + mes[f], 0) : null
  return {
    fatias: FAMILIAS.map(f => ({
      familia: f, lotesMes: mes[f], pctMes: totalMes ? (mes[f] * 100) / totalMes : null,
      lotesHistorico: historico[f], pctHistorico: totalHistorico ? (historico[f] * 100) / totalHistorico : null,
    })),
    totalMes, totalHistorico,
    outros: [...outros.entries()].map(([produto, lotes]) => ({ produto, lotes })).sort((x, y) => y.lotes - x.lotes || x.produto.localeCompare(y.produto, 'pt-BR')),
  }
}

// ── Ritmo de 30 e 90 dias ───────────────────────────────────────────────────
// Lucas, 29/11/2026: lotes por dia útil em 30 e 90 dias e os dias com giro de cada janela, até o último dia
// lançado; para cliente novo a janela começa na migração. Dias úteis = segunda a sexta (feriado
// conta: resposta dele). Dia com giro = dia com lançamento do cliente, a conta que a ficha já faz no "N dias com
// giro", para não haver dois números. Só informação: o risco e o nível continuam com a régua deles.
export const JANELA_CURTA = 30
export const JANELA_LONGA = 90
// com menos dias úteis do que isto na janela a média não diz nada: sai o traço
export const MINIMO_DE_DIAS_UTEIS = 5

export type JanelaDoRitmo = {
  dias: number                   // o tamanho pedido: 30 ou 90
  inicio: string
  fim: string                    // o último dia lançado
  desdeMigracao: boolean         // cliente novo: a janela foi cortada na migração
  diasUteis: number              // de inicio a fim
  diasComGiro: number
  lotes: number
  porDiaUtil: number | null      // null = menos de MINIMO_DE_DIAS_UTEIS na janela
}
export type RitmoDoCliente = {
  // 30 e 90 dias; uma só quando as duas começam na migração; nenhuma sem lote na janela maior
  janelas: JanelaDoRitmo[]
  // os dias com lote da janela maior, em ordem de data: o gráfico (só dias com giro, como no Giro diário › Período)
  serie: { dia: string; lotes: number }[]
}

// `ultimoDia` = o último dia lançado na corretora até o fim do mês de referência (o relógio do "Parou há X dias");
// o que o cliente operou depois dele (mês escolhido no passado) fica de fora. `migracao` = a data de migração.
export function ritmoDoCliente(lotes: LoteDaFicha[], ultimoDia: string | null, migracao: string | null): RitmoDoCliente {
  const vazio: RitmoDoCliente = { janelas: [], serie: [] }
  if (!ultimoDia) return vazio
  const fim = ultimoDia.slice(0, 10)
  // os lotes de cada dia com lançamento (dia só de zeragem, ação ou posição entra com zero lote)
  const porDia = new Map<string, number>()
  for (const l of lotes) if (l.data <= fim) porDia.set(l.data, (porDia.get(l.data) ?? 0) + lotesOperados(l))
  const migrou = migracao ? migracao.slice(0, 10) : null
  const janela = (dias: number): JanelaDoRitmo | null => {
    const cheia = somarDias(fim, -(dias - 1))
    const desdeMigracao = migrou != null && migrou > cheia
    const inicio = desdeMigracao ? migrou : cheia
    if (inicio > fim) return null   // migrou depois do último dia lançado: não há janela
    let diasComGiro = 0, total = 0
    for (const [dia, n] of porDia) if (dia >= inicio) { diasComGiro++; total += n }
    const uteis = diasUteis(inicio, fim)
    return { dias, inicio, fim, desdeMigracao, diasUteis: uteis, diasComGiro, lotes: total, porDiaUtil: uteis >= MINIMO_DE_DIAS_UTEIS ? total / uteis : null }
  }
  const longa = janela(JANELA_LONGA)
  if (!longa || longa.lotes <= 0) return vazio
  const curta = janela(JANELA_CURTA)
  return {
    // as duas começando na migração são a mesma janela: uma linha só
    janelas: curta && curta.inicio !== longa.inicio ? [curta, longa] : [longa],
    serie: [...porDia.entries()].filter(([dia, n]) => dia >= longa.inicio && n > 0).map(([dia, n]) => ({ dia, lotes: n })).sort((a, b) => a.dia.localeCompare(b.dia)),
  }
}

// ── Previsão do mês seguinte ────────────────────────────────────────────────
// Lucas, 30/11/2026: "na aba giro, não tem a previsão que ele pode gerar em dezembro de acordo com a média dele".
// Em cada janela do ritmo (30 e 90 dias, ou desde a migração), a receita média por dia útil × os dias úteis do mês
// seguinte (segunda a sexta, feriado conta: a régua do ritmo), e os lotes por dia útil × os mesmos dias.
// A receita é a do Mês a mês: a dos lançamentos que contam para a receita (corretagem e zeragem; no BTG também a das
// ações, que já está nos lotes) e, onde o Bovespa soma por cima dos lotes (a Genial), o Bovespa pela regra de
// Parâmetros (receitaDoVolume), com a média só nos dias úteis em que há arquivo BOVESPA lançado: antes do primeiro
// arquivo não há negócio para contar. O incentivo da corretora não entra. Só informação: risco, nível, status e os
// números do mês não saem daqui.
// No BTG, com o mês ainda em prévia (Lucas, 30/11/2026: "Sim, usa o fechado"): lá a receita do mês aberto é prévia (a
// corretagem de verdade só entra com o Fechamento do mês, em Importar) e sai bem menor que a do mês fechado. Enquanto
// o mês do último dia lançado do cliente for prévia, a receita prevista de cada janela = os lotes previstos dela × o R$
// por lote do último mês fechado do cliente (a receita ÷ os lotes daquele mês: as linhas Receita e Lotes do Mês a
// mês). Os lotes previstos não mudam. Sem mês fechado com lote para usar, fica a média da janela (a Dica diz isso);
// com o mês já fechado, a conta de sempre. Fechado = a régua da linha "Prévia ou fechado" (fechamentoDoCliente). A
// Genial não fecha o mês na tela: lá a receita já é a de verdade e nada muda.

// A receita de um lançamento como o banco a soma na receita do mês (v_lotes e lotes_mes, S32): zeragem = quantidade ×
// R$ da zeragem; ação e posição = a corretagem fixa da linha; lote = quantidade × tarifa
export const receitaDoLancamento = (l: Pick<LoteDaFicha, 'qtd' | 'zeragem' | 'posicao' | 'acoes' | 'tarifa' | 'zeragem_rs'>) =>
  l.zeragem ? l.qtd * l.zeragem_rs : l.acoes || l.posicao ? l.tarifa : l.qtd * l.tarifa

// O Bovespa que soma na previsão (só onde há regra: a Genial). negocios = os negócios do cliente no arquivo BOVESPA (o
// dia e o volume em R$); arquivo = o primeiro e o último dia com arquivo lançado na corretora (null = nenhum ainda)
export type BovespaDaPrevisao = {
  regra: RegraBovespa
  negocios: { data: string; volume: number }[]
  arquivo: { primeiro: string; ultimo: string } | null
}

export type PrevisaoDaJanela = {
  dias: number                   // a janela do ritmo: 30 ou 90
  desdeMigracao: boolean
  inicio: string
  fim: string                    // o último dia lançado
  diasUteis: number
  receitaLotes: number           // a receita dos lançamentos da janela
  // o Bovespa da janela: a receita e os dias úteis com arquivo dentro dela. null = não soma, não há arquivo na janela
  // ou ficou de fora (bovespaDeFora)
  bovespa: { receita: number; inicio: string; fim: string; diasUteis: number } | null
  bovespaDeFora: boolean         // houve receita de Bovespa, mas o arquivo cobre menos de MINIMO_DE_DIAS_UTEIS dias úteis da janela
  porDiaUtil: number | null      // a receita média por dia útil da janela; null = janela com menos de MINIMO_DE_DIAS_UTEIS: traço
  // a previsão do mês: a média × os dias úteis do mês ou, no BTG com o mês ainda em prévia, os lotes previstos × o R$
  // por lote do último mês fechado (previa.fechado)
  receita: number | null
  lotes: number | null           // os lotes previstos
}
// O que a previsão do BTG lê do fechamento: os meses fechados (fechamentoDoCliente) e o Mês a mês do cliente
export type FechamentoDaPrevisao = {
  fechados: string[]             // 'AAAA-MM-01'
  mensal: Pick<ClienteMensalRow, 'mes_ref' | 'lotes' | 'zerados' | 'receita'>[]
}
// O mês do último dia lançado do cliente, ainda em prévia, e o último mês fechado do cliente, com a receita e os lotes
// dele no Mês a mês. fechado null = não há mês fechado com lote para usar: a receita prevista fica a média da janela
export type PreviaDaPrevisao = {
  mes: string                    // 'AAAA-MM-01'
  fechado: { mes: string; receita: number; lotes: number; porLote: number } | null
}
export type PrevisaoDoMes = {
  mes: string                    // 'AAAA-MM-01'
  diasUteis: number              // do mês inteiro
  regraBovespa: RegraBovespa | null    // com regra, o Bovespa soma por cima dos lotes
  arquivoDesde: string | null    // o primeiro dia com arquivo BOVESPA lançado
  previa: PreviaDaPrevisao | null      // só no BTG, com o mês do último dia lançado do cliente em prévia; null = a conta de sempre
  janelas: PrevisaoDaJanela[]    // só as janelas com giro, na ordem do ritmo
}

// Só a corretora que fecha o mês na tela (o BTG, a mesma régua da linha "Prévia ou fechado") passa o fechamento para a
// previsão; nas outras, null, e a conta não muda. `fechamento` = fechamentoDoCliente: null = não deu para ler, e sai
// undefined (a previsão não aparece: sem saber se o mês é prévia, ela pode sair bem menor que a do mês fechado).
// `mensal` = o Mês a mês da ficha.
export function fechamentoDaPrevisao(corretora: Corretora, fechamento: Pick<FechamentoDoCliente, 'fechados'> | null, mensal: FechamentoDaPrevisao['mensal']): FechamentoDaPrevisao | null | undefined {
  if (!temListaPropria(corretora)) return null
  return fechamento ? { fechados: fechamento.fechados, mensal } : undefined
}

const mesDoDia = (dia: string) => `${dia.slice(0, 7)}-01`

// O mês do último dia lançado do cliente até o fim das janelas e, se ele ainda é prévia, o último mês fechado do
// cliente: o mais novo antes dele em que o cliente tem lotes, zerados ou receita no Mês a mês (os meses em que a ficha
// mostra "fechado"). null = a regra não vale: sem o fechamento (outra corretora) ou com o mês já fechado.
function previaDaPrevisao(lotes: LoteDaFicha[], fim: string, f: FechamentoDaPrevisao | null): PreviaDaPrevisao | null {
  if (!f) return null
  let ultimoDia: string | null = null
  for (const l of lotes) if (l.data <= fim && (ultimoDia == null || l.data > ultimoDia)) ultimoDia = l.data
  if (!ultimoDia) return null
  const mes = mesDoDia(ultimoDia), fechados = new Set(f.fechados)
  if (fechados.has(mes)) return null
  let ultimo: { mes: string; receita: number; lotes: number } | null = null
  for (const m of f.mensal) {
    const doMes = mesDoDia(m.mes_ref)
    if (!fechados.has(doMes) || doMes >= mes || !(m.lotes > 0 || m.zerados > 0 || m.receita !== 0)) continue
    if (!ultimo || doMes > ultimo.mes) ultimo = { mes: doMes, receita: m.receita, lotes: m.lotes }
  }
  // sem mês fechado do cliente, ou o último sem lote: não há R$ por lote para usar
  return { mes, fechado: ultimo && ultimo.lotes > 0 ? { ...ultimo, porLote: ultimo.receita / ultimo.lotes } : null }
}

const maisTarde = (...dias: string[]) => dias.reduce((m, d) => (d > m ? d : m))
const maisCedo = (...dias: string[]) => dias.reduce((m, d) => (d < m ? d : m))

// `ritmo` e `lotes` = o que o bloco do ritmo já usa (ritmoDoCliente sobre os lançamentos de giroDaFicha); `mes` = o mês
// da previsão ('AAAA-MM-01'); `fechamento` = fechamentoDaPrevisao (só no BTG; null nas outras corretoras: a conta não
// muda). Janela sem giro (nenhum lançamento e nenhum negócio em ações que entre na conta) fica de fora; sem nenhuma
// janela, null.
export function previsaoDoMes(ritmo: RitmoDoCliente, lotes: LoteDaFicha[], mes: string, bovespa: BovespaDaPrevisao | null, fechamento: FechamentoDaPrevisao | null = null): PrevisaoDoMes | null {
  const uteisDoMes = diasUteis(mes, somarDias(somarMeses(mes, 1), -1))
  const janelas: PrevisaoDaJanela[] = []
  for (const j of ritmo.janelas) {
    let receitaLotes = 0
    for (const l of lotes) if (l.data >= j.inicio && l.data <= j.fim) receitaLotes += receitaDoLancamento(l)
    // o Bovespa: só os dias da janela com arquivo lançado, a partir do início da regra
    let bov: PrevisaoDaJanela['bovespa'] = null, bovespaDeFora = false, negociou = false
    if (bovespa?.arquivo) {
      const inicio = maisTarde(j.inicio, bovespa.arquivo.primeiro, bovespa.regra.desde)
      const fim = maisCedo(j.fim, bovespa.arquivo.ultimo)
      if (inicio <= fim) {
        const doPeriodo = bovespa.negocios.filter(n => n.data >= inicio && n.data <= fim)
        negociou = doPeriodo.length > 0
        // a regra sobre o volume somado (em centavos, como o arquivo), uma conta só, como na receita do mês
        const receita = receitaDoVolume(doPeriodo.reduce((s, n) => s + Math.round(n.volume * 100), 0) / 100, inicio, bovespa.regra)
        const uteis = diasUteis(inicio, fim)
        if (uteis >= MINIMO_DE_DIAS_UTEIS) bov = { receita, inicio, fim, diasUteis: uteis }
        else bovespaDeFora = receita > 0
      }
    }
    // sem lançamento e sem negócio em ações que entre na conta: a janela não tem giro para prever
    if (j.diasComGiro === 0 && !(negociou && bov)) continue
    const porDiaUtil = j.porDiaUtil == null ? null : receitaLotes / j.diasUteis + (bov ? bov.receita / bov.diasUteis : 0)
    janelas.push({
      dias: j.dias, desdeMigracao: j.desdeMigracao, inicio: j.inicio, fim: j.fim, diasUteis: j.diasUteis, receitaLotes, bovespa: bov, bovespaDeFora,
      porDiaUtil, receita: porDiaUtil == null ? null : porDiaUtil * uteisDoMes, lotes: j.porDiaUtil == null ? null : j.porDiaUtil * uteisDoMes,
    })
  }
  if (!janelas.length) return null
  const previa = previaDaPrevisao(lotes, janelas[0].fim, fechamento)
  const porLote = previa?.fechado?.porLote ?? null
  return {
    mes, diasUteis: uteisDoMes, regraBovespa: bovespa?.regra ?? null, arquivoDesde: bovespa?.arquivo?.primeiro ?? null, previa,
    // no BTG, com o mês ainda em prévia: os lotes previstos de cada janela × o R$ por lote do último mês fechado
    janelas: porLote == null ? janelas : janelas.map(j => ({ ...j, receita: j.lotes == null ? null : j.lotes * porLote })),
  }
}

// ── Dia sem lote ────────────────────────────────────────────────────────────
// O dia em que o cliente só teve ação ou só teve posição (nenhum lote de futuro e nenhuma zeragem): no Dia a dia
// ele aparece com zero lote, e a etiqueta diz por quê.
export type DiaSemLote = 'acoes' | 'posicao' | 'acoes-posicao'
export const ROTULO_DIA_SEM_LOTE: Record<DiaSemLote, string> = { acoes: 'só ações', posicao: 'só posição', 'acoes-posicao': 'ações e posição' }

export function diasSemLote(lotes: LoteDaFicha[]): Map<string, DiaSemLote> {
  const porDia = new Map<string, { lote: boolean; acoes: boolean; posicao: boolean }>()
  for (const l of lotes) {
    let d = porDia.get(l.data)
    if (!d) { d = { lote: false, acoes: false, posicao: false }; porDia.set(l.data, d) }
    // cada lançamento é uma coisa só (zeragem, posição, ação ou lote); a zeragem fica do lado do lote: o dia
    // dela já se explica pela coluna Zerados
    if (l.posicao) d.posicao = true
    else if (l.acoes) d.acoes = true
    else d.lote = true
  }
  const out = new Map<string, DiaSemLote>()
  for (const [dia, d] of porDia) {
    if (d.lote || !(d.acoes || d.posicao)) continue
    out.set(dia, d.acoes && d.posicao ? 'acoes-posicao' : d.acoes ? 'acoes' : 'posicao')
  }
  return out
}

// ── Dia sem corretagem ──────────────────────────────────────────────────────
// Lucas, 29/11/2026: o dia com lote e sem receita fica destacado no Dia a dia, com o caminho para Contas e
// tarifas. Vale para o dia em que todos os lotes saíram com corretagem zero:
//  - 'tarifa': pelo cadastro (a tarifa do cliente é zero ou não existe, e o assessor não cobre): é o que se
//    resolve em Contas e tarifas;
//  - 'ajuste': a corretagem foi zerada por ajuste manual da operação (no fechamento do mês ou à mão, no Giro
//    diário): não há o que corrigir no cadastro;
//  - 'bloqueio': o grupo de corretagem do cliente estava bloqueado no dia (S74): a receita não conta.
// O lote a zero de assessor com zeragem fixa não marca: nele a corretagem zero é a regra (a receita vem da
// zeragem). Zeragem, ação e posição não são lote e não entram.
export type SemCorretagem = 'tarifa' | 'ajuste' | 'bloqueio'

// `zeragemFixa` = os assessores com zeragem fixa, pelo nome normalizado que os lançamentos trazem
export function diasSemCorretagem(lotes: LoteDaFicha[], zeragemFixa: ReadonlySet<string>, bloqueios: readonly Bloqueio[] = []): Map<string, SemCorretagem> {
  const porDia = new Map<string, { paga: boolean; tarifa: boolean; ajuste: boolean; bloqueio: boolean }>()
  for (const l of lotes) {
    if (!(lotesOperados(l) > 0)) continue
    let d = porDia.get(l.data)
    if (!d) { d = { paga: false, tarifa: false, ajuste: false, bloqueio: false }; porDia.set(l.data, d) }
    if (l.tarifa > 0) d.paga = true
    else if (l.assessor_norm != null && zeragemFixa.has(l.assessor_norm)) continue
    else if (l.tarifa_manual != null) d.ajuste = true
    else if (bloqueadoNoDia(bloqueios, l.data)) d.bloqueio = true
    else d.tarifa = true
  }
  const out = new Map<string, SemCorretagem>()
  for (const [dia, d] of porDia) {
    if (d.paga) continue
    // com os dois motivos no mesmo dia, vale o que tem conserto no cadastro
    if (d.tarifa) out.set(dia, 'tarifa')
    else if (d.bloqueio) out.set(dia, 'bloqueio')
    else if (d.ajuste) out.set(dia, 'ajuste')
  }
  return out
}
