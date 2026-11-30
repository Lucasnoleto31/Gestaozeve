// Ativação › Ativados: os dias até o giro. Lucas, 29/11/2026 (resumo do pedido): "Dias até o giro" (da migração da
// conta ao primeiro lote, só para "Primeira operação") na aba Ativados, a mediana por responsável e o bloco "Por safra
// de migração" (12 meses). E, perguntado: quem já operava antes de a conta migrar fica FORA da mediana.
// É informação ao lado: não muda quem é Ativado, a lista, os contatos, comissões nem receita. Fica fora da conta
// (traço, com o motivo no "i"): o cliente sem data de migração; o que já operava antes de a conta migrar; e o que
// migrou antes do primeiro dia de lotes guardados da corretora (na Genial, 02/01/2026), de quem não dá para saber se
// operou antes. Sem a S71 só se sabe que o cliente já operava quando o giro é anterior à migração; com ela
// (ativacao_primeiros_giros) também pelo lote que não conta para a receita (no BTG, o de antes da migração). O bloco
// da safra e a comparação da frase com o mês anterior só existem com a S71.
// Só funções puras (testes em diasAteOGiro.test.ts); quem lê o banco é consultasPrimeirosGiros.ts. A mediana é a de
// etapas.ts (arredondada, só com 5 ou mais), a mesma do quadro "Onde estão parados".
import { MESES_LONGOS, fmtNum } from '@/lib/format'
import type { ResponsavelNaData, TipoDeAtivacao } from './ativacao'
import { MINIMO_PARA_MEDIANA, mediana } from './etapas'
import { diasEntre, mesCurto, somarDias, somarMeses, type MesRef } from './meses'

