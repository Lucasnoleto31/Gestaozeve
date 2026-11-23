// Peças que as três abas da Ativação repetem: a célula da situação, os contatos por extenso (no celular a
// lista não tem cabeçalho de coluna) e o "mostrar mais" do fim da lista. Sem estado: servem ao servidor e
// ao navegador.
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
export function CelulaSituacao({ linha, hoje, tablet }: { linha: Pick<LinhaParaChamar, 'tipo' | 'data_migracao' | 'ultimo_giro' | 'dias_sem_giro'>; hoje: string; tablet?: string }) {
  const s = situacaoDaLinha(linha, hoje)
  return (
    <td className="cel-sub whitespace-nowrap">
      <span className="font-medium text-fg">{s.texto}</span>
      {s.apoio && (
        <span className={cn('block text-micro text-fg-muted', linha.tipo === 'nunca' ? 'max-md:inline max-md:text-label' : 'max-md:hidden')}>
          <span className="md:hidden">, </span>{s.apoio}
        </span>
      )}
      {tablet && <span className="hidden text-micro text-fg-muted md:max-lg:block">{tablet}</span>}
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
