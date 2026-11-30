// Ficha › Carteira › "Ações negociadas (Bovespa)" (pedido do Lucas, 30/11/2026: "na aba carteira não carregou o
// bovespa dele"). O que o cliente NEGOCIOU em ações no mês da ficha, por ativo; o que ele tem em carteira chega com o
// arquivo de posição. Na Genial, os negócios do arquivo BOVESPA (ativo, classe, dias, negócios, volume e a receita do
// mês pela regra de Parâmetros); no BTG, as linhas de ação dos lotes (ativo, dias, quantidade e receita, sem volume: o
// arquivo do BTG não traz). Os outros meses com negócio ficam numa linha embaixo, cada um levando a ficha para aquele
// mês (o mesmo ?mes= do seletor de mês). Componente de servidor: recebe o que já foi lido (consultasAcoesDaFicha.ts).
// No celular (DESIGN.md §8) a tabela vira lista: o ativo em cima, a classe, os dias e os negócios embaixo, o valor à
// direita.
import type { CSSProperties, ReactNode } from 'react'
import Link from 'next/link'
import type { Contexto } from '@/lib/gestao/pagina'
import type { AcoesDaFicha } from '@/lib/gestao/consultasAcoesDaFicha'
import { acoesDosLotesDoMes, bovespaDoMes, mesesComNegocio } from '@/lib/gestao/acoesDaFicha'
import { temPosicao } from '@/lib/gestao/carteira'
import { textoRegraBovespa, type RegraBovespa } from '@/lib/gestao/receitaBovespa'
import { mesCurto } from '@/lib/gestao/meses'
import { fmtBRL, fmtBRL2, fmtNum, fmtNum2 } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Panel } from '@/components/ui/Panel'
import { Dica } from '@/components/ui/Dica'
import { TRACO, r0, rCurto } from '@/components/gestao/Celulas'

// Os outros meses com negócio que aparecem na linha de baixo (os mais novos); o resto vira "+ N"
const MAX_MESES = 12
const QUAIS = 'ações, FIIs, ETFs, BDRs e opções'
const quantos = (n: number, um: string, varios: string) => `${fmtNum(n)} ${n === 1 ? um : varios}`
const mesDaRegra = (r: RegraBovespa) => `${r.desde.slice(5, 7)}/${r.desde.slice(0, 4)}`
// no celular o toque pega a altura de um dedo (o texto da linha é pequeno)
const LINK_DO_MES = 'link max-md:relative max-md:after:absolute max-md:after:inset-x-0 max-md:after:-inset-y-3'

