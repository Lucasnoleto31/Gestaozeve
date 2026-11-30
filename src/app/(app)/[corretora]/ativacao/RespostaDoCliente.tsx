// Ativação › Ativados: "Contatos do mês: resposta do cliente" (S69). O campo Resultado do contato (Lucas,
// 29/11/2026: "um campo opcional 'Resultado' com lista fechada") lido de volta: de todos os contatos com
// cliente do mês na corretora, quantos tiveram cada resultado, por quem era o responsável pela ativação do
// cliente no dia do contato. Entram todos os contatos do mês, de qualquer responsável: o quadro não segue o
// filtro da aba (as colunas já são as pessoas).
// O bloco lê o que precisa sozinho e chega depois do resto da aba (Suspense): nem a frase nem a lista de
// ativados esperam por ele. Sem a S69 não aparece; se a leitura falhar, também não, e o erro vai para o log
// do servidor (a aba não cai por causa dele). No celular fica recolhido atrás do título (DESIGN.md §8.7).
import { Suspense } from 'react'
import { Panel } from '@/components/ui/Panel'
import { Dica } from '@/components/ui/Dica'
import { RecolheNoCelular } from '@/components/ui/RecolheNoCelular'
import { LinhaVazia, n0 } from '@/components/gestao/Celulas'
import { respostasDoMes } from '@/lib/gestao/consultasResposta'
import type { QuadroDeRespostas } from '@/lib/gestao/respostaDoCliente'
import { mesCurto, type MesRef } from '@/lib/gestao/meses'
import type { Corretora } from '@/lib/corretoras'
import { fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'

// o recorte no título, como nos outros blocos da aba ("últimos 12 meses", "hoje"): aqui, o mês escolhido
const titulo = (mes: MesRef) => `Contatos de ${mesCurto(mes)}: resposta do cliente`
const DICA = 'Todos os contatos com cliente desta corretora feitos no mês, um por registro (o mesmo cliente pode contar mais de uma vez). A linha é o resultado informado no contato; “Não informado” é o contato sem resultado, como o que entra com um clique. A coluna é quem era o responsável pela ativação do cliente no dia do contato, não quem registrou.'
const contatos = (n: number) => (n === 1 ? 'contato' : 'contatos')

export function RespostaDoCliente({ corretora, mes }: { corretora: Corretora; mes: MesRef }) {
  return <Suspense fallback={null}><Quadro corretora={corretora} mes={mes} /></Suspense>
}

// A leitura que não derruba a aba: se falhar, o quadro só não aparece
async function lerQuadro(corretora: Corretora, mes: MesRef): Promise<QuadroDeRespostas | null> {
  try {
    return await respostasDoMes(corretora, mes)
  } catch (e) {
    console.error('Ativação: não foi possível ler as respostas dos contatos do mês', e)
    return null
  }
}

async function Quadro({ corretora, mes }: { corretora: Corretora; mes: MesRef }) {
  const quadro = await lerQuadro(corretora, mes)
  if (!quadro) return null

  const frase = quadro.total === 0
    ? `Nenhum contato com cliente em ${mesCurto(mes)}.`
    : `${fmtNum(quadro.informados)} de ${fmtNum(quadro.total)} ${contatos(quadro.total)} de ${mesCurto(mes)} com resultado informado.`
  return (
    <RecolheNoCelular titulo={titulo(mes)} resumo={frase} dica={DICA}>
      <Panel title={<span className="inline-flex items-center gap-1.5 max-md:hidden">{titulo(mes)}<Dica texto={DICA} /></span>} subtitle={<span className="max-md:hidden">{frase}</span>}>
        <div className="tbl-wrap">
          {/* celular: cada resultado é um item, com o total à direita e, embaixo, quantos são de cada responsável */}
          <table className="tbl tbl-dense tbl-lista">
            <thead>
              <tr>
                <th>Resultado</th>
                {/* o nome da coluna pode quebrar em duas linhas ("sem responsável"): com cinco colunas em tablet
                    em pé, em uma linha só a tabela passaria da largura da janela */}
                {quadro.colunas.map(c => <th key={c.chave} className="num whitespace-normal">{c.nome}</th>)}
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {quadro.total === 0 && <LinhaVazia colunas={quadro.colunas.length + 2}>Quando houver contato registrado no mês, as respostas aparecem aqui.</LinhaVazia>}
              {quadro.total > 0 && quadro.linhas.map(l => (
                <tr key={l.codigo ?? 'nao-informado'}>
                  <td className={cn('cel-titulo', l.codigo == null && 'muted')}>{l.rotulo}</td>
                  {l.porColuna.map((v, i) => (
                    <td key={quadro.colunas[i].chave} className={cn('num cel-sub', !v && 'subtle vazio')} data-rotulo={quadro.colunas[i].nome}>{n0(v)}</td>
                  ))}
                  <td className="num cel-valor font-medium" data-rotulo={contatos(l.total)}>{n0(l.total)}</td>
                </tr>
              ))}
              {quadro.total > 0 && (
                <tr className="total">
                  <td className="cel-titulo">Total</td>
                  {quadro.colunas.map(c => <td key={c.chave} className="num cel-sub" data-rotulo={c.nome}>{fmtNum(c.total)}</td>)}
                  <td className="num cel-valor" data-rotulo={contatos(quadro.total)}>{fmtNum(quadro.total)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </RecolheNoCelular>
  )
}