const TRACO = '–'
const dia = (v: string | null | undefined): string | null => (v ? v.slice(0, 10) : null)
const ddmmaa = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`
const tantosDias = (n: number) => `${fmtNum(n)} ${n === 1 ? 'dia' : 'dias'}`

// ── O que a S71 traz de cada cliente ────────────────────────────────────────
// Uma linha de ativacao_primeiros_giros: cliente com a conta migrada (status Migrado com data), que migrou a partir
// do mês do primeiro lote guardado da corretora. Com a S66 no banco, o negócio em ações também é giro.
export type PrimeiroGiroDoCliente = {
  cliente_id: string
  migracao: string                 // a data de migração usada
  primeiroLote: string | null      // o primeiro dia com qualquer lote, sem filtro (inclusive o que não conta para a receita)
  primeiroGiro: string | null      // o primeiro giro da história
  primeiroGiroPos: string | null   // o primeiro giro no dia da migração ou depois
}

// O dia mais antigo antes da migração entre as datas dadas (null = nenhum)
function antesDaMigracao(migracao: string, datas: readonly (string | null | undefined)[]): string | null {
  let antes: string | null = null
  for (const d of datas) {
    const x = dia(d)
    if (x && x < migracao && (antes == null || x < antes)) antes = x
  }
  return antes
}

// Já operava antes de a conta migrar? O primeiro dia com lote ou giro antes da migração (null = não)
export const operavaAntes = (g: Pick<PrimeiroGiroDoCliente, 'migracao' | 'primeiroLote' | 'primeiroGiro'>): string | null =>
  antesDaMigracao(g.migracao.slice(0, 10), [g.primeiroLote, g.primeiroGiro])

// ── A coluna da aba Ativados ────────────────────────────────────────────────
// Por que a primeira operação fica fora da conta. 'sem_inicio' = o primeiro dia de lotes guardados não pôde ser lido
// agora: sem ele não dá para conferir a regra de quem migrou antes, e a linha não arrisca um número errado.
export type MotivoFora = 'sem_migracao' | 'operava_antes' | 'antes_dos_lotes' | 'sem_inicio'
export type ForaDaConta = { motivo: MotivoFora; migracao: string | null; data: string | null }
// Os dias corridos da migração ao giro, ou o motivo de ficar fora. `data` = a data que tira da conta (o lote ou o
// giro de antes da migração; o primeiro dia de lotes guardados).
export type DiasAteOGiro = { dias: number; migracao: string } | ForaDaConta

// Só a primeira operação tem dias até o giro (a volta de quem parou devolve null). `primeiro` = a linha da S71 do
// cliente, quando ela existe; `inicioDosLotes` = o primeiro dia com lote guardado na corretora.
export function diasAteOGiro(
  e: { tipo: TipoDeAtivacao; dia: string },
  migracao: string | null | undefined,
  d: { inicioDosLotes: string | null; primeiro?: Pick<PrimeiroGiroDoCliente, 'primeiroLote' | 'primeiroGiro'> | null },
): DiasAteOGiro | null {
  if (e.tipo !== 'primeira') return null
  const mig = dia(migracao)
  if (!mig) return { motivo: 'sem_migracao', migracao: null, data: null }
  const antes = antesDaMigracao(mig, [e.dia, d.primeiro?.primeiroLote, d.primeiro?.primeiroGiro])
  if (antes) return { motivo: 'operava_antes', migracao: mig, data: antes }
  const inicio = dia(d.inicioDosLotes)
  if (!inicio) return { motivo: 'sem_inicio', migracao: mig, data: null }
  if (mig < inicio) return { motivo: 'antes_dos_lotes', migracao: mig, data: inicio }
  return { dias: diasEntre(mig, e.dia.slice(0, 10)), migracao: mig }
}

// O "i" de cada linha fora da conta
export function motivoDoFora(f: ForaDaConta): string {
  const migrou = f.migracao ? ddmmaa(f.migracao) : ''
  switch (f.motivo) {
    case 'sem_migracao': return 'Fora da conta dos dias: o cliente está sem data de migração.'
    case 'operava_antes': return `Fora da conta dos dias: o cliente já operava antes de a conta migrar (${f.data ? `lote em ${ddmmaa(f.data)}, ` : ''}migração em ${migrou}).`
    case 'antes_dos_lotes': return `Fora da conta dos dias: a conta migrou em ${migrou}, antes do primeiro dia de lotes guardados${f.data ? ` (${ddmmaa(f.data)})` : ''}; não dá para saber se ele operou antes.`
    case 'sem_inicio': return 'Fora da conta dos dias agora: não deu para ler o primeiro dia de lotes guardados. Atualize a página.'
  }
}

// O "i" do cabeçalho da coluna. Sem a S71 a conferência de quem já operava é a do giro: o lote que não conta para a
// receita ainda não entra (a parte que fica mais fina quando ela rodar).
export function dicaDosDias(d: { inicioDosLotes: string | null; comS71: boolean }): string {
  const inicio = d.inicioDosLotes ? ` (${ddmmaa(d.inicioDosLotes)})` : ''
  const base = `Dias corridos da migração da conta ao primeiro giro, só na primeira operação (a volta de quem parou não tem). Fica fora da conta, com traço, quem não tem data de migração, quem já operava antes de a conta migrar e quem migrou antes do primeiro dia de lotes guardados${inicio}.`
  return d.comS71 ? base : `${base} Enquanto falta um ajuste no banco, só se vê que o cliente já operava quando o giro é anterior à migração; o lote que não conta para a receita (no BTG, o de antes da migração) ainda não entra nessa conferência.`
}

// ── A mediana ───────────────────────────────────────────────────────────────
// "6 (12)": a mediana e, entre parênteses, quantos entraram nela; "– (3)" com menos de 5; "–" sem nenhum
export const textoMediana = (m: number | null, n: number): string => (n === 0 ? TRACO : `${m == null ? TRACO : fmtNum(m)} (${fmtNum(n)})`)
// A mesma coisa por extenso, para a linha de apoio do celular (lá não há cabeçalho de coluna)
export const textoMedianaPorExtenso = (m: number | null, n: number): string =>
  (m == null ? `dias até o giro: ${textoMediana(m, n)}` : `mediana de ${tantosDias(m)} até o giro (${fmtNum(n)})`)

// A frase da aba ganha a mediana do mês ("Da migração ao primeiro giro, mediana de 4 dias.") e, com a S71, a
// comparação com a do mês anterior. null quando o mês não tem mediana (menos de 5 na conta).
export function fraseDosDias(d: { mediana: number | null; anterior: number | null; mesAnterior: MesRef }): string | null {
  if (d.mediana == null) return null
  const frase = `Da migração ao primeiro giro, mediana de ${tantosDias(d.mediana)}`
  if (d.anterior == null) return `${frase}.`
  const mes = MESES_LONGOS[parseInt(d.mesAnterior.slice(5, 7), 10) - 1] ?? mesCurto(d.mesAnterior)
  const dif = d.mediana - d.anterior
  return `${frase}, ${dif === 0 ? `a mesma de ${mes}` : `${tantosDias(Math.abs(dif))} a ${dif < 0 ? 'menos' : 'mais'} que em ${mes}`}.`
}

// ── O mês anterior (S71) ────────────────────────────────────────────────────
// As primeiras operações de um mês pela S71: quem teve o primeiro giro da história no mês, com os dias até ele. Só as
// que entram na conta, pela mesma regra da coluna (diasAteOGiro), para a comparação valer o mesmo que a lista do mês.
export function primeirasDoMes(giros: readonly PrimeiroGiroDoCliente[], mes: MesRef, inicioDosLotes: string | null): { cliente_id: string; dia: string; dias: number }[] {
  const out: { cliente_id: string; dia: string; dias: number }[] = []
  for (const g of giros) {
    const primeiro = dia(g.primeiroGiro)
    if (!primeiro || primeiro.slice(0, 7) !== mes.slice(0, 7)) continue
    const r = diasAteOGiro({ tipo: 'primeira', dia: primeiro }, g.migracao, { inicioDosLotes, primeiro: g })
    if (r && 'dias' in r) out.push({ cliente_id: g.cliente_id, dia: primeiro, dias: r.dias })
  }
  return out
}

// O que a aba Ativados recebe da leitura (consultasAtivacao.ts): o primeiro dia de lotes guardados (a regra de quem
// migrou antes e o "i" da coluna) e, com a S71, as primeiras operações do mês anterior com quem era o responsável no
// dia (a comparação da frase segue o filtro de responsável, como o resto da aba).
export type PrimeiraDoMesAnterior = { responsavel: ResponsavelNaData; dias: number }
export type DiasDosAtivados = {
  inicioDosLotes: string | null
  comS71: boolean                               // a S71 foi lida: a conferência do lote de antes da migração vale
  anteriores: PrimeiraDoMesAnterior[] | null    // null = sem a S71 (ou a leitura falhou): a frase fica sem a comparação
  semS71: boolean                               // a função da S71 ainda não está no banco (o aviso do administrador)
}

// ── Por safra de migração (S71) ─────────────────────────────────────────────
// De quem migrou em cada mês (a safra): quantos migraram (o mesmo número das "Novas migrações" do Painel), quantos
// ficaram fora da conta, quantos já giraram, em até 7 e em até 30 dias da migração, a mediana dos dias de quem já
// girou e quantos ainda não giraram. Os últimos 12 meses até o de hoje, do mais novo para o mais antigo, começando no
// mês do primeiro lote guardado. "Parcial" = o mês em que ainda há quem não completou 30 dias de migrado: os números
// de "em até 7" e "em até 30 dias" ainda podem subir.
export const MESES_DA_SAFRA = 12
export type NumerosDaSafra = {
  migrados: number
  operavamAntes: number    // fora da conta: já operava antes de a conta migrar
  antesDosLotes: number    // fora da conta: migrou antes do primeiro dia de lotes guardados
  jaGiraram: number
  ate7: number
  ate30: number
  semGiro: number
  mediana: number | null   // dos dias de quem já girou; null com menos de 5
}
export type LinhaDaSafra = NumerosDaSafra & { mes: MesRef; parcial: boolean }
export type QuadroDaSafra = { linhas: LinhaDaSafra[]; total: NumerosDaSafra; desde: MesRef; inicioDosLotes: string }

export const foraDaSafra = (n: Pick<NumerosDaSafra, 'operavamAntes' | 'antesDosLotes'>): number => n.operavamAntes + n.antesDosLotes

// null = sem o primeiro dia de lotes guardados (sem ele não há onde começar nem como conferir quem migrou antes)
export function quadroDaSafra(giros: readonly PrimeiroGiroDoCliente[], d: { hoje: string; inicioDosLotes: string | null; meses?: number }): QuadroDaSafra | null {
  const inicio = dia(d.inicioDosLotes)
  if (!inicio) return null
  const atual = `${d.hoje.slice(0, 7)}-01`, primeiroMes = `${inicio.slice(0, 7)}-01`
  const janela = somarMeses(atual, -((d.meses ?? MESES_DA_SAFRA) - 1))
  const desde = janela < primeiroMes ? primeiroMes : janela
  type Soma = Omit<NumerosDaSafra, 'mediana'> & { dias: number[] }
  const nova = (): Soma => ({ migrados: 0, operavamAntes: 0, antesDosLotes: 0, jaGiraram: 0, ate7: 0, ate30: 0, semGiro: 0, dias: [] })
  const porMes = new Map<MesRef, Soma>()
  for (let m = atual; m >= desde; m = somarMeses(m, -1)) porMes.set(m, nova())
  const total = nova()
  for (const g of giros) {
    const mig = dia(g.migracao)
    const s = mig ? porMes.get(`${mig.slice(0, 7)}-01`) : undefined
    if (!mig || !s) continue
    const somas = [s, total]
    for (const x of somas) x.migrados++
    if (mig < inicio) { for (const x of somas) x.antesDosLotes++; continue }
    if (operavaAntes(g)) { for (const x of somas) x.operavamAntes++; continue }
    const giro = dia(g.primeiroGiroPos)
    if (!giro) { for (const x of somas) x.semGiro++; continue }
    const n = diasEntre(mig, giro)
    for (const x of somas) {
      x.jaGiraram++
      if (n <= 7) x.ate7++
      if (n <= 30) x.ate30++
      x.dias.push(n)
    }
  }
  const fechar = ({ dias, ...s }: Soma): NumerosDaSafra => ({ ...s, mediana: mediana(dias, MINIMO_PARA_MEDIANA) })
  // o prazo de 30 dias de quem migrou no último dia do mês ainda não acabou
  const parcial = (mes: MesRef) => d.hoje.slice(0, 10) <= somarDias(somarDias(somarMeses(mes, 1), -1), 30)
  return {
    linhas: [...porMes].map(([mes, s]) => ({ mes, ...fechar(s), parcial: parcial(mes) })),
    total: fechar(total), desde, inicioDosLotes: inicio,
  }
}

// O "i" da nota "fora da conta (N)" de uma safra
export function textoForaDaSafra(n: Pick<NumerosDaSafra, 'operavamAntes' | 'antesDosLotes'>, inicioDosLotes: string): string {
  const partes: string[] = []
  if (n.operavamAntes) partes.push(`${fmtNum(n.operavamAntes)} já ${n.operavamAntes === 1 ? 'operava' : 'operavam'} antes de a conta migrar`)
  if (n.antesDosLotes) partes.push(`${fmtNum(n.antesDosLotes)} ${n.antesDosLotes === 1 ? 'migrou' : 'migraram'} antes do primeiro dia de lotes guardados (${ddmmaa(inicioDosLotes)})`)
  return `Fora da conta: ${partes.join(' e ')}. Contam só em Migrados.`
}

// A frase do bloco: "Desde jan/26, 300 clientes migraram (12 fora da conta); 230 já giraram, com mediana de 5 dias
// até o primeiro giro."
export function fraseDaSafra(q: Pick<QuadroDaSafra, 'total' | 'desde'>): string {
  const t = q.total, desde = mesCurto(q.desde)
  if (t.migrados === 0) return `Ninguém migrou desde ${desde}.`
  const fora = foraDaSafra(t)
  const migraram = `Desde ${desde}, ${fmtNum(t.migrados)} ${t.migrados === 1 ? 'cliente migrou' : 'clientes migraram'}`
  if (fora === t.migrados) return `${migraram}, ${t.migrados === 1 ? 'fora' : 'todos fora'} da conta dos dias.`
  const giraram = t.jaGiraram === 0 ? 'nenhum girou ainda' : `${fmtNum(t.jaGiraram)} já ${t.jaGiraram === 1 ? 'girou' : 'giraram'}`
  const comMediana = t.mediana == null ? '' : `, com mediana de ${tantosDias(t.mediana)} até o primeiro giro`
  return `${migraram}${fora ? ` (${fmtNum(fora)} fora da conta)` : ''}; ${giraram}${comMediana}.`
}