export function AcoesNegociadas({ acoes, ctx, id }: { acoes: AcoesDaFicha; ctx: Contexto; id: string }) {
  const { mesRef } = ctx
  const mes = mesCurto(mesRef)
  const outros = mesesComNegocio(acoes.fonte === 'bovespa' ? acoes.negocios : acoes.linhas).filter(m => m !== mesRef)
  const hrefMes = (m: string) => `${ctx.base}/clientes/${id}?${new URLSearchParams({ mes: m.slice(0, 7), aba: 'carteira' })}`
  const carteira = temPosicao(ctx.corretora) ? 'O que ele tem em carteira está na posição, acima.' : 'O que ele tem em carteira chega com o arquivo de posição.'

  let frase: string, dica: string, subtitulo: string, tabela: ReactNode = null
  if (acoes.fonte === 'bovespa') {
    const { regra } = acoes
    const m = bovespaDoMes(acoes.negocios, mesRef, regra)
    subtitulo = `O que o cliente negociou em ações no mês, pelo arquivo BOVESPA de cada dia. ${carteira}`
    dica = `O que o cliente negociou em ${QUAIS} no mês, pelo arquivo BOVESPA de cada dia. ${carteira} `
      + (regra
        ? `Receita = ${textoRegraBovespa(regra)} (Parâmetros), a mesma do Bovespa no Mês a mês da aba Giro.`
        : 'A regra do Bovespa em Parâmetros não se lê: a receita fica de fora, também no Mês a mês.')
      + ' Zeragem = negócio feito pela mesa (modo MESA/ZERAGEM).'
    const negociou = `Em ${mes}: ${quantos(m.negocios, 'negócio', 'negócios')} em ${quantos(m.ativos.length, 'ativo', 'ativos')}, ${fmtBRL(m.volume)} negociados`
    frase = m.negocios === 0 ? `Nenhum negócio em ações em ${mes}.`
      : !regra ? `${negociou}.`
      : mesRef < regra.desde ? `${negociou}, sem receita: a regra vale desde ${mesDaRegra(regra)}.`
      : `${negociou} e ${fmtBRL2(m.receita)} de receita.`
    if (m.negocios > 0) {
      tabela = (
        <div className="tbl-wrap">
          <table className="tbl tbl-dense tbl-lista" style={{ '--lista-direita': '8.5rem' } as CSSProperties}>
            <thead><tr><th>Ativo</th><th>Classe</th><th className="num">Dias</th><th className="num">Negócios</th><th className="num">Volume</th></tr></thead>
            <tbody>
              {m.ativos.map(a => (
                <tr key={a.ativo}>
                  <td className="cel-titulo font-medium">
                    {a.ativo}
                    {a.zeragem > 0 && <span className="ml-2 text-label font-normal text-fg-muted">{a.zeragem === a.negocios ? 'zeragem' : `${fmtNum(a.zeragem)} de zeragem`}</span>}
                  </td>
                  <td className={cn('cel-sub muted', !a.classe && 'subtle vazio')}>{a.classe ?? TRACO}</td>
                  <td className="cel-sub num" data-sufixo={a.dias === 1 ? 'dia' : 'dias'}>{fmtNum(a.dias)}</td>
                  <td className="cel-sub num" data-sufixo={a.negocios === 1 ? 'negócio' : 'negócios'}>{fmtNum(a.negocios)}</td>
                  <td className={cn('cel-valor num', !a.volume && 'subtle')}>{rCurto(a.volume)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="total">
                <td className="cel-titulo">Total</td>
                <td className="cel-sub vazio" />
                <td className="cel-sub num" data-sufixo={m.dias === 1 ? 'dia' : 'dias'}>{fmtNum(m.dias)}</td>
                <td className="cel-sub num" data-sufixo={m.negocios === 1 ? 'negócio' : 'negócios'}>{fmtNum(m.negocios)}</td>
                <td className="cel-valor num">{rCurto(m.volume)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )
    }
  } else {
    const m = acoesDosLotesDoMes(acoes.linhas, mesRef)
    subtitulo = `O que o cliente negociou em ações no mês, pelas linhas de ação do relatório de lotes. ${carteira}`
    dica = `O que o cliente negociou em ${QUAIS} no mês: as linhas de ação e de posição em papel de bolsa do relatório de lotes. `
      + 'Receita = a corretagem de cada linha, que já está na receita dos lotes e não soma de novo: é o Bovespa do Mês a mês, na aba Giro. '
      + `O arquivo ${ctx.corretora === 'BTG' ? 'do BTG' : 'da corretora'} não traz o volume. ${carteira}`
    const negociou = `Em ${mes}: ${quantos(m.negocios, 'negócio', 'negócios')} em ${quantos(m.ativos.length, 'ativo', 'ativos')}`
    frase = m.negocios === 0 ? `Nenhum negócio em ações em ${mes}.`
      : m.receita > 0 ? `${negociou} e ${fmtBRL2(m.receita)} de receita, já dentro da receita dos lotes.`
      : `${negociou}, sem receita.`
    if (m.negocios > 0) {
      tabela = (
        <div className="tbl-wrap">
          <table className="tbl tbl-dense tbl-lista" style={{ '--lista-direita': '8.5rem' } as CSSProperties}>
            <thead><tr><th>Ativo</th><th className="num">Dias</th><th className="num">Quantidade</th><th className="num">Receita</th></tr></thead>
            <tbody>
              {m.ativos.map(a => (
                <tr key={a.ativo}>
                  <td className="cel-titulo font-medium">{a.ativo}</td>
                  <td className="cel-sub num" data-sufixo={a.dias === 1 ? 'dia' : 'dias'}>{fmtNum(a.dias)}</td>
                  <td className={cn('cel-sub num', !a.quantidade && 'subtle vazio')} data-rotulo="quantidade">{a.quantidade ? fmtNum2(a.quantidade) : TRACO}</td>
                  <td className={cn('cel-valor num', !a.receita && 'subtle')}>{r0(a.receita)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="total">
                <td className="cel-titulo">Total</td>
                <td className="cel-sub num" data-sufixo={m.dias === 1 ? 'dia' : 'dias'}>{fmtNum(m.dias)}</td>
                {/* quantidade de ativos diferentes não se soma */}
                <td className="cel-sub vazio" />
                <td className={cn('cel-valor num', !m.receita && 'subtle')}>{r0(m.receita)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )
    }
  }

  const temNoMes = tabela != null
  return (
    <Panel title={<>Ações negociadas (Bovespa)<Dica className="ml-1.5" texto={dica} /></>} subtitle={<span className="max-md:hidden">{subtitulo}</span>}>
      <p className={cn('text-dense', temNoMes && 'mb-3', !temNoMes && 'text-fg-muted')}>{frase}</p>
      {tabela}
      {outros.length > 0 && (
        <p className="mt-3 text-label text-fg-muted">
          {temNoMes ? 'Outros meses com negócio: ' : 'Meses com negócio: '}
          {outros.slice(0, MAX_MESES).map((m, i) => (
            <span key={m}>{i > 0 && ' · '}<Link href={hrefMes(m)} className={LINK_DO_MES}>{mesCurto(m)}</Link></span>
          ))}
          {outros.length > MAX_MESES && ` · + ${fmtNum(outros.length - MAX_MESES)}`}
        </p>
      )}
    </Panel>
  )
}
