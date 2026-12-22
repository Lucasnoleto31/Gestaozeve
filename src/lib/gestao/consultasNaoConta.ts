// Contas que não contam na comissão de uma pessoa (S75, comissao_nao_conta). A regra fica em remuneracao.ts
// (separarNaoContam); aqui só a leitura, usada pela remuneração por níveis, pela Carteira de Comissões e pela coluna
// Comissão de Ativação › Ativados. Só servidor.
import { equipe, falha, str, type Admin } from './guard'
import { normTexto } from '@/lib/texto'
import { relacaoAusente } from './ativacao'
import type { ContaQueNaoConta } from './remuneracao'

type Row = Record<string, unknown>

// instalado = a S75 já rodou (sem ela, nenhuma conta fica de fora e o botão avisa para rodar o script)
export type MarcasNaoConta = { instalado: boolean; marcas: ContaQueNaoConta[] }

// As marcas que valem (as desfeitas com "Volta a contar" ficam na tabela, com quem desfez), só de quem está no modelo
// de níveis, cada uma com o mês desde quando vale (a entrada da pessoa no modelo). Quem saiu do modelo volta à
// comissão por conta, que não tem marcas; se voltar ao modelo, as marcas dela voltam a valer. Tolera só a tabela que
// ainda não existe: qualquer outro erro sobe, porque engolido faria as contas marcadas voltarem a contar caladas.
export async function lerNaoContam(db: Admin): Promise<MarcasNaoConta> {
  const { data, error } = await db.from('comissao_nao_conta')
    .select('cliente_id, pessoa, motivo, marcado_em, marcado_por_nome')
    .is('desfeito_em', null)
    .order('marcado_em')
    .range(0, 9999)
  if (error) {
    if (relacaoAusente(error)) return { instalado: false, marcas: [] }
    falha(error, 'comissao_nao_conta')
  }
  const linhas = (data ?? []) as Row[]
  if (!linhas.length) return { instalado: true, marcas: [] }
  const { data: modelo, error: e2 } = await db.from('responsaveis').select('nome, nivel_desde').not('nivel_desde', 'is', null)
  if (e2) falha(e2, 'responsaveis')
  const desdeDe = new Map(((modelo ?? []) as Row[]).map(r => [normTexto(String(r.nome ?? '')), String(r.nivel_desde ?? '').slice(0, 7) + '-01']))
  const marcas: ContaQueNaoConta[] = []
  for (const r of linhas) {
    const pessoa = String(r.pessoa ?? '')
    const desde = desdeDe.get(normTexto(pessoa))
    if (!desde) continue
    marcas.push({
      cliente_id: String(r.cliente_id), pessoa, motivo: String(r.motivo ?? ''),
      marcadoEm: String(r.marcado_em ?? '').slice(0, 10), marcadoPorNome: str(r.marcado_por_nome), desde,
    })
  }
  return { instalado: true, marcas }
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
