export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import { getProfile } from '@/lib/auth/getProfile'
import { CORRETORA_LABEL, corretorasDoPerfil, isCorretora } from '@/lib/corretoras'
import { janelaMeses, mesAtual, mesCurto, mesLongo, parseMes } from '@/lib/gestao/meses'
import { PageBody, PageHeader } from '@/components/ui/PageHeader'
import { MesPicker, SegParam } from '@/components/gestao/Filtros'
import { Abas } from '@/components/gestao/Abas'
import { AbaMes } from './AbaMes'
import { AbaCalendario } from './AbaCalendario'
import { pregoesParado } from '@/lib/gestao/calendario'
import { AbaEquipe } from './AbaEquipe'
import { AbaOrigens } from './AbaOrigens'
import { AbaHistorico } from './AbaHistorico'
import type { PeriodoFunil } from './comum'

const ABAS = [
  { valor: 'mes', label: 'Mês' },
  { valor: 'calendario', label: 'Calendário' },
  { valor: 'equipe', label: 'Equipe' },
  { valor: 'origens', label: 'Origens' },
  { valor: 'historico', label: 'Histórico' },
]

// O Funil em cinco abas, uma pergunta por aba: Mês (o que fechou e onde estão os leads do mês),
// Calendário (o mês dia a dia: ganhos, perdidos, clientes ativados e clientes que pararam de girar, com o
// ranking de quem mais ganhou), Equipe (quem fez o quê),
// Origens (de onde vêm e quanto rendem) e Histórico (12 meses). Cada aba carrega só as consultas dela.
// Vocabulário do escritório: tombou = abriu a conta; ativado = 1ª operação.
// O Calendário pode ser de uma corretora só (?corretora=, escolhida no seletor do topo; seletorCorretora.ts).
export default async function FunilPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const profile = await getProfile()
  if (!profile || (profile.role !== 'admin' && profile.role !== 'vendedor')) redirect('/dashboard')
  const sp = await searchParams
  const q = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : '')
  const mesRef = parseMes(q('mes')) ?? mesAtual()
  const aba = ABAS.some(a => a.valor === q('aba')) ? q('aba') : 'mes'
  // a corretora do Calendário: só uma que a pessoa vê; qualquer outro valor vale "Todas"
  const pedida = q('corretora').toUpperCase()
  const corretora = aba === 'calendario' && isCorretora(pedida) && corretorasDoPerfil(profile).includes(pedida) ? pedida : null
  const naCorretora = corretora ? (corretora === 'BTG' ? ' no BTG' : ` na ${CORRETORA_LABEL[corretora]}`) : ''
  // Equipe olha o mês por padrão; Origens precisa de volume para comparar: 12 meses por padrão
  const periodoPadrao: PeriodoFunil = aba === 'origens' ? '12m' : 'mes'
  const periodo: PeriodoFunil = q('periodo') === '12m' ? '12m' : q('periodo') === 'mes' ? 'mes' : periodoPadrao
  const comPeriodo = aba === 'equipe' || aba === 'origens'
  const meses = janelaMeses(mesRef, 12)
  const descricao: Record<string, string> = {
    mes: `O que fechou em ${mesLongo(mesRef)} e onde estão hoje os leads que entraram nele.`,
    calendario: corretora
      ? `${mesLongo(mesRef)} dia a dia${naCorretora}: leads ganhos, clientes ativados e clientes que pararam de girar.`
      : `${mesLongo(mesRef)} dia a dia: leads ganhos e perdidos, clientes ativados e clientes que pararam de girar.`,
    equipe: 'Quem fez o quê: leads por responsável, contatos com leads e clientes e a campanha de ativação.',
    origens: 'De onde vêm os leads e quanto cada origem rendeu em contas abertas, operações e receita.',
    historico: `Os 12 meses de ${mesCurto(meses[0])} a ${mesCurto(mesRef)}: resultado de cada mês e o destino dos leads de cada mês de entrada.`,
  }

  return (
    <>
      {/* No celular (DESIGN.md §8.2) o PageHeader põe as abas antes da linha de mexer (mês e período). O mês
          fica sempre no mesmo lugar ao trocar de aba; o período, quando existe, vem depois dele (os dois não
          cabem lado a lado em 390 px). */}
      <PageHeader eyebrow={corretora ? `Leads · ${CORRETORA_LABEL[corretora]}` : 'Leads · todas as corretoras'} title="Funil" description={descricao[aba]}
        actions={<>
          {comPeriodo && <SegParam param="periodo" valor={periodo} opcoes={[{ valor: 'mes', label: 'Só o mês' }, { valor: '12m', label: '12 meses' }]} />}
          <MesPicker valor={mesRef} label="Mês" className="max-md:order-first" />
        </>}>
        <Abas caminho="/funil" query={{ mes: q('mes') ? mesRef.slice(0, 7) : null }} valor={aba} opcoes={ABAS} padrao="mes" rotulo="Seções do funil" />
      </PageHeader>
      {/* coluna flexível só no celular: deixa cada aba levar para o fim (order) o bloco que ali fica recolhido */}
      <PageBody className="max-md:flex max-md:flex-col">
        {aba === 'mes' && <AbaMes mesRef={mesRef} corretoras={corretorasDoPerfil(profile)} />}
        {aba === 'calendario' && <AbaCalendario mesRef={mesRef} corretoras={corretorasDoPerfil(profile)} corretora={corretora} minimo={pregoesParado(q('parado'))} />}
        {aba === 'equipe' && <AbaEquipe mesRef={mesRef} periodo={periodo} />}
        {aba === 'origens' && <AbaOrigens mesRef={mesRef} periodo={periodo} />}
        {aba === 'historico' && <AbaHistorico mesRef={mesRef} />}
      </PageBody>
    </>
  )
}
