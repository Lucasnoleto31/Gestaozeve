// Peças que as três abas da Ativação repetem: a célula da situação, os contatos por extenso (no celular a
// lista não tem cabeçalho de coluna) e o "mostrar mais" do fim da lista. Sem estado: servem ao servidor e
// ao navegador.
import type { ReactNode } from 'react'
import { situacaoDaLinha, textoContatos, type LinhaParaChamar } from '@/lib/gestao/ativacao'
import { fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'

// "cuide de paginação": a lista vai inteira para o navegador e aparece de 50 em 50
export const PASSO = 50

// O aviso que acompanha todo "ativados" desta página (o cartão de Para chamar e a aba). O Funil › Calendário
// tem um cartão com o mesmo nome ("Ativados em nov/26") e Comissões tem ativação e reativação, com regra
// mais estreita: lá a volta só conta depois de meses sem operar; aqui bastam os dias do "Parou há X dias".
// Os números não batem, e a tela diz isso em vez de deixar a pessoa achar que um deles está errado. O prazo
// de lá é o da regra de comissão (cada regra pode ter o seu): o texto dá o 4 como padrão, não como fixo.
export const NAO_E_O_FUNIL = 'Não é o número do Funil nem o de Comissões: lá, a volta só conta como reativação depois dos meses sem operar da regra de comissão (4, no padrão).'

// Coluna Situação de "Para chamar" e de Perdidos: "Nunca operou" com há quantos dias a conta migrou, ou
// "Parou há X dias" com a data do último giro. No celular entra na linha de apoio: quem nunca operou leva
// junto o tempo desde a migração (é o que diz há quanto ele espera); em quem parou, a data do giro repetiria
// os dias e fica na ficha.
// `tablet` = uma linha a mais que só aparece em tablet em pé (768 a 1023 px), para o que a tabela tira da
// vista nessa largura continuar em algum lugar da linha (na aba Perdidos, os contatos).
// `etapa` (S70, só Para chamar) = a etapa de entrada, numa linha a mais de 768 a 1279 px (de 1280 px em diante
// ela tem coluna própria; no celular, a célula dela entra na linha de apoio). A linha não alarga a coluna: tem
// largura zero e ocupa a que as outras linhas já dão (quebra em duas quando não cabe).
export function CelulaSituacao({ linha, hoje, tablet, etapa, className }: { linha: Pick<LinhaParaChamar, 'tipo' | 'data_migracao' | 'ultimo_giro' | 'dias_sem_giro'>; hoje: string; tablet?: string; etapa?: ReactNode; className?: string }) {
  const s = situacaoDaLinha(linha, hoje)
  return (
    <td className={cn('cel-sub whitespace-nowrap', className)}>
      <span className="font-medium text-fg">{s.texto}</span>
      {s.apoio && (
        <span className={cn('block text-micro text-fg-muted', linha.tipo === 'nunca' ? 'max-md:inline max-md:text-label' : 'max-md:hidden')}>
          <span className="md:hidden">, </span>{s.apoio}
        </span>
      )}
      {tablet && <span className="hidden text-micro text-fg-muted md:max-lg:block">{tablet}</span>}
      {etapa && <span className="hidden w-0 min-w-full whitespace-normal text-micro text-fg-muted md:block xl:hidden" data-etapa>{etapa}</span>}
    </td>
  )
}

// "3 contatos · último 20/11", "1 contato · hoje" ou "nenhum contato": o texto da coluna Contatos com a
// palavra junto, para a linha de apoio do celular
export function contatosPorExtenso(l: Pick<LinhaParaChamar, 'contatos' | 'ultimoContato'>, hoje: string): string {
  const texto = textoContatos(l, hoje)
  if (!l.contatos || !texto.includes(' · ')) return 'nenhum contato'
  return texto.replace(' · ', l.contatos === 1 ? ' contato · ' : ' contatos · ')
}

// Um grupo da lista de hoje (Chamar hoje, Já chamados, Para decidir): o nome, quantos clientes e o que ele
// quer dizer. Um toque mostra só o grupo; outro toque no mesmo volta a lista inteira; o escolhido fica na
// tinta. É o desenho dos cartões que filtram a tela Clientes: no celular vira uma etiqueta (nome e número)
// numa fileira que rola de lado. O nome não repete o de nenhum botão da linha ("Registrar contato",
// "Perdido"): a rotina automática acha os botões pelo texto.
// `dica` = a regra do grupo, que aparece ao passar o mouse (o cartão é um botão e não comporta o "i" dos
// outros cartões; a mesma regra está na linha que abre o grupo e no "i" do título da lista).
export function CartaoDoGrupo({ rotulo, n, nota, dica, ativo, onClick }: { rotulo: string; n: number; nota: string; dica?: string; ativo: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={ativo} onClick={onClick} title={dica} aria-label={`${rotulo}: ${fmtNum(n)} ${n === 1 ? 'cliente' : 'clientes'}, ${nota}`}
      className={cn('kpi min-w-0 cursor-pointer px-5 py-4 text-left transition-colors', ativo ? 'bg-fg' : 'hover:bg-surface-2')}>
      <span className={cn('label block', ativo && 'text-bg/70')}>{rotulo}</span>
      <span className={cn('mt-1.5 block truncate text-kpi font-bold tracking-tight tabular-nums', ativo ? 'text-bg' : 'text-fg')}>{fmtNum(n)}</span>
      <span className={cn('mt-1.5 hidden text-micro md:block', ativo ? 'text-bg/70' : 'text-fg-muted')}>{nota}</span>
    </button>
  )
}

// O fim da lista. No celular é um botão largo: a lista corre com a página e termina aqui (DESIGN.md §8.7).
export function BotaoMostrarMais({ restantes, onClick }: { restantes: number; onClick: () => void }) {
  if (restantes <= 0) return null
  return (
    <div className="py-2 text-center max-md:pt-3">
      <button type="button" onClick={onClick}
        className="link text-label max-md:flex max-md:min-h-11 max-md:w-full max-md:items-center max-md:justify-center max-md:rounded-md max-md:border max-md:border-line-strong max-md:text-dense! max-md:no-underline!">
        mostrar mais ({fmtNum(restantes)} restantes)
      </button>
    </div>
  )
}
