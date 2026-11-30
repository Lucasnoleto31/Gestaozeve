// Ficha do cliente: o ritmo de giro em 30 e 90 dias (lotes por dia útil e dias com giro). Pedido do Lucas de
// 29/11/2026. No computador fica no bloco "Agora", em todas as abas; no celular, na aba Giro, em cima do gráfico
// dos 90 dias (o alto da ficha já ocupa a primeira tela). É só informação: o risco e o nível do cliente não saem
// daqui. As contas estão em fichaGiro.ts e a leitura em consultasFichaGiro.ts (tolerante: sem ela, nada aparece).
// Previsão (Lucas, 30/11/2026: "não tem a previsão que ele pode gerar em dezembro de acordo com a média dele"): ao
// lado das células do ritmo, a receita e os lotes do mês seguinte a hoje no ritmo de cada janela (previsaoDoMes). O
// Bovespa da Genial vem de consultasAcoesDaFicha.ts; sem essa leitura a previsão não aparece.
import Link from 'next/link'
import type { Corretora } from '@/lib/corretoras'
import { giroDaFicha, type GiroRecente } from '@/lib/gestao/consultasFichaGiro'
import { bovespaDaPrevisao } from '@/lib/gestao/consultasAcoesDaFicha'
import {
  MINIMO_DE_DIAS_UTEIS, previsaoDoMes, ritmoDoCliente,
  type BovespaDaPrevisao, type JanelaDoRitmo, type PrevisaoDaJanela, type PrevisaoDoMes, type RitmoDoCliente,
} from '@/lib/gestao/fichaGiro'
import { textoRegraBovespa } from '@/lib/gestao/receitaBovespa'
import { mesAtual, mesCurto, somarMeses, type MesRef } from '@/lib/gestao/meses'
import { MESES_LONGOS, fmtBRL, fmtBRL2, fmtNum } from '@/lib/format'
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

// ── Previsão do mês seguinte ────────────────────────────────────────────────
// O mês da previsão é sempre o seguinte ao de hoje (fuso de Brasília), mesmo com um mês antigo escolhido na ficha: aí
// as janelas terminam no último dia lançado até o fim do mês escolhido, e a Dica diz isso.
// `bov` = bovespaDaPrevisao (undefined: a leitura falhou e a previsão não aparece).
export function previsaoDaFicha(recente: GiroRecente, ritmo: RitmoDoCliente, bov: BovespaDaPrevisao | null | undefined): PrevisaoDoMes | null {
  if (bov === undefined || ritmo.janelas.length === 0) return null
  return previsaoDoMes(ritmo, recente.lotes, somarMeses(mesAtual(), 1), bov)
}

const nomeDoMes = (mes: string) => MESES_LONGOS[Number(mes.slice(5, 7)) - 1] ?? mesCurto(mes)
// "no ritmo de 30 dias" na primeira linha, "no de 90 dias" na segunda (o pedido do Lucas)
const rotuloDaPrevisao = (j: PrevisaoDaJanela, i: number) => (j.desdeMigracao ? 'no ritmo desde a migração' : i === 0 ? `no ritmo de ${j.dias} dias` : `no de ${j.dias} dias`)
const nomeNaConta = (j: PrevisaoDaJanela) => (j.desdeMigracao ? `desde a migração (${ddmm(j.inicio)})` : `dos últimos ${j.dias} dias`)
const lotesPrevistos = (j: PrevisaoDaJanela) => (j.lotes == null ? 0 : Math.round(j.lotes))

