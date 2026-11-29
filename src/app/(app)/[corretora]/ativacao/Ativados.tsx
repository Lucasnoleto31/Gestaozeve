// Ativação › Ativados: quem saiu da lista porque operou (Lucas, 23/11/2026: "Na prática, ativação é o
// primeiro giro do cliente, ou um giro depois de ele ter ficado parado o suficiente pra entrar na lista").
// Nada disso é gravado: sai dos lotes lançados, então desfazer uma importação tira a linha daqui.
// A frase, o resultado por responsável ("quantos ativou e com quantos contatos em média") e a tabela, com
// a comissão que o motor já tem para cada giro (só lida).
import { Panel } from '@/components/ui/Panel'
import { Dica } from '@/components/ui/Dica'
import { Resumo } from '@/components/gestao/Resumo'
import { TRACO, n0 } from '@/components/gestao/Celulas'
import { CAMPOS_ATIVADO, FILTRO_SEM, FILTRO_TODOS, SEM_RESPONSAVEL_PELA_ATIVACAO, filtrarAtivados, fraseAtivados, resumoPorPessoa, type LinhaAtivado, type NumerosDoResumo } from '@/lib/gestao/ativacao'
import { fmtMedia } from '@/lib/gestao/contatos'
import { mesCurto, type MesRef } from '@/lib/gestao/meses'
import type { Corretora } from '@/lib/corretoras'
import { compactar } from '@/lib/compacto'
import { fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'
import { TabelaAtivados } from './TabelaAtivados'
import { RespostaDoCliente } from './RespostaDoCliente'
import { OndeEstaoParados } from './OndeEstaoParados'
import { NAO_E_O_FUNIL } from './partes'

const DICA_ATIVADO = `Ativado é o cliente que operou pela primeira vez ou que voltou a operar depois de ficar parado o bastante para entrar na lista (o “Parou há X dias” de Parâmetros). A conta sai dos lotes lançados: se uma importação for desfeita, a linha some. ${NAO_E_O_FUNIL}`
const DICA_RESULTADO = 'O resultado é de quem era o responsável pela ativação no dia do giro, não de quem estava logado ao registrar o contato. A média conta todos os giros do grupo, inclusive os que não tiveram nenhum contato antes.'

const media = (n: NumerosDoResumo) => fmtMedia(n.mediaContatos) ?? TRACO

export function Ativados({ linhas, filtro, corretora, base, mes, hoje }: {
  linhas: LinhaAtivado[]   // os ativados do mês, de todos os responsáveis (o filtro é aplicado aqui)
  filtro: string           // responsável pela ativação: nome, "sem" ou "todos"
  corretora: Corretora
  base: string
  mes: MesRef              // o mês escolhido na página
  hoje: string
}) {
  const doFiltro = filtrarAtivados(linhas, filtro)
  const { pessoas, total } = resumoPorPessoa(doFiltro)
  const n = doFiltro.length
  const apoio = n > 0
    ? `Em média, ${media(total)} ${total.mediaContatos === 1 ? 'contato' : 'contatos'} até o giro. ${total.comEvento === 0 ? 'Nenhum' : fmtNum(total.comEvento)} com evento de comissão.`
    : null
  const vazio = filtro === FILTRO_TODOS
    ? `Nenhum ativado em ${mesCurto(mes)}. Quando um cliente da lista operar, ele aparece aqui sozinho; para ver outro mês, troque o mês no alto.`
    : `Nenhum ativado ${filtro === FILTRO_SEM ? SEM_RESPONSAVEL_PELA_ATIVACAO : `com ${filtro}`} em ${mesCurto(mes)}. Escolha “Todos” em Responsável pela ativação para ver o mês inteiro.`

  return (
    <>
      <Resumo frase={fraseAtivados({ linhas, filtro, corretora, mes, hoje })} apoio={apoio} />

      {n > 0 && (
        <Panel title={<span className="inline-flex items-center gap-1.5">Resultado por responsável pela ativação<Dica texto={DICA_RESULTADO} /></span>}>
          <div className="tbl-wrap">
            <table className="tbl tbl-dense tbl-lista">
              <thead>
                <tr>
                  <th>Responsável na data</th>
                  <th className="num">Ativados</th>
                  <th className="num">Contatos até o giro, em média</th>
                  <th className="num">Com evento de comissão</th>
                </tr>
              </thead>
              <tbody>
                {pessoas.map(p => (
                  <tr key={`${p.tipo}:${p.grupo}`}>
                    <td className={cn('cel-titulo', p.tipo !== 'nome' && 'muted')}>{p.grupo}</td>
                    <td className="num cel-valor font-medium" data-rotulo={p.ativados === 1 ? 'ativado' : 'ativados'}>{fmtNum(p.ativados)}</td>
                    <td className="num cel-sub" data-rotulo="média de" data-sufixo={p.mediaContatos === 1 ? 'contato' : 'contatos'}>{media(p)}</td>
                    <td className="num cel-sub" data-sufixo="com comissão"><span className="max-md:hidden">{n0(p.comEvento)}</span><span className="md:hidden">{fmtNum(p.comEvento)}</span></td>
                  </tr>
                ))}
                {pessoas.length > 1 && (
                  <tr className="total">
                    <td className="cel-titulo">Total</td>
                    <td className="num cel-valor" data-rotulo={total.ativados === 1 ? 'ativado' : 'ativados'}>{fmtNum(total.ativados)}</td>
                    <td className="num cel-sub" data-rotulo="média de" data-sufixo={total.mediaContatos === 1 ? 'contato' : 'contatos'}>{media(total)}</td>
                    <td className="num cel-sub" data-sufixo="com comissão"><span className="max-md:hidden">{n0(total.comEvento)}</span><span className="md:hidden">{fmtNum(total.comEvento)}</span></td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <Panel title={<span className="inline-flex items-center gap-1.5">{n === 1 ? '1 ativado' : `${fmtNum(n)} ativados`} em {mesCurto(mes)}<Dica texto={DICA_ATIVADO} /></span>}>
        <TabelaAtivados linhas={compactar(doFiltro, CAMPOS_ATIVADO)} base={base} vazio={vazio} />
      </Panel>
      <OndeEstaoParados corretora={corretora} />
      <RespostaDoCliente corretora={corretora} mes={mes} />
    </>
  )
}
