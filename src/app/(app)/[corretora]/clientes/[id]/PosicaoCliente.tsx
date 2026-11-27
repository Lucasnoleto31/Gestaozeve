// Ficha › Carteira › a posição do cliente no BTG (S68): o saldo em conta do último dia (contra o anterior), o
// último patrimônio (da Base ou do PL Total), a composição por classe do último dia de Base e quanto cada classe pesa
// (o que o PL tem além das classes vira "Outros", e a tabela soma 100 %) e o gráfico dia a dia. Componente de
// servidor: recebe os valores já lidos e o último dia de Base da corretora.
import type { CSSProperties } from 'react'
import { CLASSES_DO_PL, ROTULO_CLASSE, diaMes, frasesDoCliente, graficoDaCarteira, posicaoDoCliente, type ValorDoDia } from '@/lib/gestao/carteira'
import { fmtPct } from '@/lib/format'
import { cn } from '@/lib/utils'
import { TRACO, r0 } from '@/components/gestao/Celulas'
import { GraficoSeries, type Serie } from '@/components/gestao/Graficos'

const SEM_POSICAO = 'A posição entra quando a Base BTG ou o Saldo em CC (D0) for importado em Importar, e aparece aqui pelas contas do BTG cadastradas na ficha.'

export function PosicaoCliente({ valores, diaDaBase }: { valores: ValorDoDia[] | null; diaDaBase: string | null }) {
  // null: a S68 ainda não rodou; vazio: nada importado ainda, ou o cliente sem conta do BTG na ficha
  const p = valores ? posicaoDoCliente(valores, diaDaBase) : null
  if (!p || (!p.saldo && !p.pl)) return <p className="text-dense text-fg-muted">{SEM_POSICAO}</p>
  const g = graficoDaCarteira(p.serie)
  const series: Serie[] = g ? [
    ...(g.saldo ? [{ key: 'saldo', nome: 'Saldo em conta', tipo: 'line' as const, formato: 'brl' as const, conectar: true }] : []),
    ...(g.pl ? [{ key: 'pl', nome: 'Patrimônio', tipo: 'line' as const, formato: 'brl' as const, conectar: true, eixo: g.saldo ? 'dir' as const : undefined }] : []),
  ] : []
  const c = p.composicao
  const temOutros = c?.classes.some(x => x.classe === 'outros') ?? false
  return (
    <div className="space-y-4">
      <div className="space-y-1 text-dense">
        {frasesDoCliente(p).map(f => <p key={f}>{f}</p>)}
      </div>
      {c && c.classes.length > 0 && (
        <div>
          <p className="mb-2 text-label text-fg-muted">Por classe, na Base de {diaMes(c.data)}.</p>
          <div className="tbl-wrap">
            {/* no celular cada classe vira um item: o nome e o percentual à esquerda, o valor à direita */}
            <table className="tbl tbl-dense tbl-lista" style={{ '--lista-direita': '8.5rem' } as CSSProperties}>
              <thead><tr><th>Classe</th><th className="num">% do patrimônio</th><th className="num">Valor</th></tr></thead>
              <tbody>
                {c.classes.map(x => (
                  <tr key={x.classe}>
                    <td className="cel-titulo">{ROTULO_CLASSE[x.classe]}</td>
                    <td className={cn('num cel-sub', x.pct == null && 'vazio')} data-sufixo="do patrimônio">{x.pct == null ? TRACO : fmtPct(x.pct, 1)}</td>
                    <td className="num cel-valor">{r0(x.valor)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="total">
                  <td className="cel-titulo">Patrimônio</td>
                  <td className={cn('num cel-sub', c.pl <= 0 && 'vazio')}>{c.pl > 0 ? fmtPct(100, 1) : TRACO}</td>
                  <td className="num cel-valor">{r0(c.pl)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {temOutros && <p className="mt-2 text-label text-fg-subtle">Outros: o que o PL da Base tem além das {CLASSES_DO_PL.length} classes que ela detalha.</p>}
        </div>
      )}
      {g && (
        <div>
          <p className="mb-2 text-label text-fg-muted">Dia a dia{g.saldo && g.pl ? ': o saldo em conta (escala da esquerda) e o patrimônio (escala da direita)' : ''}.</p>
          <GraficoSeries dados={g.dados} series={series} formato="brl" formatoDir="brl" altura={220} legenda={series.length > 1} />
        </div>
      )}
    </div>
  )
}
