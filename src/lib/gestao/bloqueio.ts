// Cliente com o grupo de corretagem bloqueado não conta receita (S74). Lucas, 16/12/2026: "não contabilizar a receita
// dos clientes que estiver com o grupo de corretagem bloqueado / pq as vezes o cliente está operando, mas ainda está
// com bloqueio e não está pagando corretagem".
// A conta é do banco (recalcular_lotes): nos dias bloqueados a corretagem e a zeragem do lote valem zero, e os lotes
// seguem contando. Aqui ficam só as regras dos dias, sem banco; a leitura está em consultasBloqueio.ts.
import { ehIso, mesCurto, somarDias, somarMeses } from './meses'

export const BLOQUEADO = 'Bloqueado'
// Dias sem receita: de `desde` até a véspera de `volta_em` (null = segue bloqueado)
export type Bloqueio = { desde: string; volta_em: string | null }

// Até quando a volta pode ser marcada: o banco avisa no dia, ou poucos dias antes
const VOLTA_ATE_DIAS = 31
const dataBr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

export const bloqueioAberto = (bs: readonly Bloqueio[]): Bloqueio | null => bs.find(b => b.volta_em == null) ?? null
export const bloqueadoNoDia = (bs: readonly Bloqueio[], dia: string): boolean => bs.some(b => b.desde <= dia && (b.volta_em == null || dia < b.volta_em))

// O mês já fechado com a corretora não muda mais: o primeiro dia que ainda pode ser mexido (null = sem limite)
export const primeiroDiaAberto = (fechados: readonly string[]): string | null =>
  fechados.length ? somarMeses(fechados.reduce((m, x) => (x > m ? x : m)), 1) : null

// O dia que a ficha sugere ao marcar Bloqueado: a migração, porque é nela que o banco trava a troca do grupo. Se ela é
// de antes do período em aberto (ou do mês corrente, onde não há fechamento), o começo dele.
export function inicioSugerido(migracao: string | null, limite: string | null, hoje: string): string {
  const piso = limite ?? `${hoje.slice(0, 7)}-01`
  const dia = migracao && migracao > piso ? migracao : piso
  return dia < hoje ? dia : hoje
}

// O dia que vai para o banco ao salvar a ficha: o primeiro sem receita (Bloqueado) ou o primeiro em que ela volta a
// contar (saindo do bloqueio). null = os dias do bloqueio não mudam. Data que não serve vira erro, com o texto da tela.
export function diaParaGravar(e: {
  grupo: string | null
  dia: string | null            // o que a ficha mandou (null = a tela não mandou: vale a sugestão)
  aberto: Bloqueio | null
  migracao: string | null
  limite: string | null
  hoje: string
  corretora: string             // o nome, para a mensagem
}): string | null {
  const { aberto, limite, hoje } = e
  const bloqueado = e.grupo === BLOQUEADO
  if (!bloqueado && !aberto) return null
  const dia = e.dia ?? (!bloqueado ? hoje : aberto ? aberto.desde : inicioSugerido(e.migracao, limite, hoje))
  if (bloqueado && dia === aberto?.desde) return null
  if (!ehIso(dia)) throw new Error(bloqueado ? 'Informe desde que dia o cliente está sem receita' : 'Informe o dia em que a receita volta a contar')
  if (bloqueado && aberto && limite && aberto.desde < limite) throw new Error(`Este bloqueio começou em ${mesCurto(aberto.desde)}, mês já fechado com o ${e.corretora}: o primeiro dia sem receita não muda mais`)
  if (limite && dia < limite) throw new Error(`${mesCurto(dia)} já foi fechado com o ${e.corretora}: escolha um dia a partir de ${dataBr(limite)}`)
  if (bloqueado && dia > hoje) throw new Error('O primeiro dia sem receita não pode ser depois de hoje')
  if (dia > somarDias(hoje, VOLTA_ATE_DIAS)) throw new Error(`A receita volta a contar em no máximo ${VOLTA_ATE_DIAS} dias: confira a data`)
  return dia
}

// Por que a receita do mês está menor (ou zerada): os dias bloqueados que caem nele. null = nenhum
export function bloqueioNoMes(bs: readonly Bloqueio[], mes: string): string | null {
  const proximo = somarMeses(mes, 1)
  const doMes = bs.filter(b => b.desde < proximo && (b.volta_em == null || b.volta_em > mes)).sort((a, b) => a.desde.localeCompare(b.desde))
  const ultimo = doMes[doMes.length - 1]
  if (!ultimo) return null
  if (ultimo.volta_em == null) return `grupo bloqueado: sem receita desde ${ddmm(ultimo.desde)}`
  const fim = somarDias(ultimo.volta_em, -1)
  return `grupo bloqueado: sem receita ${ultimo.desde === fim ? `em ${ddmm(fim)}` : `de ${ddmm(ultimo.desde)} a ${ddmm(fim)}`}`
}
