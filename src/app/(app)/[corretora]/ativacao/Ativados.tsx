// Ativação › Ativados: quem saiu da lista porque operou (Lucas, 23/11/2026: "Na prática, ativação é o
// primeiro giro do cliente, ou um giro depois de ele ter ficado parado o suficiente pra entrar na lista").
// Nada disso é gravado: sai dos lotes lançados, então desfazer uma importação tira a linha daqui.
// A frase, o resultado por responsável ("quantos ativou e com quantos contatos em média", e a mediana de dias até o
// giro) e a tabela, com a comissão que o motor já tem para cada giro (só lida); depois os blocos, cada um com o
// recorte no título: Por safra de migração (S71), Onde estão parados (S70) e Contatos do mês (S69).
import { Panel } from '@/components/ui/Panel'
import { Dica } from '@/components/ui/Dica'
import { Resumo } from '@/components/gestao/Resumo'
import { TRACO, n0 } from '@/components/gestao/Celulas'
import { CAMPOS_ATIVADO, FILTRO_SEM, FILTRO_TODOS, SEM_RESPONSAVEL_PELA_ATIVACAO, filtrarAtivados, fraseAtivados, resumoPorPessoa, type LinhaAtivado, type NumerosDoResumo } from '@/lib/gestao/ativacao'
import { fmtMedia } from '@/lib/gestao/contatos'
import { dicaDosDias, fraseDosDias, textoMediana, textoMedianaPorExtenso, type DiasDosAtivados } from '@/lib/gestao/diasAteOGiro'
import { mediana } from '@/lib/gestao/etapas'
import { mesCurto, somarMeses, type MesRef } from '@/lib/gestao/meses'
import type { Corretora } from '@/lib/corretoras'
import { compactar } from '@/lib/compacto'
import { fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'
import { TabelaAtivados } from './TabelaAtivados'
import { RespostaDoCliente } from './RespostaDoCliente'
import { OndeEstaoParados } from './OndeEstaoParados'
import { PorSafra } from './PorSafra'
import { NAO_E_O_FUNIL } from './partes'

const DICA_ATIVADO = `Ativado é o cliente que operou pela primeira vez ou que voltou a operar depois de ficar parado o bastante para entrar na lista (o “Parou há X dias” de Parâmetros). A conta sai dos lotes lançados: se uma importação for desfeita, a linha some. ${NAO_E_O_FUNIL}`
const DICA_RESULTADO = 'O resultado é de quem era o responsável pela ativação no dia do giro, não de quem estava logado ao registrar o contato. A média conta todos os giros do grupo, inclusive os que não tiveram nenhum contato antes. Dias até o giro: a mediana das primeiras operações que entram na conta (o “i” da coluna na lista diz quem fica fora), com quantas entre parênteses; traço com menos de 5.'

const media = (n: NumerosDoResumo) => fmtMedia(n.mediaContatos) ?? TRACO

// A célula da mediana de dias até o giro: "6 (12)" no computador; por extenso na linha de apoio do celular. Sem
// nenhuma primeira operação na conta, a célula some do celular (como as outras sem dado).
function CelulaDias({ n }: { n: NumerosDoResumo }) {
  return (
    <td className={cn('num cel-sub', !n.comDias && 'subtle vazio')}>
      <span className="max-md:hidden">{textoMediana(n.medianaDias, n.comDias)}</span>
      <span className="md:hidden">{textoMedianaPorExtenso(n.medianaDias, n.comDias)}</span>
    </td>
  )
}

export function Ativados({ linhas, filtro, corretora, base, mes, hoje, ateOGiro }: {
  linhas: LinhaAtivado[]   // os ativados do mês, de todos os responsáveis (o filtro é aplicado aqui)
  filtro: string           // responsável pela ativação: nome, "sem" ou "todos"
  corretora: Corretora
  base: string
  mes: MesRef              // o mês escolhido na página
  hoje: string
  ateOGiro: DiasDosAtivados   // os dias até o giro: o primeiro dia de lotes guardados e, com a S71, o mês anterior
}) {
  const doFiltro = filtrarAtivados(linhas, filtro)
  const { pessoas, total } = resumoPorPessoa(doFiltro)
  const n = doFiltro.length
  // a mediana do mês entra na frase; com a S71, comparada com a do mês anterior, no mesmo filtro de responsável
  const anterior = ateOGiro.anteriores ? mediana(filtrarAtivados(ateOGiro.anteriores, filtro).map(a => a.dias)) : null
  const frase = [fraseAtivados({ linhas, filtro, corretora, mes, hoje }), fraseDosDias({ mediana: total.medianaDias, anterior, mesAnterior: somarMeses(mes, -1) })]
    .filter(Boolean).join(' ')
  const apoio = n > 0
    ? `Em média, ${media(total)} ${total.mediaContatos === 1 ? 'contato' : 'contatos'} até o giro. ${total.comEvento === 0 ? 'Nenhum' : fmtNum(total.comEvento)} com evento de comissão.`
    : null
  const vazio = filtro === FILTRO_TODOS
    ? `Nenhum ativado em ${mesCurto(mes)}. Quando um cliente da lista operar, ele aparece aqui sozinho; para ver outro mês, troque o mês no alto.`
    : `Nenhum ativado ${filtro === FILTRO_SEM ? SEM_RESPONSAVEL_PELA_ATIVACAO : `com ${filtro}`} em ${mesCurto(mes)}. Escolha “Todos” em Responsável pela ativação para ver o mês inteiro.`

  return (
    <>
      <Resumo frase={frase} apoio={apoio} />

      {n > 0 && (
        <Panel title={<span className="inline-flex items-center gap-1.5">Resultado por responsável pela ativação<Dica texto={DICA_RESULTADO} /></span>}>
          <div className="tbl-wrap">
            {/* os cabeçalhos dos números podem quebrar em duas linhas: com a quinta coluna, em tablet em pé, em uma
                linha só a tabela passaria da largura da janela */}
            <table className="tbl tbl-dense tbl-lista">
              <thead>
                <tr>
                  <th>Responsável na data</th>
                  <th className="num">Ativados</th>
                  <th className="num whitespace-normal">Contatos até o giro, em média</th>
                  <th className="num whitespace-normal">Dias até o giro</th>
                  <th className="num whitespace-normal">Com evento de comissão</th>
                </tr>
              </thead>
              <tbody>
                {pessoas.map(p => (
                  <tr key={`${p.tipo}:${p.grupo}`}>
                    <td className={cn('cel-titulo', p.tipo !== 'nome' && 'muted')}>{p.grupo}</td>
                    <td className="num cel-valor font-medium" data-rotulo={p.ativados === 1 ? 'ativado' : 'ativados'}>{fmtNum(p.ativados)}</td>
                    <td className="num cel-sub" data-rotulo="média de" data-sufixo={p.mediaContatos === 1 ? 'contato' : 'contatos'}>{media(p)}</td>
                    <CelulaDias n={p} />
                    <td className="num cel-sub" data-sufixo="com comissão"><span className="max-md:hidden">{n0(p.comEvento)}</span><span className="md:hidden">{fmtNum(p.comEvento)}</span></td>
                  </tr>
                ))}
                {pessoas.length > 1 && (
                  <tr className="total">
                    <td className="cel-titulo">Total</td>
                    <td className="num cel-valor" data-rotulo={total.ativados === 1 ? 'ativado' : 'ativados'}>{fmtNum(total.ativados)}</td>
                    <td className="num cel-sub" data-rotulo="média de" data-sufixo={total.mediaContatos === 1 ? 'contato' : 'contatos'}>{media(total)}</td>
                    <CelulaDias n={total} />
                    <td className="num cel-sub" data-sufixo="com comissão"><span className="max-md:hidden">{n0(total.comEvento)}</span><span className="md:hidden">{fmtNum(total.comEvento)}</span></td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <Panel title={<span className="inline-flex items-center gap-1.5">{n === 1 ? '1 ativado' : `${fmtNum(n)} ativados`} em {mesCurto(mes)}<Dica texto={DICA_ATIVADO} /></span>}>
        <TabelaAtivados linhas={compactar(doFiltro, CAMPOS_ATIVADO)} base={base} vazio={vazio} dicaDias={dicaDosDias(ateOGiro)} />
      </Panel>
      <PorSafra corretora={corretora} />
      <OndeEstaoParados corretora={corretora} />
      <RespostaDoCliente corretora={corretora} mes={mes} />
    </>
  )
}
