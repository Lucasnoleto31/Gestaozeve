// Ficha › Cadastro: o cartão "Etapas de entrada" (S70), embaixo de Pendências. As mesmas etapas e as mesmas
// ações da janela da Ativação: Conta aberta e Vínculo confirmado (automáticas: a conta no export e o status
// Migrado com a data de migração), as manuais de Parâmetros e o Primeiro giro. Para quem já operou, uma linha só:
// "Entrada concluída · primeiro giro em dd/mm/aa" (o primeiro giro sai dos lotes do próprio cliente: do extrato
// que a ficha já leu ou, quando ele veio cortado no teto, do primeiro lote; migração anterior ao primeiro dia de
// lotes guardados da corretora vira "antes de jan/26").
// Sem a S70 (ou se a leitura falhar) o cartão não aparece e a aba fica como era.
import { Panel } from '@/components/ui/Panel'
import { giroPorDia } from '@/lib/gestao/fichaCliente'
import { etapasDoCliente, inicioDosLotes, primeiroGiroNosLotes } from '@/lib/gestao/consultasEtapas'
import { diasNaEtapa, etapaAtual, haDias, nomeDaEtapa, primeiroGiroDoExtrato, textoDaEntradaConcluida } from '@/lib/gestao/etapas'
import type { Contexto } from '@/lib/gestao/pagina'
import { fmtDate, hojeBrasil } from '@/lib/periodo'
import type { Ficha } from './comum'
import { EtapasDoCliente } from './EtapasDoCliente'

const TITULO = 'Etapas de entrada'

export async function EtapasDaFicha({ ctx, id, ficha }: { ctx: Contexto; id: string; ficha: Ficha }) {
  const { corretora } = ctx
  const { resumo } = ficha
  // sem a linha do cliente nesta corretora não há conta, status nem lotes para as automáticas
  if (!resumo) return null
  const dados = await etapasDoCliente(corretora, id)
  if (!dados) return null

  // quem já operou: a entrada acabou
  if (resumo.ultimo_giro) {
    const migracao = resumo.data_migracao?.slice(0, 10) ?? null
    const doExtrato = primeiroGiroDoExtrato(ficha.extrato, giroPorDia(ficha.extrato).completo)
    const [inicio, primeiroGiro] = await Promise.all([
      migracao ? inicioDosLotes(corretora) : null,
      doExtrato ?? primeiroGiroNosLotes(corretora, id),
    ])
    return (
      <Panel variant="card" title={TITULO}>
        <p className="text-dense text-fg">{textoDaEntradaConcluida({ primeiroGiro, migracao, inicioDosLotes: inicio })}</p>
      </Panel>
    )
  }

  const hoje = fmtDate(hojeBrasil())
  const migrado = resumo.status === 'Migrado'
  const automaticas = {
    contaAberta: resumo.n_contas > 0 || migrado, migrado, recusou: resumo.status === 'Recusou', migracao: resumo.data_migracao?.slice(0, 10) ?? null,
  }
  // a frase do cartão: onde o cliente está agora (só com a conta migrada; antes disso, falta o vínculo)
  const atual = etapaAtual(dados.etapas, dados.marcas, automaticas.migracao)
  const dias = diasNaEtapa(atual, hoje)
  const frase = !migrado ? (automaticas.recusou ? 'Recusou a migração.' : 'A conta ainda não migrou: falta o vínculo.')
    : atual.tipo === 'nao_informada' ? 'Nenhuma etapa marcada ainda.'
    : `Agora em ${nomeDaEtapa(atual)}${dias != null ? `, ${haDias(dias)}` : ''}.`
  return (
    <Panel variant="card" title={TITULO} subtitle={frase}>
      <EtapasDoCliente corretora={corretora} clienteId={id} etapas={dados.etapas} marcas={dados.marcas} automaticas={automaticas} hoje={hoje} />
    </Panel>
  )
}