// A conta por extenso (a Dica da previsão)
function comoSePreve(p: PrevisaoDoMes, mesRef: MesRef): string {
  const mes = nomeDoMes(p.mes), uteis = p.diasUteis
  const contas = p.janelas.map((j, i) => {
    const nome = nomeNaConta(j)
    if (j.porDiaUtil == null || j.receita == null) return `${i === 0 ? 'Média' : 'A média'} ${nome}: menos de ${MINIMO_DE_DIAS_UTEIS} dias úteis, sem previsão.`
    const partes = j.bovespa && j.bovespa.receita > 0 ? `: ${fmtBRL2(j.receitaLotes / j.diasUteis)} dos lotes e ${fmtBRL2(j.bovespa.receita / j.bovespa.diasUteis)} do Bovespa` : ''
    return i === 0
      ? `Média por dia útil ${nome} (${fmtBRL2(j.porDiaUtil)}${partes}) × ${uteis} dias úteis de ${mes} = ${fmtBRL(j.receita)}.`
      : `Média ${nome}: ${fmtBRL2(j.porDiaUtil)}${partes ? ` (${partes.slice(2)})` : ''} × ${uteis} = ${fmtBRL(j.receita)}.`
  })
  const fim = p.janelas[0].fim
  const receita = p.regraBovespa
    ? `A receita é a do Mês a mês: corretagem e zeragem dos lotes, mais o Bovespa (${textoRegraBovespa(p.regraBovespa)}). `
      + (p.arquivoDesde ? `No Bovespa, a média usa só os dias úteis com arquivo lançado (o primeiro é de ${dataCurta(p.arquivoDesde)}).` : 'O Bovespa entra quando houver arquivo BOVESPA lançado.')
    : 'A receita é a do Mês a mês: corretagem e zeragem dos lotes; as ações, quando há, já estão nos lotes.'
  const deFora = p.janelas.filter(j => j.bovespaDeFora).map(j => `${j.desdeMigracao ? 'Desde a migração' : `Nos últimos ${j.dias} dias`}, o Bovespa ficou de fora: o arquivo cobre menos de ${MINIMO_DE_DIAS_UTEIS} dias úteis.`)
  const janela = mesRef < mesAtual()
    ? `O mês da ficha é ${mesCurto(mesRef)}: as janelas terminam no último dia lançado até o fim dele (${dataCurta(fim)}), e a previsão continua sendo de ${mes}.`
    : `As janelas terminam no último dia lançado, ${dataCurta(fim)}.`
  return [
    ...contas, receita, ...deFora, 'O incentivo da corretora não entra.', `Lotes previstos = lotes por dia útil × ${uteis}.`,
    'Dia útil = segunda a sexta (feriado conta).', janela, 'É só informação: não muda o risco, o nível, o status nem os números do mês.',
  ].join(' ')
}

// A célula da previsão, no mesmo desenho das do ritmo: o nome com a Dica e uma linha por janela ("no ritmo de 30 dias:
// R$ X · ≈ N lotes"). Também é filha direta de um <dl>. Janela com menos de 5 dias úteis: traço.
export function CelulaDaPrevisao({ previsao, mesRef, className }: { previsao: PrevisaoDoMes; mesRef: MesRef; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="label">Previsão para {mesCurto(previsao.mes)}<Dica className="ml-1" texto={comoSePreve(previsao, mesRef)} /></dt>
      {previsao.janelas.map((j, i) => {
        const lotes = lotesPrevistos(j)
        return (
          <dd key={j.dias} className={cn('tabular-nums', i === 0 ? 'mt-1' : 'mt-0.5')}>
            <span className="text-fg-muted">{rotuloDaPrevisao(j, i)}:</span>{' '}
            <span className={cn('whitespace-nowrap font-semibold', j.receita == null && 'text-fg-subtle')}>{j.receita == null ? TRACO : fmtBRL(j.receita)}</span>
            {lotes > 0 && <span className="whitespace-nowrap text-micro text-fg-muted"> · ≈ {fmtNum(lotes)} {lotes === 1 ? 'lote' : 'lotes'}</span>}
          </dd>
        )
      })}
    </div>
  )
}

// No bloco "Agora" da ficha, dentro da grade do atendimento: as células do ritmo e a da previsão. Só no computador: no
// celular as mesmas células ficam na aba Giro. `extrato` = o extrato que a ficha já leu (sem lançamento nele, nem vai
// ao banco).
export async function RitmoNoAgora({ corretora, clienteId, mesRef, extrato, migracao, hrefGrafico }: {
  corretora: Corretora
  clienteId: string
  mesRef: MesRef
  extrato: { data: string }[]
  migracao: string | null
  hrefGrafico: string
}) {
  const [recente, bov] = await Promise.all([
    giroDaFicha(corretora, clienteId, mesRef, extrato),
    extrato.length > 0 ? bovespaDaPrevisao(corretora, clienteId) : null,
  ])
  if (!recente) return null
  const ritmo = ritmoDoCliente(recente.lotes, recente.ultimoDia, migracao)
  if (ritmo.janelas.length === 0) return null
  const previsao = previsaoDaFicha(recente, ritmo, bov)
  return (
    <>
      <CelulasDoRitmo ritmo={ritmo} hrefGrafico={hrefGrafico} className="max-md:hidden" />
      {previsao && <CelulaDaPrevisao previsao={previsao} mesRef={mesRef} className="max-md:hidden" />}
    </>
  )
}
