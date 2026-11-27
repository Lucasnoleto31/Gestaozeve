import { notFound, redirect } from 'next/navigation'
import { CORRETORA_SLUG, corretoraDoSlug } from '@/lib/corretoras'
import { FILTRO_TODOS, hrefAtivacao } from '@/lib/gestao/ativacao'

// O endereço antigo de Oportunidades (que em nov/26 virou a aba Distribuir da Minha fila, e a Minha fila saiu
// em 27/11/2026) leva à Ativação da corretora, a lista de quem chamar, em todos os responsáveis. Os grupos
// que a Ativação tem viram o filtro de situação: ?aba=ativar → quem nunca operou, ?aba=reativar → quem
// parou. Os outros (em risco, em abertura) abrem a lista inteira.
const SITUACAO = { ativar: 'nunca', reativar: 'parou' } as const

export default async function OportunidadesPage({ params, searchParams }: { params: Promise<{ corretora: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const corretora = corretoraDoSlug((await params).corretora)
  if (!corretora) notFound()
  const aba = (await searchParams).aba
  const situacao = aba === 'ativar' || aba === 'reativar' ? SITUACAO[aba] : null
  redirect(hrefAtivacao(`/${CORRETORA_SLUG[corretora]}`, { ativacao: FILTRO_TODOS, situacao }))
}
