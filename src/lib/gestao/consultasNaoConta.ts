// Contas que não contam na comissão de uma pessoa (S75, comissao_nao_conta). A regra fica em remuneracao.ts
// (separarNaoContam); aqui só a leitura, usada pela remuneração por níveis, pela Carteira de Comissões e pela coluna
// Comissão de Ativação › Ativados e pela trava da troca de responsável. Só servidor.
import { equipe, falha, str, type Admin } from './guard'
import { relacaoAusente } from './ativacao'
import type { ContaQueNaoConta } from './remuneracao'

type Row = Record<string, unknown>

// instalado = a S75 já rodou (sem ela, nenhuma conta fica de fora e o botão avisa para rodar o script)
export type MarcasNaoConta = { instalado: boolean; marcas: ContaQueNaoConta[] }

// As marcas que valem (as desfeitas com "Volta a contar" ficam na tabela, com quem desfez). Tolera só a tabela que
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
  return {
    instalado: true,
    marcas: ((data ?? []) as Row[]).map(r => ({
      cliente_id: String(r.cliente_id), pessoa: String(r.pessoa ?? ''), motivo: String(r.motivo ?? ''),
      marcadoEm: String(r.marcado_em ?? '').slice(0, 10), marcadoPorNome: str(r.marcado_por_nome),
    })),
  }
}

// As marcas de uma pessoa com o nome do cliente (Comissões › Pagamentos e regras), pelo nome exato em Parâmetros ›
// Responsáveis, que é o que a ação grava
export type MarcaComNome = ContaQueNaoConta & { nomeCliente: string }
export async function marcasDaPessoa(pessoa: string): Promise<MarcaComNome[]> {
  const { db } = await equipe()
  const { data, error } = await db.from('comissao_nao_conta')
    .select('cliente_id, pessoa, motivo, marcado_em, marcado_por_nome, clientes(nome)')
    .is('desfeito_em', null).eq('pessoa', pessoa).order('marcado_em')
  if (error) {
    if (relacaoAusente(error)) return []
    falha(error, 'comissao_nao_conta')
  }
  return ((data ?? []) as Row[]).map(r => {
    const c = (Array.isArray(r.clientes) ? r.clientes[0] : r.clientes) as Row | null | undefined
    return {
      cliente_id: String(r.cliente_id), pessoa: String(r.pessoa ?? ''), motivo: String(r.motivo ?? ''),
      marcadoEm: String(r.marcado_em ?? '').slice(0, 10), marcadoPorNome: str(r.marcado_por_nome), nomeCliente: String(c?.nome ?? ''),
    }
  })
}
