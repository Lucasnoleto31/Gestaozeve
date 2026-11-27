// Agregações puras sobre a lista de clientes (clientes_lista): o que a planilha
// calcula com SOMASES/CONT.SES nas abas Painel, Clientes e Receita.
import type { ClienteRow, Situacao, StatusConta } from './tipos'

export const SEM_RESP = 'Sem responsável'
export const SEM_ASSESSOR = 'Sem assessor'

// Ativo no mês = girou nele, com lote de futuro ou (S66) com negócio em ações: meses_sem_giro 0 é o último giro
// no próprio mês, e ele já junta as ações. Para quem só tem lote é o mesmo que lotes_mes > 0. A mesma conta do
// cartão "Ativos no mês" do Painel e do Início (painel_resumo e painel_kpis na S66).
export const ativoNoMes = (r: Pick<ClienteRow, 'lotes_mes' | 'meses_sem_giro'>) => r.lotes_mes > 0 || r.meses_sem_giro === 0

export function resumoClientes(rows: ClienteRow[]) {
  const levados = rows.length
  const contas = rows.reduce((s, r) => s + r.n_contas, 0)
  const migrados = rows.filter(r => r.status === 'Migrado').length
  const emProcessamento = rows.filter(r => r.status === 'Em processamento').length
  const recusaram = rows.filter(r => r.status === 'Recusou').length
  const ativos = rows.filter(ativoNoMes).length
  const lotesMes = rows.reduce((s, r) => s + r.lotes_mes, 0)
  const zeradosMes = rows.reduce((s, r) => s + r.zerados_mes, 0)
  const receitaMes = rows.reduce((s, r) => s + r.receita_mes, 0)
  const lotes12m = rows.reduce((s, r) => s + r.lotes_12m, 0)
  const receita12m = rows.reduce((s, r) => s + r.receita_12m, 0)
  const nuncaGiraram = rows.filter(r => r.situacao === 'Nunca girou').length
  const inativos = rows.filter(r => r.situacao === 'Inativo').length
  const ativosSit = rows.filter(r => r.situacao === 'Ativo').length
  const comAlertas = rows.filter(r => r.alertas.length > 0).length
  const migradosSemData = rows.filter(r => r.status === 'Migrado' && !r.data_migracao).length
  const multiConta = rows.filter(r => r.n_contas > 1).length
  const comReceita = rows.filter(r => r.receita_mes > 0).length
  const diasMigrar = rows.filter(r => r.dias_ate_migrar != null).map(r => r.dias_ate_migrar as number)
  const mediaDiasMigrar = diasMigrar.length ? diasMigrar.reduce((s, d) => s + d, 0) / diasMigrar.length : null
  return {
    levados, contas, migrados, emProcessamento, recusaram, ativos, lotesMes, zeradosMes, receitaMes, lotes12m, receita12m,
    nuncaGiraram, inativos, ativosSit, comAlertas, migradosSemData, multiConta, comReceita, mediaDiasMigrar,
    taxaMigracao: levados ? (migrados / levados) * 100 : 0,
    pctAtivosMigrados: migrados ? (ativos / migrados) * 100 : 0,
    pctAtivosLevados: levados ? (ativos / levados) * 100 : 0,
  }
}

export type GrupoClientes = {
  grupo: string
  responsavel: string | null
  levados: number
  migrados: number
  emProcessamento: number
  recusaram: number
  ativos: number
  lotesMes: number
  receitaMes: number
  lotes12m: number
  receita12m: number
  comReceita: number
  bovespaMes?: number       // só quando as linhas trazem o Bovespa (tela Receita, S67)
}

// Linhas com o Bovespa (comBovespa) somam também o Bovespa do mês de cada grupo
type LinhaDoGrupo = ClienteRow & { bovespa_mes?: number }

function agrupar(rows: LinhaDoGrupo[], chave: (r: ClienteRow) => string): GrupoClientes[] {
  const m = new Map<string, GrupoClientes>()
  for (const r of rows) {
    const k = chave(r)
    let g = m.get(k)
    if (!g) { g = { grupo: k, responsavel: r.responsavel, levados: 0, migrados: 0, emProcessamento: 0, recusaram: 0, ativos: 0, lotesMes: 0, receitaMes: 0, lotes12m: 0, receita12m: 0, comReceita: 0 }; m.set(k, g) }
    g.levados++
    if (r.status === 'Migrado') g.migrados++
    if (r.status === 'Em processamento') g.emProcessamento++
    if (r.status === 'Recusou') g.recusaram++
    if (ativoNoMes(r)) g.ativos++
    if (r.receita_mes > 0) g.comReceita++
    g.lotesMes += r.lotes_mes; g.receitaMes += r.receita_mes; g.lotes12m += r.lotes_12m; g.receita12m += r.receita_12m
    if (r.bovespa_mes != null) g.bovespaMes = (g.bovespaMes ?? 0) + r.bovespa_mes
  }
  return [...m.values()].sort((a, b) => b.lotesMes - a.lotesMes || b.levados - a.levados)
}

