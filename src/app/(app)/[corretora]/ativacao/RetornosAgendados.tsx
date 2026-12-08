// Ativação › Retornos agendados (S73). Do resumo aprovado em 08/12/2026: "Aba 'Retornos agendados': a agenda
// dia a dia, com quem volta, a tentativa e o motivo. Avisa quando um dia tem mais de 10; os que sobram entram
// primeiro no dia seguinte."
// Entra quem já teve tentativa nesta rodada (a cadência de não resposta ou a espera depois de quem respondeu) e
// quem tem retorno combinado na ficha, pelo dia em que volta a ser chamado; os vencidos ficam em hoje, com o
// dia em que venceram (agendaDeRetornos, em filaDoDia.ts). O aviso dos mais de 10 só existe com uma pessoa no
// filtro: a fila do dia é de cada pessoa. Sem estado: a página monta a agenda e isto só desenha.
import Link from 'next/link'
import type { CSSProperties } from 'react'
import { Resumo } from '@/components/gestao/Resumo'
import { LinhaVazia } from '@/components/gestao/Celulas'
import { TAMANHO_DA_FILA, resultadoNaFila, type DiaDaAgenda, type ItemDaAgenda } from '@/lib/gestao/filaDoDia'
import { diaComSemana } from '@/lib/gestao/contatos'
import { fmtNum } from '@/lib/format'

const COLUNAS = 3

// O porquê da volta: o retorno combinado e a última tentativa (o resultado e o dia)
function motivoDaVolta(i: ItemDaAgenda): string {
  return [i.combinado ? 'retorno combinado' : null, i.ultima ? `${resultadoNaFila(i.ultima.resultado)} ${diaComSemana(i.ultima.dia)}` : null].filter(Boolean).join(' · ')
}

export function RetornosAgendados({ dias, hoje, pessoa, base, hrefFila }: {
  dias: DiaDaAgenda[]
  hoje: string
  pessoa: string | null       // a pessoa do filtro (null = Todos ou Sem responsável: sem o aviso dos mais de 10)
  base: string
  hrefFila: string | null     // a Fila do dia, com o mesmo responsável (só com uma pessoa no filtro)
}) {
  const total = dias.reduce((n, d) => n + d.itens.length, 0)
  const deHoje = dias.find(d => d.dia === hoje) ?? null
  const proximo = dias.find(d => d.dia > hoje) ?? null
  const frase = total === 0
    ? `${pessoa ? `${pessoa} não tem` : 'Ninguém tem'} retorno agendado.`
    : `${pessoa ? `${pessoa} tem` : 'A lista tem'} ${fmtNum(total)} ${total === 1 ? 'retorno agendado' : 'retornos agendados'}: ${deHoje
      ? `${fmtNum(deHoje.itens.length)} hoje${deHoje.atrasados ? ` (${fmtNum(deHoje.atrasados)} ${deHoje.atrasados === 1 ? 'atrasado' : 'atrasados'})` : ''}`
      : 'nenhum hoje'}${proximo ? `, o próximo dia é ${diaComSemana(proximo.dia)} com ${fmtNum(proximo.itens.length)}` : ''}.`
  const apoio = `Quem já teve tentativa nesta rodada ou tem retorno combinado na ficha, pelo dia em que volta a ser chamado: 3, 7, 14, 21… dias depois da última tentativa sem resposta, a espera depois de quem respondeu, ou o dia combinado.${pessoa ? ` A fila do dia leva até ${fmtNum(TAMANHO_DA_FILA)} por dia; os que sobram entram primeiro no dia seguinte.` : ''}`

  return (
    <div className="space-y-6 max-md:space-y-5">
      <Resumo frase={frase} apoio={apoio} nota={hrefFila && deHoje ? <>Os de hoje estão na <Link href={hrefFila} className="link">Fila do dia</Link>.</> : undefined} />
      <div className="tbl-wrap max-w-4xl">
        <table className="tbl tbl-dense tbl-lista" style={{ '--lista-direita': '0rem' } as CSSProperties}>
          <thead>
            <tr>
              <th>Cliente</th>
              <th>Tentativa</th>
              <th>Por que volta</th>
            </tr>
          </thead>
          <tbody>
            {total === 0 && <LinhaVazia colunas={COLUNAS}>Quando alguém chamar um cliente e marcar o resultado, a volta dele aparece aqui.</LinhaVazia>}
            {dias.map(d => [
              <tr key={`dia:${d.dia}`} data-dia={d.dia}>
                <td colSpan={COLUNAS} className="bg-surface-2 py-2 max-md:bg-transparent max-md:pb-0 max-md:pt-1">
                  <span className="text-dense font-semibold text-fg">{d.dia === hoje ? `Hoje · ${diaComSemana(d.dia)}` : diaComSemana(d.dia)} · {fmtNum(d.itens.length)}</span>
                  {d.atrasados > 0 && <span className="text-label text-fg-muted"> · {fmtNum(d.atrasados)} {d.atrasados === 1 ? 'atrasado' : 'atrasados'}</span>}
                  {d.sobram > 0 && d.sobraVaiPara && (
                    <span className="block text-label font-medium text-warn">
                      {d.sobram === 1 ? '1 a mais que a fila do dia: entra' : `${fmtNum(d.sobram)} a mais que a fila do dia: entram`} primeiro na de {diaComSemana(d.sobraVaiPara)}
                    </span>
                  )}
                </td>
              </tr>,
              ...d.itens.map(i => {
                const venceu = i.chamarEm < hoje
                return (
                  <tr key={i.cliente_id}>
                    <td className="cel-titulo md:truncate md:max-w-[260px]">
                      <Link href={`${base}/clientes/${i.cliente_id}`} className="link font-medium max-md:inline-flex max-md:min-h-11 max-md:items-center">{i.nome}</Link>
                    </td>
                    <td className="cel-sub whitespace-nowrap">
                      tentativa {fmtNum(i.tentativa)}
                      {venceu && <span className="font-medium text-warn"> · venceu {diaComSemana(i.chamarEm)}</span>}
                    </td>
                    <td className="cel-sub">{motivoDaVolta(i)}</td>
                  </tr>
                )
              }),
            ])}
          </tbody>
        </table>
      </div>
    </div>
  )
}
