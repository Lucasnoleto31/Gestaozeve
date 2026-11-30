// Ativação › Ativados: "Por safra de migração · últimos 12 meses" (S71). Lucas, 29/11/2026: o bloco "Por safra de
// migração" com 12 meses: de quem migrou em cada mês, quantos já giraram, quantos em até 7 e em até 30 dias, a
// mediana dos dias até o primeiro giro e quantos ainda não giraram. "Migrados" é o número das "Novas migrações" do
// Painel para o mês. A conta está em diasAteOGiro.ts (quadroDaSafra); a leitura, em consultasPrimeirosGiros.ts.
// É a foto de hoje, de todos os responsáveis: não segue o mês nem o filtro da aba. Chega depois do resto da aba
// (Suspense) e lê a mesma S71 que a aba já leu (guardada por requisição). Sem a S71 não aparece; se a leitura falhar,
// também não, e o erro vai para o log do servidor. No celular fica recolhido atrás do título (DESIGN.md §8.7).
import { Suspense } from 'react'
import { Panel } from '@/components/ui/Panel'
import { Dica } from '@/components/ui/Dica'
import { RecolheNoCelular } from '@/components/ui/RecolheNoCelular'
import { LinhaVazia, n0 } from '@/components/gestao/Celulas'
import { safrasDeMigracao } from '@/lib/gestao/consultasPrimeirosGiros'
import {
  MESES_DA_SAFRA, foraDaSafra, fraseDaSafra, textoForaDaSafra, textoMediana, textoMedianaPorExtenso,
  type NumerosDaSafra, type QuadroDaSafra,
} from '@/lib/gestao/diasAteOGiro'
import { MINIMO_PARA_MEDIANA } from '@/lib/gestao/etapas'
import { mesCurto } from '@/lib/gestao/meses'
import type { Corretora } from '@/lib/corretoras'
import { fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'

const TITULO = `Por safra de migração · últimos ${MESES_DA_SAFRA} meses`
// sem a palavra da marca da aba Para chamar: o texto do "i" também é o nome do botão dele
const DICA = `Cada linha é o mês em que a conta migrou, a partir do primeiro mês de lotes guardados. Migrados é o mesmo número de Novas migrações do Painel. Os dias contam da migração ao primeiro giro, em dias corridos; a mediana é dos que já giraram, com quantos entre parênteses, e aparece com ${MINIMO_PARA_MEDIANA} ou mais. Fora da conta: quem já operava antes de a conta migrar e quem migrou antes do primeiro dia de lotes guardados; eles contam só em Migrados. Parcial: o mês em que ainda há quem não completou 30 dias de migrado. Todos os responsáveis.`

export function PorSafra({ corretora }: { corretora: Corretora }) {
  return <Suspense fallback={null}><Quadro corretora={corretora} /></Suspense>
}

// A leitura que não derruba a aba: sem a S71, ou se falhar, o quadro só não aparece
async function lerQuadro(corretora: Corretora): Promise<QuadroDaSafra | null> {
  try {
    return await safrasDeMigracao(corretora)
  } catch (e) {
    console.error('Ativação: não foi possível montar o quadro por safra de migração', e)
    return null
  }
}

// As células de números de uma linha (a safra ou o total). Zero vira traço no computador e some da linha de apoio do celular.
function Numeros({ n }: { n: NumerosDaSafra }) {
  const sub = (v: number) => cn('num cel-sub', !v && 'subtle vazio')
  return (
    <>
      <td className={cn('num cel-valor font-medium', !n.migrados && 'subtle')} data-rotulo={n.migrados === 1 ? 'migrado' : 'migrados'}>{n0(n.migrados)}</td>
      <td className={sub(n.jaGiraram)} data-sufixo={n.jaGiraram === 1 ? 'já girou' : 'já giraram'}>{n0(n.jaGiraram)}</td>
      <td className={sub(n.ate7)} data-sufixo="em até 7 dias">{n0(n.ate7)}</td>
      <td className={sub(n.ate30)} data-sufixo="em até 30 dias">{n0(n.ate30)}</td>
      <td className={sub(n.jaGiraram)}>
        <span className="max-md:hidden">{textoMediana(n.mediana, n.jaGiraram)}</span>
        <span className="md:hidden">{textoMedianaPorExtenso(n.mediana, n.jaGiraram)}</span>
      </td>
      <td className={sub(n.semGiro)} data-sufixo="ainda sem giro">{n0(n.semGiro)}</td>
    </>
  )
}

async function Quadro({ corretora }: { corretora: Corretora }) {
  const quadro = await lerQuadro(corretora)
  if (!quadro) return null

  const frase = fraseDaSafra(quadro)
  return (
    <RecolheNoCelular titulo={TITULO} resumo={frase} dica={DICA}>
      <Panel title={<span className="inline-flex items-center gap-1.5 max-md:hidden">{TITULO}<Dica texto={DICA} /></span>} subtitle={<span className="max-md:hidden">{frase}</span>}>
        <div className="tbl-wrap">
          {/* celular: cada safra é um item, com os migrados à direita e o resto na linha de apoio. Os nomes das
              colunas podem quebrar em duas linhas: com sete colunas, em tablet em pé, em uma linha só a tabela
              passaria da largura da janela */}
          <table className="tbl tbl-dense tbl-lista">
            <thead>
              <tr>
                <th>Safra</th>
                <th className="num whitespace-normal">Migrados</th>
                <th className="num whitespace-normal">Já giraram</th>
                <th className="num whitespace-normal">Em até 7 dias</th>
                <th className="num whitespace-normal">Em até 30 dias</th>
                <th className="num whitespace-normal">Mediana de dias</th>
                <th className="num whitespace-normal">Ainda sem giro</th>
              </tr>
            </thead>
            <tbody>
              {quadro.total.migrados === 0 && <LinhaVazia colunas={7}>Quando uma conta migrar, a safra dela aparece aqui.</LinhaVazia>}
              {quadro.total.migrados > 0 && quadro.linhas.map(l => {
                const fora = foraDaSafra(l)
                return (
                  <tr key={l.mes}>
                    <td className="cel-titulo whitespace-nowrap">
                      <span className="font-medium">{mesCurto(l.mes)}</span>
                      {l.parcial && <span className="font-normal text-fg-muted"> · parcial</span>}
                      {fora > 0 && (
                        <span className="flex items-center gap-1 text-micro font-normal text-fg-muted">
                          fora da conta ({fmtNum(fora)})<Dica texto={textoForaDaSafra(l, quadro.inicioDosLotes)} />
                        </span>
                      )}
                    </td>
                    <Numeros n={l} />
                  </tr>
                )
              })}
              {quadro.total.migrados > 0 && quadro.linhas.length > 1 && (
                <tr className="total">
                  <td className="cel-titulo">Total</td>
                  <Numeros n={quadro.total} />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </RecolheNoCelular>
  )
}
