// Ativação › Perdidos: quem foi tirado da lista porque ninguém precisa mais chamar (Lucas, 23/11/2026:
// "Perdido aqui quer dizer só 'ninguém precisa mais chamar'. Não muda o status da conta, não apaga o
// cliente e não mexe em receita nem comissão."). Só aparecem as marcas que ainda valem: quem operou depois
// de marcado já saiu daqui sozinho e está em Ativados. Sem mês escolhido, todas; com mês, as daquele mês.
import { Panel } from '@/components/ui/Panel'
import { Dica } from '@/components/ui/Dica'
import { Resumo } from '@/components/gestao/Resumo'
import { CAMPOS_PERDIDO, FILTRO_SEM, FILTRO_TODOS, SEM_RESPONSAVEL_PELA_ATIVACAO, filtrarPerdidos, frasePerdidos, type LinhaPerdido } from '@/lib/gestao/ativacao'
import { mesCurto, type MesRef } from '@/lib/gestao/meses'
import type { Corretora } from '@/lib/corretoras'
import { compactar } from '@/lib/compacto'
import { fmtNum } from '@/lib/format'
import { TabelaPerdidos } from './TabelaPerdidos'

const DICA_PERDIDO = 'Perdido aqui quer dizer só que ninguém precisa mais chamar: não muda o status da conta, não apaga o cliente e não mexe em receita nem comissão. A marca vale enquanto o cliente não operar. Se ele operar, sai daqui sozinho e conta como ativado; se depois parar de novo, volta para a lista numa rodada nova.'

export function Perdidos({ linhas, filtro, mes, corretora, base, hoje, semMarcar }: {
  linhas: LinhaPerdido[]   // as marcas que ainda valem, de todos os meses e responsáveis (os filtros são aplicados aqui)
  filtro: string           // responsável pela ativação de quando foi marcado: nome, "sem" ou "todos"
  mes: MesRef | null       // o mês escolhido no endereço; null = todos
  corretora: Corretora
  base: string
  hoje: string
  semMarcar: boolean       // a S63 ainda não rodou: o botão "Perdido" não existe
}) {
  const doFiltro = filtrarPerdidos(linhas, filtro, mes)
  const n = doFiltro.length
  const deQuem = filtro === FILTRO_TODOS ? '' : filtro === FILTRO_SEM ? ` ${SEM_RESPONSAVEL_PELA_ATIVACAO}` : ` de ${filtro}`
  const vazio = mes
    ? `Nenhum cliente${deQuem} marcado como perdido em ${mesCurto(mes)}. Escolha “Todos os meses” no alto para ver as outras marcas.`
    : deQuem
      ? `Nenhum cliente${deQuem} marcado como perdido. Escolha “Todos” em Responsável pela ativação para ver os outros.`
      : semMarcar
        ? 'Nenhum cliente marcado como perdido.'
        : 'Nenhum cliente marcado como perdido. Para tirar alguém da lista, use o botão “Perdido” na aba Para chamar.'

  return (
    <>
      <Resumo frase={frasePerdidos({ linhas, filtro, corretora, mes, hoje })} apoio={n > 0 ? 'Quem operar sai daqui sozinho e conta como ativado.' : null} />
      <Panel title={<span className="inline-flex items-center gap-1.5">{n === 1 ? 'Marcado como perdido' : 'Marcados como perdidos'}<span className="text-dense font-normal tabular-nums text-fg-muted">{fmtNum(n)}</span><Dica texto={DICA_PERDIDO} /></span>}>
        <TabelaPerdidos linhas={compactar(doFiltro, CAMPOS_PERDIDO)} corretora={corretora} base={base} hoje={hoje} vazio={vazio} />
      </Panel>
    </>
  )
}