export const porAssessor = (rows: LinhaDoGrupo[]) => agrupar(rows, r => r.assessor_nome ?? SEM_ASSESSOR)
export const porResponsavel = (rows: LinhaDoGrupo[]) => agrupar(rows, r => r.responsavel ?? SEM_RESP)

export const STATUS_ORDEM: StatusConta[] = ['Migrado', 'Em processamento', 'Recusou']
export const SITUACOES_MIGRADO: Situacao[] = ['Ativo', 'Inativo', 'Nunca girou']

// Base por status × responsável (colunas = responsáveis)
export function baseStatus(rows: ClienteRow[]) {
  const responsaveis = [...new Set(rows.map(r => r.responsavel ?? SEM_RESP))].sort((a, b) => (a === SEM_RESP ? 1 : b === SEM_RESP ? -1 : a.localeCompare(b)))
  const linhas = STATUS_ORDEM.map(status => {
    const doStatus = rows.filter(r => r.status === status)
    return { status, total: doStatus.length, porResponsavel: responsaveis.map(resp => doStatus.filter(r => (r.responsavel ?? SEM_RESP) === resp).length) }
  })
  return { responsaveis, linhas, total: rows.length, totalPorResponsavel: responsaveis.map(resp => rows.filter(r => (r.responsavel ?? SEM_RESP) === resp).length) }
}

// Situação da base migrada (Ativo / Inativo / Nunca girou)
export function situacaoMigrados(rows: ClienteRow[]) {
  const migrados = rows.filter(r => r.status === 'Migrado')
  return {
    total: migrados.length,
    linhas: SITUACOES_MIGRADO.map(s => ({ situacao: s, qtde: migrados.filter(r => r.situacao === s).length })),
  }
}

export function mediana(valores: number[]): number {
  if (!valores.length) return 0
  const v = [...valores].sort((a, b) => a - b)
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}

// ── Valor do cliente (LTV, S44) ─────────────────────────────────────────────
// O que cada migração rendeu em todo o histórico (receita bruta: corretagem + zeragem + avulsas).
export type ValorCliente = {
  migrados: number
  comGiro: number                 // migrados que renderam alguma coisa (lote, zeragem ou avulsa)
  receitaTotal: number
  ltvPorMigracao: number          // receita total ÷ migrados (quem nunca girou puxa para baixo, de propósito)
  receitaPorClienteComGiro: number // receita de quem rendeu ÷ quantos renderam
  medianaComGiro: number          // mediana da receita total entre quem rendeu
  mesesAtivosMedio: number        // meses com lote operado, média entre quem operou lote
  receitaPorMesAtivo: number      // receita de quem operou lote ÷ soma dos meses com lote
}

export function valorDoCliente(rows: ClienteRow[]): ValorCliente {
  const migrados = rows.filter(r => r.status === 'Migrado')
  const comGiro = migrados.filter(r => r.receita_total > 0 || r.lotes_total > 0 || r.meses_ativos > 0)
  const comMeses = comGiro.filter(r => r.meses_ativos > 0)
  const receitaTotal = migrados.reduce((s, r) => s + r.receita_total, 0)
  const receitaComGiro = comGiro.reduce((s, r) => s + r.receita_total, 0)
  const receitaComMeses = comMeses.reduce((s, r) => s + r.receita_total, 0)
  const mesesAtivos = comMeses.reduce((s, r) => s + r.meses_ativos, 0)
  return {
    migrados: migrados.length, comGiro: comGiro.length, receitaTotal,
    ltvPorMigracao: migrados.length ? receitaTotal / migrados.length : 0,
    receitaPorClienteComGiro: comGiro.length ? receitaComGiro / comGiro.length : 0,
    medianaComGiro: mediana(comGiro.map(r => r.receita_total)),
    mesesAtivosMedio: comMeses.length ? mesesAtivos / comMeses.length : 0,
    receitaPorMesAtivo: mesesAtivos ? receitaComMeses / mesesAtivos : 0,
  }
}

// Valor do cliente por grupo (responsável, parceiro…), do maior para o menor em receita total
export function valorPorGrupo(rows: ClienteRow[], chave: (r: ClienteRow) => string): ({ grupo: string } & ValorCliente)[] {
  const grupos = new Map<string, ClienteRow[]>()
  for (const r of rows) {
    if (r.status !== 'Migrado') continue
    const k = chave(r)
    const lista = grupos.get(k)
    if (lista) lista.push(r); else grupos.set(k, [r])
  }
  return [...grupos].map(([grupo, lista]) => ({ grupo, ...valorDoCliente(lista) })).sort((a, b) => b.receitaTotal - a.receitaTotal || a.grupo.localeCompare(b.grupo, 'pt-BR'))
}

// Por safra de migração (mês de data_migracao), as `n` mais recentes; migrados sem data ficam de fora
export function valorPorSafra(rows: ClienteRow[], n = 12): ({ safra: string } & ValorCliente)[] {
  const comData = rows.filter(r => r.status === 'Migrado' && r.data_migracao)
  return valorPorGrupo(comData, r => `${r.data_migracao!.slice(0, 7)}-01`)
    .map(({ grupo, ...v }) => ({ safra: grupo, ...v }))
    .sort((a, b) => b.safra.localeCompare(a.safra))
    .slice(0, n)
}
