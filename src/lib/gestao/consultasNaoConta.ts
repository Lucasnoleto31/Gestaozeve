// Contas que não contam na comissão de uma pessoa (S75, comissao_nao_conta). A regra fica em remuneracao.ts
// (separarNaoContam); aqui só a leitura, usada pela remuneração por níveis, pela Carteira de Comissões e pela coluna
// Comissão de Ativação › Ativados. Só servidor.
import { equipe, falha, str, type Admin } from './guard'
import { normTexto } from '@/lib/texto'
import { relacaoAusente } from './ativacao'
import type { ContaQueNaoConta } from './remuneracao'
import type { Corretora } from '@/lib/corretoras'

type Row = Record<string, unknown>

// instalado = a S75 já rodou (sem ela, nenhuma conta fica de fora e o botão avisa para rodar o script)
export type MarcasNaoConta = { instalado: boolean; marcas: ContaQueNaoConta[] }

// As marcas que valem (as desfeitas com "Volta a contar" ficam na tabela, com quem desfez), só de quem está no modelo
// de níveis, cada uma com o mês desde quando vale: o escolhido ao marcar, nunca antes da entrada da pessoa no modelo
// (a marca de um mês anterior vale da entrada em diante). Quem saiu do modelo volta à
// comissão por conta, que não tem marcas; se voltar ao modelo, as marcas dela voltam a valer. Tolera só a tabela que
// ainda não existe: qualquer outro erro sobe, porque engolido faria as contas marcadas voltarem a contar caladas.
export async function lerNaoContam(db: Admin): Promise<MarcasNaoConta> {
  const { data, error } = await db.from('comissao_nao_conta')
    .select('cliente_id, pessoa, motivo, desde, marcado_em, marcado_por_nome')
    .is('desfeito_em', null)
    .order('marcado_em')
    .range(0, 9999)
  if (error) {
    if (relacaoAusente(error)) return { instalado: false, marcas: [] }
    falha(error, 'comissao_nao_conta')
  }
  const linhas = (data ?? []) as Row[]
  if (!linhas.length) return { instalado: true, marcas: [] }
  const desdeDe = await entradasNoModelo(db)
  const marcas: ContaQueNaoConta[] = []
  for (const r of linhas) {
    const pessoa = String(r.pessoa ?? '')
    const entrada = desdeDe.get(normTexto(pessoa))
    if (!entrada) continue
    const escolhido = /^\d{4}-\d{2}/.test(String(r.desde ?? '')) ? `${String(r.desde).slice(0, 7)}-01` : entrada
    const desde = escolhido > entrada ? escolhido : entrada
    marcas.push({
      cliente_id: String(r.cliente_id), pessoa, motivo: String(r.motivo ?? ''),
      marcadoEm: String(r.marcado_em ?? '').slice(0, 10), marcadoPorNome: str(r.marcado_por_nome), desde,
    })
  }
  return { instalado: true, marcas }
}

// O mês de entrada no modelo de níveis de cada pessoa (nome normalizado → 1º dia do mês); quem não está no modelo
// não entra. Também usado pela unificação de cadastros, para os avisos seguirem esta mesma leitura.
export async function entradasNoModelo(db: Admin): Promise<Map<string, string>> {
  const { data, error } = await db.from('responsaveis').select('nome, nivel_desde').not('nivel_desde', 'is', null)
  if (error) falha(error, 'responsaveis')
  return new Map(((data ?? []) as Row[]).map(r => [normTexto(String(r.nome ?? '')), String(r.nivel_desde ?? '').slice(0, 7) + '-01']))
}

// As marcas de uma pessoa com o nome do cliente (Comissões › Pagamentos e regras e Carteira). O nome vem numa leitura
// à parte (sem embutir a tabela de clientes na consulta, que dependeria da relação no cache do banco).
export type MarcaComNome = ContaQueNaoConta & { nomeCliente: string }
export async function marcasDaPessoa(pessoa: string): Promise<MarcaComNome[]> {
  const { db } = await equipe()
  const { marcas } = await lerNaoContam(db)
  const dela = marcas.filter(m => normTexto(m.pessoa) === normTexto(pessoa))
  if (!dela.length) return []
  const { data, error } = await db.from('clientes').select('id, nome').in('id', [...new Set(dela.map(m => m.cliente_id))])
  if (error) falha(error, 'clientes')
  const nomes = new Map(((data ?? []) as Row[]).map(r => [String(r.id), String(r.nome ?? '')]))
  return dela.map(m => ({ ...m, nomeCliente: nomes.get(m.cliente_id) ?? '' }))
}

// Carteira de Comissões: a parte de cada conta marcada que já não conta (do mês da marca em diante), pelos eventos do
// motor (comissao_eventos, só leitura) da pessoa nesses clientes, por mês de referência como na remuneração. A chave
// é cliente:corretora; valorAtivacao soma ativação e reativação, como a coluna "R$ ativação" da Carteira.
export type ParteQueNaoConta = { reativacoes: number; valorAbertura: number; valorAtivacao: number }
export async function partesQueNaoContam(pessoa: string, corretora: Corretora | null, marcas: readonly Pick<ContaQueNaoConta, 'cliente_id' | 'desde'>[]): Promise<Map<string, ParteQueNaoConta>> {
  const out = new Map<string, ParteQueNaoConta>()
  if (!marcas.length) return out
  const desdeDe = new Map(marcas.map(m => [m.cliente_id, m.desde]))
  const { db } = await equipe()
  const PAGINA = 1000
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await db.rpc('comissao_eventos', { p_parceiro: pessoa, p_corretora: corretora }).range(de, de + PAGINA - 1)
    if (error) falha(error, 'comissao_eventos')
    const linhas = (data ?? []) as Row[]
    for (const r of linhas) {
      const id = String(r.cliente_id ?? ''), desde = desdeDe.get(id)
      const mes = String(r.mes_ref ?? '').slice(0, 10)
      if (!desde || !mes || mes < desde) continue
      const chave = `${id}:${String(r.corretora ?? '')}`
      const p = out.get(chave) ?? { reativacoes: 0, valorAbertura: 0, valorAtivacao: 0 }
      const valor = Number(r.valor ?? 0) || 0
      if (r.tipo === 'abertura') p.valorAbertura += valor
      else { p.valorAtivacao += valor; if (r.tipo === 'reativacao') p.reativacoes++ }
      out.set(chave, p)
    }
    if (linhas.length < PAGINA) break
  }
  return out
}
