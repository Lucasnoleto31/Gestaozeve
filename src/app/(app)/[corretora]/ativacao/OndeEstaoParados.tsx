// Ativação › Ativados: "Onde estão parados · hoje" (S70). As etapas de entrada lidas de volta: quem migrou há até
// 60 dias e ainda não operou, pela etapa em que está hoje (a primeira manual que falta, na ordem de Parâmetros;
// com todas feitas, Primeiro giro; sem nenhuma marca, etapa não informada), com quantos são e a mediana dos dias
// na etapa. Os que foram tirados da lista pelo Perdido entram em linha própria, para o total bater com quem
// migrou no período sem operar. A conta está em etapas.ts (ondeEstaoParados).
// É sempre a foto de hoje, de todos os responsáveis: não segue o mês nem o filtro da aba. Lê a mesma lista de
// hoje que a página já leu (guardada por requisição, não vai ao banco de novo) e chega depois do resto da aba
// (Suspense). Sem a S70 não aparece; se a leitura falhar, também não, e o erro vai para o log do servidor. No
// celular fica recolhido atrás do título (DESIGN.md §8.7).
import { Suspense } from 'react'
import { Panel } from '@/components/ui/Panel'
import { Dica } from '@/components/ui/Dica'
import { RecolheNoCelular } from '@/components/ui/RecolheNoCelular'
import { TRACO, n0 } from '@/components/gestao/Celulas'
import { dadosParaChamar } from '@/lib/gestao/consultasAtivacao'
import { DIAS_DO_QUADRO, MINIMO_PARA_MEDIANA, ondeEstaoParados, type QuadroDosParados } from '@/lib/gestao/etapas'
import { mesReferencia } from '@/lib/gestao/pagina'
import type { Corretora } from '@/lib/corretoras'
import { fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'

const TITULO = 'Onde estão parados · hoje'
// sem a palavra da marca da aba vizinha: o texto do "i" também é o nome do botão dele
const DICA = `Quem migrou nos últimos ${DIAS_DO_QUADRO} dias e ainda não operou, pela etapa em que está hoje: a primeira etapa manual que falta, na ordem de Parâmetros; com todas feitas, Primeiro giro; sem nenhuma etapa marcada, etapa não informada. Quem foi tirado da lista para chamar conta à parte, na última linha, para o total bater com quem migrou no período. Dias de espera = desde a data mais recente entre a migração e a última etapa cumprida; a mediana aparece com ${MINIMO_PARA_MEDIANA} clientes ou mais na linha (etapa não informada e os tirados da lista não contam dias). Todos os responsáveis.`
const clientes = (n: number) => `${fmtNum(n)} ${n === 1 ? 'cliente' : 'clientes'}`
const dias = (n: number) => `${fmtNum(n)} ${n === 1 ? 'dia' : 'dias'}`

export function OndeEstaoParados({ corretora }: { corretora: Corretora }) {
  return <Suspense fallback={null}><Quadro corretora={corretora} /></Suspense>
}

// A leitura que não derruba a aba: sem a S70, ou se falhar, o quadro só não aparece
async function lerQuadro(corretora: Corretora): Promise<QuadroDosParados | null> {
  try {
    const lista = await dadosParaChamar(corretora, await mesReferencia(corretora))
    if (!lista.etapas) return null
    return ondeEstaoParados({ linhas: lista.paraChamar, perdidos: lista.semS63 ? null : lista.perdidos, etapas: lista.etapas, hoje: lista.hoje })
  } catch (e) {
    console.error('Ativação: não foi possível montar o quadro de onde estão parados', e)
    return null
  }
}

async function Quadro({ corretora }: { corretora: Corretora }) {
  const quadro = await lerQuadro(corretora)
  if (!quadro) return null

  const frase = quadro.total === 0
    ? `Ninguém que migrou nos últimos ${DIAS_DO_QUADRO} dias está sem operar.`
    : `${clientes(quadro.total)} migraram nos últimos ${DIAS_DO_QUADRO} dias e ainda não operaram${quadro.maior ? `; a etapa com mais gente é ${quadro.maior.rotulo} (${fmtNum(quadro.maior.clientes)})` : ''}.`
  return (
    <RecolheNoCelular titulo={TITULO} resumo={frase} dica={DICA}>
      <Panel title={<span className="inline-flex items-center gap-1.5 max-md:hidden">{TITULO}<Dica texto={DICA} /></span>} subtitle={<span className="max-md:hidden">{frase}</span>}>
        <div className="tbl-wrap">
          {/* celular: cada etapa é um item, com quantos clientes à direita e a mediana embaixo */}
          <table className="tbl tbl-dense tbl-lista">
            <thead>
              <tr>
                <th>Etapa pendente</th>
                <th className="num">Clientes</th>
                <th className="num">Mediana de dias de espera</th>
              </tr>
            </thead>
            <tbody>
              {quadro.linhas.map(l => (
                <tr key={`${l.tipo}:${l.chave}`}>
                  <td className={cn('cel-titulo', l.tipo !== 'manual' && l.tipo !== 'giro' && 'muted')}>{l.rotulo}</td>
                  <td className={cn('num cel-valor font-medium', !l.clientes && 'subtle')} data-rotulo={l.clientes === 1 ? 'cliente' : 'clientes'}>{n0(l.clientes)}</td>
                  <td className={cn('num cel-sub', l.mediana == null && 'subtle vazio')} data-rotulo="mediana de">{l.mediana == null ? TRACO : dias(l.mediana)}</td>
                </tr>
              ))}
              <tr className="total">
                <td className="cel-titulo">Total</td>
                <td className="num cel-valor" data-rotulo={quadro.total === 1 ? 'cliente' : 'clientes'}>{fmtNum(quadro.total)}</td>
                <td className="num cel-sub vazio" />
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>
    </RecolheNoCelular>
  )
}
