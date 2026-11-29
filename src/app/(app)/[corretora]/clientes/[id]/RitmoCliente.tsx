// Ficha do cliente: o ritmo de giro em 30 e 90 dias (lotes por dia útil e dias com giro). Pedido do Lucas de
// 29/11/2026. No computador fica no bloco "Agora", em todas as abas; no celular, na aba Giro, em cima do gráfico
// dos 90 dias (o alto da ficha já ocupa a primeira tela). É só informação: o risco e o nível do cliente não saem
// daqui. As contas estão em fichaGiro.ts e a leitura em consultasFichaGiro.ts (tolerante: sem ela, nada aparece).
import Link from 'next/link'
import type { Corretora } from '@/lib/corretoras'
import { giroDaFicha } from '@/lib/gestao/consultasFichaGiro'
import { MINIMO_DE_DIAS_UTEIS, ritmoDoCliente, type JanelaDoRitmo, type RitmoDoCliente } from '@/lib/gestao/fichaGiro'
import type { MesRef } from '@/lib/gestao/meses'
import { fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Dica } from '@/components/ui/Dica'
import { TRACO, dataCurta } from '@/components/gestao/Celulas'

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
// abaixo de 10 lotes por dia, uma casa decimal (0,4 não vira 0)
const lotesPorDia = (v: number) => (v >= 10 ? fmtNum(Math.round(v)) : v.toLocaleString('pt-BR', { maximumFractionDigits: 1 }))
// cliente novo: o nome da janela é o aviso de que ela começa na migração
const rotuloDaJanela = (j: JanelaDoRitmo) => (j.desdeMigracao ? `Desde a migração (${ddmm(j.inicio)})` : `${j.dias} dias`)
const comoSeConta = (ritmo: RitmoDoCliente) =>
  `Lotes operados divididos pelos dias úteis da janela (segunda a sexta; feriado conta), até o último dia lançado, ${dataCurta(ritmo.janelas[0]?.fim)}. `
  + (ritmo.janelas.some(j => j.desdeMigracao) ? 'Cliente novo: a janela começa no dia da migração. ' : '')
  + `Dia com giro é o dia com lançamento do cliente. Com menos de ${MINIMO_DE_DIAS_UTEIS} dias úteis a média não aparece. `
  + 'É só informação: não muda o risco nem o nível.'

// As células do ritmo, no desenho do atendimento do "Agora" (nome, valor e uma linha de apoio). São filhas diretas
// de um <dl>, uma por janela. `hrefGrafico` põe na última o caminho para o gráfico dos 90 dias (aba Giro).
export function CelulasDoRitmo({ ritmo, hrefGrafico, className }: { ritmo: RitmoDoCliente; hrefGrafico?: string; className?: string }) {
  return (
    <>
      {ritmo.janelas.map((j, i) => (
        <div key={j.dias} className={cn('min-w-0', className)}>
          <dt className="label">{rotuloDaJanela(j)}{i === 0 && <Dica className="ml-1" texto={comoSeConta(ritmo)} />}</dt>
          <dd className={cn('mt-1 font-semibold tabular-nums', j.porDiaUtil == null && 'text-fg-subtle')}>
            {j.porDiaUtil == null ? TRACO : <>{lotesPorDia(j.porDiaUtil)} <span className="font-normal text-fg-muted">lotes por dia útil</span></>}
          </dd>
          <p className="text-micro text-fg-muted">{fmtNum(j.diasComGiro)} de {fmtNum(j.diasUteis)} dias com giro</p>
          {/* numa linha própria, para a frase de cima não quebrar no meio quando a coluna é estreita */}
          {hrefGrafico && i === ritmo.janelas.length - 1 && (
            <p className="text-micro text-fg-muted"><Link href={hrefGrafico} className="hover:text-fg hover:underline">ver o gráfico</Link></p>
          )}
        </div>
      ))}
    </>
  )
}

// No bloco "Agora" da ficha, dentro da grade do atendimento. Só no computador: no celular as mesmas células ficam
// na aba Giro. `extrato` = o extrato que a ficha já leu (sem lançamento nele, nem vai ao banco).
export async function RitmoNoAgora({ corretora, clienteId, mesRef, extrato, migracao, hrefGrafico }: {
  corretora: Corretora
  clienteId: string
  mesRef: MesRef
  extrato: { data: string }[]
  migracao: string | null
  hrefGrafico: string
}) {
  const recente = await giroDaFicha(corretora, clienteId, mesRef, extrato)
  if (!recente) return null
  const ritmo = ritmoDoCliente(recente.lotes, recente.ultimoDia, migracao)
  if (ritmo.janelas.length === 0) return null
  return <CelulasDoRitmo ritmo={ritmo} hrefGrafico={hrefGrafico} className="max-md:hidden" />
}
