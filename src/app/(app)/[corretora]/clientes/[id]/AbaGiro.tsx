// Ficha do cliente › Giro: os 12 meses em números, o giro dia a dia, por família do ativo, como ele opera
// (plataforma e modo) e os lançamentos do extrato.
// No celular (DESIGN.md §8) a aba abre pela frase do mês. "Mês a mês" vira uma lista de meses, do mais
// novo para o mais antigo (a matriz rolava de lado e escondia justamente o mês corrente). "Dia a dia"
// mostra os dias do mês de referência e "Lançamentos" fica fechado no fim: sem a caixa com rolagem
// própria, as duas listas inteiras correriam umas 25 telas; o resto abre no toque (MostrarMais). As duas são
// as mesmas tabelas do computador, com o papel de cada célula (tbl-lista); só a lista de meses tem
// desenho próprio, porque a tabela do computador é indicador por mês.
// Bovespa (S67, 27/11/2026): no "Mês a mês" a receita da Genial já traz o Bovespa, e entram as linhas "Bovespa" e,
// só na Genial (com arquivo BOVESPA), "Volume em ações", quando há valor; no celular os dois vão na linha de apoio
// de cada mês. No BTG o Bovespa é a parte da receita que vem de ações. Dia a dia, por família e lançamentos continuam
// sendo dos lotes.
// Família do ativo (Lucas, 29/11/2026): o cartão "Por ativo" virou "Por família" (WIN, WDO e Outros, pelas 3
// primeiras letras do ativo), com a parte de cada uma no mês e no histórico, e o Dia a dia trocou Ativos e
// Lançamentos pelos lotes de WIN e de WDO. O ativo com o vencimento continua em Lançamentos. Os lotes do mês por
// família vêm de uma leitura própria da tabela de lotes (consultasFichaGiro.ts), tolerante: sem ela o cartão fica
// só com o histórico.
// Ritmo (Lucas, 29/11/2026): o gráfico "Lotes por dia com giro" dos 90 dias, no padrão do Giro diário › Período (só
// os dias com giro, barras e média móvel de 7), entre o Mês a mês e o Dia a dia. Os lotes por dia útil em 30 e 90
// dias ficam no "Agora", no alto da ficha; no celular, em cima deste gráfico. Sem a leitura, o bloco não aparece.
// Previsão (Lucas, 30/11/2026): a receita e os lotes do mês seguinte no ritmo de cada janela ficam ao lado do ritmo, no
// "Agora"; no celular, embaixo das células do ritmo, na largura toda (RitmoCliente.tsx). No BTG, com o mês ainda em
// prévia, a receita prevista usa o R$ por lote do último mês fechado: os mesmos meses fechados da linha "Prévia ou
// fechado" e o mesmo Mês a mês desta aba.
// Prévia ou fechado (Lucas, 29/11/2026): no Mês a mês, a linha "Prévia ou fechado" diz se a receita de cada mês já
// passou pelo Fechamento do BTG aplicado em Importar (no celular, a palavra ao lado do mês). No mês fechado em que
// o fechamento guardou o estimado, entram "Estimado antes" (a receita que o sistema mostrava antes de aplicar) e
// "Ajuste" (a receita de hoje menos esse valor). Na Genial não há fechamento: é sempre prévia, e o "i" diz isso.
// Dia sem corretagem: no Dia a dia, o dia em que todos os lotes saíram com corretagem zero pelo cadastro ganha
// "sem corretagem", com o caminho para Contas e tarifas; se a corretagem foi zerada no fechamento ou à mão, a linha
// diz isso, sem link; lote de assessor com zeragem fixa não marca. As leituras são tolerantes: sem elas, a linha e
// a marca não aparecem.
import Link from 'next/link'
import type { Contexto } from '@/lib/gestao/pagina'
import { CORRETORA_LABEL, temListaPropria } from '@/lib/corretoras'
import { diasOperadosNoMes, fatias, type Fatia, type GiroPorDia } from '@/lib/gestao/fichaCliente'
import { bloqueioAberto } from '@/lib/gestao/bloqueio'
import { ROTULO_DIA_SEM_LOTE, diasSemCorretagem, diasSemLote, fechamentoDaPrevisao, porFamilia, ritmoDoCliente } from '@/lib/gestao/fichaGiro'
import { assessoresDeZeragemFixa, giroDaFicha } from '@/lib/gestao/consultasFichaGiro'
import { bovespaDaPrevisao } from '@/lib/gestao/consultasAcoesDaFicha'
import { fechamentoDoCliente } from '@/lib/gestao/consultasFechamento'
import { MEDIA_MOVEL, serieDoPeriodo } from '@/lib/gestao/giro'
import type { BovespaDaFicha } from '@/lib/gestao/receitaBovespa'
import { janelaMeses, mesCurto, mesLongo } from '@/lib/gestao/meses'
import { fmtBRL, fmtBRL2, fmtNum, fmtPct } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Panel } from '@/components/ui/Panel'
import { Dica } from '@/components/ui/Dica'
import { Recolhido } from '@/components/ui/Recolhido'
import { Resumo } from '@/components/gestao/Resumo'
import { BarraCelula, CelulaCalor, LinhaVazia, TRACO, dataCurta, n0, n2, r0, rCurto } from '@/components/gestao/Celulas'
import { GraficoSeries } from '@/components/gestao/Graficos'
import { MostrarMais } from '@/components/ui/MostrarMais'
import { ALEM_NO_CELULAR, SEM_BARRA_NO_CELULAR, diaDaSemana, type Ficha } from './comum'
import { CelulaDaPrevisao, CelulasDoRitmo, previsaoDaFicha } from './RitmoCliente'

// Celular: quantos meses ficam à vista na lista de meses; os mais antigos abrem no toque
const MESES_A_VISTA = 4
// onde foi parar o ativo com o vencimento, que o cartão "Por ativo" mostrava
const DICA_FAMILIA = 'Família = as 3 primeiras letras do ativo: WINZ26 e WING27 são WIN. O ativo com o vencimento continua em Lançamentos.'

// O ajuste do fechamento, com sinal. Na matriz, sem centavos como a linha Receita (só o valor pequeno os leva,
// para não virar "R$ 0"); no celular, sempre com centavos. Um centavo de diferença é arredondamento (o estimado
// é somado aqui e a receita do mês, no banco): não conta como ajuste.
const UM_CENTAVO = 0.015
const semAjuste = (v: number) => Math.abs(v) < UM_CENTAVO
const ajusteCurto = (v: number) => `${v < 0 ? '−' : '+'}${Math.abs(v) < 10 ? fmtBRL2(Math.abs(v)) : fmtBRL(Math.abs(v))}`
const ajusteInteiro = (v: number) => `${v < 0 ? '−' : '+'}${fmtBRL2(Math.abs(v))}`
const corDoAjuste = (v: number) => (semAjuste(v) ? undefined : v < 0 ? 'text-loss' : 'text-gain')

type StatusDoMes = 'prévia' | 'fechado'
// status = prévia ou fechado; estimado = a receita antes do fechamento; ajuste = a receita de hoje menos o estimado
type MesDaLista = {
  rotulo: string; lotes: number; zerados: number; receita: number; pontos: number; bovespa: number; volume: number; total?: boolean
  status?: StatusDoMes | null; estimado?: number | null; ajuste?: number | null
}

export async function AbaGiro({ ctx, ficha, giro, bovespa }: { ctx: Contexto; ficha: Ficha; giro: GiroPorDia; bovespa?: BovespaDaFicha | null }) {
  const { mesRef } = ctx
  const { mensal, extrato, porAtivo } = ficha
  const id = ficha.cadastro?.id ?? null
  // Leituras próprias da aba, todas tolerantes (null = não deu para ler: a parte que depende dela não aparece):
  // os lançamentos do cliente direto da tabela de lotes, os assessores com zeragem fixa (só com lançamento há
  // dia para marcar), os meses fechados com o estimado do cliente e o Bovespa da previsão do mês seguinte (estes dois
  // também são pedidos do "Agora", para a previsão: com o cache, o banco responde uma vez só)
  const [recente, zeragemFixa, fechamento, bovPrevisao] = await Promise.all([
    id ? giroDaFicha(ctx.corretora, id, mesRef, extrato) : null,
    extrato.length > 0 ? assessoresDeZeragemFixa(ctx.corretora) : null,
    id ? fechamentoDoCliente(ctx.corretora, id) : null,
    id && extrato.length > 0 ? bovespaDaPrevisao(ctx.corretora, id) : null,
  ])
  const meses = janelaMeses(mesRef, 12)
  const mensalPorMes = new Map(mensal.map(m => [m.mes_ref, m]))
  const colMes = (i: number) => (i < meses.length - 4 ? 'col-p2' : '')
  // Bovespa do cliente por mês (receita e volume negociado); soma = entra por cima da receita dos lotes (Genial).
  // O volume é só da Genial (o aprovado para o BTG é a divisão BMF × Bovespa; lá a receita de ações vem dos lotes)
  const bovDe = (m: string) => bovespa?.porMes.get(m)?.receita ?? 0
  const soma = !!bovespa?.soma
  const volumeDe = (m: string) => (soma ? bovespa?.porMes.get(m)?.volume ?? 0 : 0)
  const receitaDe = (m: string) => (mensalPorMes.get(m)?.receita ?? 0) + (soma ? bovDe(m) : 0)
  const temBovespa = meses.some(m => bovDe(m) > 0), temVolume = meses.some(m => volumeDe(m) > 0)
  const bov12 = meses.reduce((s, m) => s + bovDe(m), 0), volume12 = meses.reduce((s, m) => s + volumeDe(m), 0)
  const lotes12 = mensal.reduce((a, m) => ({ lotes: a.lotes + m.lotes, zerados: a.zerados + m.zerados, receita: a.receita + m.receita, pontos: a.pontos + m.pontos }), { lotes: 0, zerados: 0, receita: 0, pontos: 0 })
  const total12 = { ...lotes12, receita: lotes12.receita + (soma ? bov12 : 0), bovespa: bov12, volume: volume12 }
  const maxMes = Math.max(0, ...mensal.map(m => m.lotes))
  const maxDia = Math.max(0, ...giro.dias.map(d => d.lotes))
  const noMes = diasOperadosNoMes(giro, mesRef)
  const plataformas = fatias(extrato, 'plataforma')
  const modos = fatias(extrato, 'modo')

  // O que a tela já dizia no subtítulo de "Dia a dia"; no celular é a frase que abre a aba. Quando o
  // extrato não cobre o mês inteiro a conta dos dias não existe: a frase sai dos lotes e da receita do mês.
  // Quem só negociou ações no mês não "ficou sem giro" (S66 conta como giro): os dias continuam sendo os de lote.
  const bovDoMes = bovDe(mesRef)
  const semGiro = bovDoMes > 0 ? `Sem lote de futuro em ${mesCurto(mesRef)} (só negócios em ações).` : `Sem giro em ${mesCurto(mesRef)}.`
  const fraseDosDias = noMes ? (noMes.operados ? `Em ${mesCurto(mesRef)}: ${fmtNum(noMes.operados)} ${noMes.operados === 1 ? 'dia' : 'dias'} com giro, média de ${fmtNum(Math.round(noMes.mediaPorDia))} lotes por dia.` : semGiro) : null
  const doMes = mensalPorMes.get(mesRef)
  // o Bovespa do mês entra no fim da frase; a receita do mês é a mesma da lista de meses (na Genial, com o Bovespa)
  const fraseDosLotes = fraseDosDias
    ?? (doMes?.lotes ? `Em ${mesCurto(mesRef)}: ${n0(doMes.lotes)} lotes${receitaDe(mesRef) ? ` e ${rCurto(receitaDe(mesRef))} de receita` : ''}.` : `Sem giro em ${mesCurto(mesRef)}.`)
  const fraseDeAbertura = !(bovDoMes > 0) ? fraseDosLotes
    : (doMes?.lotes ?? 0) > 0 || noMes?.operados ? `${fraseDosLotes} ${rCurto(bovDoMes)} de Bovespa no mês.`
    : `Em ${mesCurto(mesRef)}: só negócios em ações, com ${rCurto(bovDoMes)} de Bovespa.`
  const periodoDoExtrato = giro.completo ? 'Todo o histórico do cliente.' : 'Só os dias mais recentes: o extrato traz os últimos 400 lançamentos.'

  // Prévia ou fechado. Só o BTG fecha o mês na tela (Importar › Fechamento): nas outras corretoras todo mês é
  // prévia, sem leitura nenhuma; no BTG, sem a leitura dos fechamentos a linha não aparece. A palavra só entra no
  // mês em que o cliente tem alguma coisa (no mês vazio fica o traço, como nas outras linhas).
  const fechaNaTela = temListaPropria(ctx.corretora)
  const comStatus = !fechaNaTela || fechamento != null
  const fechados = new Set(fechamento?.fechados ?? [])
  const temDado = (m: string) => { const x = mensalPorMes.get(m); return (!!x && (x.lotes > 0 || x.zerados > 0 || x.receita !== 0)) || bovDe(m) > 0 || volumeDe(m) > 0 }
  const statusDe = (m: string): StatusDoMes | null => (!comStatus || !temDado(m) ? null : fechados.has(m) ? 'fechado' : 'prévia')
  // O estimado do cliente guardado no fechamento do mês e o ajuste = a receita de hoje menos ele. É a receita dos
  // lotes, a mesma conta guardada (o Bovespa da Genial fica de fora: lá não há fechamento).
  const estimadoDe = (m: string) => (fechados.has(m) && temDado(m) ? fechamento?.estimados[m] ?? null : null)
  const ajusteDe = (m: string) => { const e = estimadoDe(m); return e ? (mensalPorMes.get(m)?.receita ?? 0) - e.antes : null }
  const temEstimado = meses.some(m => estimadoDe(m) != null)
  const ajuste12 = meses.reduce((s, m) => s + (ajusteDe(m) ?? 0), 0)
  // O ajuste compara com a receita de hoje. Se ela mudou depois do fechamento (uma tarifa regravada com vigência
  // antiga, por exemplo), o "i" diz quanto ela era logo depois dele.
  const mudouDepois = meses.flatMap(m => {
    const e = estimadoDe(m)
    return e && e.depois != null && Math.abs((mensalPorMes.get(m)?.receita ?? 0) - e.depois) >= UM_CENTAVO ? [` Em ${mesCurto(m)} a receita mudou depois do fechamento: logo depois dele era ${fmtBRL2(e.depois)}.`] : []
  })
  const dicaDoStatus = fechaNaTela
    ? `Fechado: o Fechamento do ${CORRETORA_LABEL[ctx.corretora]} do mês foi aplicado em Importar, e a receita é a que ficou depois dele. Prévia: a receita ainda é a conta do sistema (lotes × tarifa + zeragem) e pode mudar no fechamento.${temEstimado ? ' Estimado antes: a receita que o sistema mostrava antes do fechamento. Ajuste: a receita de hoje menos esse valor.' : ''}${mudouDepois.join('')}`
    : `Na ${CORRETORA_LABEL[ctx.corretora]} não há fechamento do mês no sistema: a receita é sempre a prévia, pela conta do sistema.`

  // Celular: a lista de meses começa no primeiro mês com lotes, receita, Bovespa ou volume (o BTG começou em set/26)
  const primeiroComDado = meses.findIndex(m => { const x = mensalPorMes.get(m); return (!!x && (x.lotes > 0 || x.receita > 0)) || bovDe(m) > 0 || volumeDe(m) > 0 })
  const mesesDaLista: MesDaLista[] = (primeiroComDado < 0 ? [mesRef] : meses.slice(primeiroComDado)).reverse().map(m => {
    const x = mensalPorMes.get(m)
    return {
      rotulo: mesCurto(m), lotes: x?.lotes ?? 0, zerados: x?.zerados ?? 0, receita: receitaDe(m), pontos: x?.pontos ?? 0, bovespa: bovDe(m), volume: volumeDe(m),
      status: statusDe(m), estimado: estimadoDe(m)?.antes ?? null, ajuste: ajusteDe(m),
    }
  })
  const mesesAntigos = mesesDaLista.slice(MESES_A_VISTA)

  // Celular: o que é do mês de referência fica à vista; o resto abre no toque
  const prefixo = mesRef.slice(0, 7)
  const diasFora = giro.dias.filter(d => !d.dia.startsWith(prefixo)).length
  const diasDoMes = giro.dias.length - diasFora
  const lancFora = extrato.filter(l => !l.data.startsWith(prefixo)).length
  const lancDoMes = extrato.length - lancFora
  // só separa os lançamentos em duas etapas quando há dos dois lados
  const separaLanc = lancDoMes > 0 && lancFora > 0

  // Por família: o histórico sai do resumo por ativo que a ficha já lê; o mês, dos lançamentos do mês. A soma das
  // famílias do mês tem de ser a linha "Lotes operados" do Mês a mês: se não for (ou sem a leitura), o cartão
  // mostra só o histórico, em vez de dois números para os lotes do mesmo mês.
  const familias = porFamilia(porAtivo, recente ? recente.lotes.filter(l => l.data.startsWith(prefixo)) : null)
  const lotesDoMes = doMes?.lotes ?? 0
  const mesConfere = familias.totalMes != null && Math.abs(familias.totalMes - lotesDoMes) < 0.01
  if (familias.totalMes != null && !mesConfere) console.error('Ficha do cliente › Por família: a soma das famílias do mês não é a do Mês a mês', { mes: mesRef, familias: familias.totalMes, mesAMes: lotesDoMes })
  const comMes = mesConfere && lotesDoMes > 0
  const dicaOutros = familias.outros.length
    ? `Em Outros, no histórico: ${familias.outros.slice(0, 6).map(o => `${o.produto} ${fmtNum(o.lotes)}`).join(' · ')}${familias.outros.length > 6 ? ` · + ${familias.outros.length - 6}` : ''} (lotes).`
    : 'Outros é o que não é WIN nem WDO (DOL, BIT, IND…). Este cliente não tem lote em Outros.'
  // os dias só de ação ou só de posição (zero lote): a etiqueta no lugar do traço
  const semLote = recente ? diasSemLote(recente.lotes) : null
  // Os dias com lote e sem corretagem (só com as duas leituras: sem saber quem tem zeragem fixa, nenhum dia é
  // marcado). Pelo cadastro, o destaque leva a Contas e tarifas; por ajuste, a linha diz onde a corretagem foi
  // zerada: no fechamento, quando o mês do dia está fechado, ou à mão.
  // E o dia com o grupo de corretagem bloqueado (S74) diz isso: nele a receita não conta.
  const semCorretagem = recente && zeragemFixa ? diasSemCorretagem(recente.lotes, zeragemFixa, ficha.bloqueios ?? []) : null
  const qs = new URLSearchParams()
  if (ctx.mesEscolhido) qs.set('mes', mesRef.slice(0, 7))
  qs.set('aba', 'contas')
  const hrefContas = `${ctx.base}/clientes/${id}?${qs}`
  const ondeZerou = (dia: string) => (fechaNaTela && !fechamento ? 'por ajuste' : fechados.has(`${dia.slice(0, 7)}-01`) ? 'no fechamento' : 'à mão')

  // Ritmo: os dias com lote da janela maior (90 dias, ou desde a migração no cliente novo), com a média móvel do
  // Giro diário › Período (serieDoPeriodo: só o campo lotes entra na conta)
  const ritmo = recente ? ritmoDoCliente(recente.lotes, recente.ultimoDia, ficha.resumo?.data_migracao ?? null) : null
  const janelaDoGrafico = ritmo?.janelas[ritmo.janelas.length - 1] ?? null
  const serieDoRitmo = serieDoPeriodo((ritmo?.serie ?? []).map(d => ({ dia: d.dia, lotes: d.lotes, zerados: 0, clientes: 1, operacoes: 0, receita: 0 })))
  // a previsão do mês seguinte no ritmo de cada janela (só informação; no computador ela está no "Agora"). No BTG, com
  // o mês ainda em prévia, pelo R$ por lote do último mês fechado
  const previsao = recente && ritmo ? previsaoDaFicha(recente, ritmo, bovPrevisao, fechamentoDaPrevisao(ctx.corretora, fechamento, mensal)) : null

  const tabelaDias = (
    <div className="tbl-wrap max-h-[520px]">
      <table className="tbl tbl-dense tbl-lista">
        <thead><tr><th>Data</th><th className="col-p2">Dia</th><th className="num">Lotes</th><th className="num col-p2">WIN</th><th className="num col-p2">WDO</th><th className="num col-p2">Zerados</th><th className="num">Receita</th></tr></thead>
        <tbody>
          {giro.dias.length === 0 && <LinhaVazia colunas={7}>Sem lançamentos nesta corretora.</LinhaVazia>}
          {giro.dias.length > 0 && diasDoMes === 0 && (
            <tr className="md:hidden"><td colSpan={7} className="text-dense text-fg-subtle">{noMes ? semGiro : `Os dias de ${mesCurto(mesRef)} não estão entre os mais recentes.`}</td></tr>
          )}
          {giro.dias.map(d => {
            const fora = !d.dia.startsWith(prefixo)
            // o que não é WIN nem WDO não tem coluna: no computador é o que falta para os Lotes; no celular vai escrito
            const outros = d.lotes - d.win - d.wdo
            const soFora = !d.lotes && !d.zerados ? semLote?.get(d.dia) : undefined
            const marca = semCorretagem?.get(d.dia)
            return (
              // no celular: a data com o dia da semana, os lotes à direita e, embaixo, os lotes de WIN, de WDO e das
              // outras famílias, os zerados, a receita e, no dia sem corretagem, o motivo
              <tr key={d.dia} className={cn(fora && 'text-fg-muted', fora && ALEM_NO_CELULAR)}>
                <td className="cel-titulo whitespace-nowrap font-medium tabular-nums">{dataCurta(d.dia)}<span className="font-normal text-fg-subtle md:hidden"> {diaDaSemana(d.dia)}</span></td>
                <td className="muted col-p2">{diaDaSemana(d.dia)}</td>
                <td className="cel-valor num" data-rotulo="lotes">
                  {soFora
                    ? <><span className="text-micro font-normal text-fg-subtle max-md:hidden">{ROTULO_DIA_SEM_LOTE[soFora]}</span><span className="md:hidden">{TRACO}</span></>
                    : <BarraCelula valor={d.lotes} max={maxDia} largura={72} className={SEM_BARRA_NO_CELULAR} />}
                </td>
                <td className={cn('cel-sub num col-p2', !d.win && 'subtle vazio')}>{n0(d.win)}<span className="md:hidden"> WIN</span></td>
                <td className={cn('cel-sub num col-p2', !d.wdo && 'subtle vazio')}>{n0(d.wdo)}<span className="md:hidden"> WDO</span></td>
                {outros > 0.004 && <td className="cel-sub md:hidden">{n0(outros)} Outros</td>}
                <td className={cn('cel-sub num col-p2', !d.zerados && 'subtle vazio')}>{n0(d.zerados)}<span className="md:hidden"> zerados</span></td>
                {/* dia com lote e sem corretagem: o motivo no lugar do traço (ou embaixo da receita da zeragem). No
                    celular ele vai numa célula própria, no fim da linha de apoio */}
                <td className={cn('cel-sub num', !d.receita && 'vazio')}>
                  {marca && !d.receita ? null : r0(d.receita)}
                  {marca === 'tarifa' && <Link href={hrefContas} title="Todos os lotes do dia saíram com corretagem zero pelo cadastro. Ver Contas e tarifas." className={cn('link text-label text-warn max-md:hidden', !!d.receita && 'block')}>sem corretagem</Link>}
                  {marca === 'ajuste' && <span title="A corretagem dos lotes deste dia foi zerada por ajuste da operação: não é falta de tarifa no cadastro." className={cn('text-label text-fg-muted max-md:hidden', !!d.receita && 'block')}>zerada {ondeZerou(d.dia)}</span>}
                  {marca === 'bloqueio' && <span title="O grupo de corretagem do cliente estava bloqueado neste dia: a corretagem e a zeragem não contam." className={cn('text-label text-fg-muted max-md:hidden', !!d.receita && 'block')}>grupo bloqueado</span>}
                </td>
                {soFora && <td className="cel-sub md:hidden">{ROTULO_DIA_SEM_LOTE[soFora]}</td>}
                {marca === 'tarifa' && <td className="cel-sub md:hidden"><span className="font-medium text-warn">sem corretagem</span> <Link href={hrefContas} className="link whitespace-nowrap after:absolute after:-inset-3">ver tarifas</Link></td>}
                {marca === 'ajuste' && <td className="cel-sub md:hidden">corretagem zerada {ondeZerou(d.dia)}</td>}
                {marca === 'bloqueio' && <td className="cel-sub md:hidden">grupo bloqueado</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )

  const tabelaLancamentos = (
    <div className="tbl-wrap max-h-[520px]">
      <table className="tbl tbl-dense tbl-lista">
        <thead>
          <tr><th>Data</th><th className="num col-p3">Conta</th><th>Ativo</th><th className="col-p2">Plataforma</th><th className="col-p3">Modo</th><th className="num">Operados</th><th className="num col-p2">Zerados</th><th className="num col-p3">Tarifa</th><th className="num">Receita</th></tr>
        </thead>
        <tbody>
          {extrato.length === 0 && <LinhaVazia colunas={9}>Sem lançamentos.</LinhaVazia>}
          {extrato.map(l => {
            const fora = !l.data.startsWith(prefixo)
            const receita = l.receita_corretagem + l.receita_zeragem
            return (
              // no celular: a data com o ativo, os operados à direita e, embaixo, a conta (sem ela o mesmo dia
              // e o mesmo ativo parecem repetidos), a plataforma, o modo, os zerados, a tarifa e a receita
              <tr key={l.id} className={cn(fora && 'text-fg-muted', separaLanc && fora && ALEM_NO_CELULAR)}>
                <td className="cel-titulo whitespace-nowrap tabular-nums">{dataCurta(l.data)}<span className="md:hidden"> · {l.ativo ?? TRACO}</span></td>
                <td className={cn('cel-sub num muted col-p3', !l.conta && 'vazio')} data-rotulo="conta">{l.conta ?? TRACO}</td>
                <td className="font-medium">{l.ativo ?? TRACO}</td>
                <td className={cn('cel-sub muted col-p2', !l.plataforma && 'vazio')}>{l.plataforma ?? TRACO}</td>
                <td className={cn('cel-sub muted col-p3', !l.modo && 'vazio')}>{l.modo ?? TRACO}</td>
                <td className={cn('cel-valor num', !l.lotes_operados && 'subtle')} data-rotulo="operados">{n0(l.lotes_operados)}</td>
                <td className={cn('cel-sub num col-p2', !l.lotes_zerados && 'subtle vazio')}>{n0(l.lotes_zerados)}<span className="md:hidden"> zerados</span></td>
                <td className={cn('cel-sub num col-p3', !l.tarifa && 'vazio')} data-rotulo="tarifa">{n2(l.tarifa)}</td>
                <td className={cn('cel-sub num', !receita && 'vazio')}>{r0(receita)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )

  return (
    <>
      <div className="md:hidden"><Resumo frase={fraseDeAbertura} /></div>

      {/* celular: o "i" do prévia ou fechado fica no título (no computador ele está na linha da matriz) */}
      <Panel title={<>Mês a mês{comStatus && <Dica className="ml-1.5 md:hidden" texto={dicaDoStatus} />}</>} subtitle={<span className="max-md:hidden">{`Lotes, zerados, receita${temBovespa ? ' (com o Bovespa' + (soma ? ')' : ' dentro)') : ''} e pontos de ${mesCurto(meses[0])} a ${mesCurto(mesRef)}.`}</span>}>
        <div className="tbl-wrap max-md:hidden">
          <table className="tbl tbl-dense">
            <thead>
              <tr><th className="sticky-col">Indicador</th>{meses.map((m, i) => <th key={m} className={cn('num', colMes(i), m === mesRef && 'text-fg')}>{mesCurto(m)}</th>)}<th className="num">12 m</th></tr>
            </thead>
            <tbody>
              <tr><td className="sticky-col font-semibold">Lotes operados</td>{meses.map((m, i) => <CelulaCalor key={m} valor={mensalPorMes.get(m)?.lotes ?? 0} max={maxMes} className={colMes(i)} />)}<td className="num font-semibold">{n0(total12.lotes)}</td></tr>
              <tr><td className="sticky-col">Lotes zerados</td>{meses.map((m, i) => <td key={m} className={cn('num', colMes(i), !mensalPorMes.get(m)?.zerados && 'subtle')}>{n0(mensalPorMes.get(m)?.zerados)}</td>)}<td className="num font-semibold">{n0(total12.zerados)}</td></tr>
              <tr><td className="sticky-col">Receita</td>{meses.map((m, i) => <td key={m} className={cn('num', colMes(i), !receitaDe(m) && 'subtle')}>{rCurto(receitaDe(m))}</td>)}<td className="num font-semibold">{rCurto(total12.receita)}</td></tr>
              {/* As linhas novas não devem alargar as colunas dos meses (a matriz já rola de lado na tela estreita):
                  as células ficam sem o espaço da esquerda (pl-0; o valor continua alinhado à direita) e a palavra
                  vai na letra pequena das etiquetas (text-micro) */}
              {comStatus && (
                <tr>
                  <td className="sticky-col">Prévia ou fechado<Dica className="ml-1.5" texto={dicaDoStatus} /></td>
                  {meses.map((m, i) => { const s = statusDe(m); return <td key={m} className={cn('num pl-0', colMes(i), !s ? 'subtle' : s === 'fechado' ? 'text-micro font-medium' : 'text-micro text-fg-muted')}>{s ?? TRACO}</td> })}
                  <td className="num subtle">{TRACO}</td>
                </tr>
              )}
              {temEstimado && (
                <tr>
                  <td className="sticky-col">Estimado antes</td>
                  {meses.map((m, i) => { const e = estimadoDe(m); return <td key={m} className={cn('num pl-0', colMes(i), !e?.antes && 'subtle')}>{rCurto(e?.antes)}</td> })}
                  <td className="num subtle">{TRACO}</td>
                </tr>
              )}
              {temEstimado && (
                <tr>
                  <td className="sticky-col">Ajuste</td>
                  {meses.map((m, i) => { const a = ajusteDe(m); return <td key={m} className={cn('num pl-0', colMes(i), a == null || semAjuste(a) ? 'subtle' : corDoAjuste(a))}>{a == null || semAjuste(a) ? TRACO : ajusteCurto(a)}</td> })}
                  <td className={cn('num pl-0 font-semibold', semAjuste(ajuste12) ? 'subtle' : corDoAjuste(ajuste12))}>{semAjuste(ajuste12) ? TRACO : ajusteCurto(ajuste12)}</td>
                </tr>
              )}
              {temBovespa && <tr><td className="sticky-col">Bovespa</td>{meses.map((m, i) => <td key={m} className={cn('num', colMes(i), !bovDe(m) && 'subtle')}>{rCurto(bovDe(m))}</td>)}<td className="num font-semibold">{rCurto(bov12)}</td></tr>}
              {temVolume && <tr><td className="sticky-col">Volume em ações</td>{meses.map((m, i) => <td key={m} className={cn('num', colMes(i), !volumeDe(m) && 'subtle')}>{rCurto(volumeDe(m))}</td>)}<td className="num font-semibold">{rCurto(volume12)}</td></tr>}
              <tr><td className="sticky-col">Pontos</td>{meses.map((m, i) => <td key={m} className={cn('num', colMes(i), !mensalPorMes.get(m)?.pontos && 'subtle')}>{n0(mensalPorMes.get(m)?.pontos)}</td>)}<td className="num font-semibold">{n0(total12.pontos)}</td></tr>
            </tbody>
          </table>
        </div>
        {/* só no celular: um mês por linha, com os lotes à direita e, embaixo, a receita, os zerados e os pontos */}
        <div className="md:hidden">
          <ListaDeMeses itens={mesesDaLista.slice(0, MESES_A_VISTA)} />
          {mesesAntigos.length > 0 && (
            <Recolhido tamanho="linha" titulo={mesesAntigos.length === 1 ? 'Ver o outro mês' : `Ver os outros ${mesesAntigos.length} meses`}>
              <ListaDeMeses itens={mesesAntigos} />
            </Recolhido>
          )}
          <ListaDeMeses itens={[{ rotulo: '12 meses', ...total12, total: true }]} />
        </div>
      </Panel>

      {/* #ritmo é o destino do "ver o gráfico" do bloco Agora. Celular: os números do ritmo abrem o bloco (no
          computador eles estão no Agora) e a legenda fica uma vez só, embaixo do gráfico */}
      {ritmo && janelaDoGrafico && serieDoRitmo.length > 0 && (
        <div id="ritmo" className="scroll-mt-24">
          <Panel title={`Lotes por dia com giro · ${janelaDoGrafico.desdeMigracao ? 'desde a migração' : `${janelaDoGrafico.dias} dias`}`}
            subtitle={<span className="max-md:hidden">{`De ${dataCurta(janelaDoGrafico.inicio)} a ${dataCurta(janelaDoGrafico.fim)} · barras = lotes do dia · linha = média móvel de ${MEDIA_MOVEL} dias.`}</span>}>
            <dl className="mb-4 grid grid-cols-2 gap-x-3 text-dense md:hidden">
              <CelulasDoRitmo ritmo={ritmo} />
              {previsao && <CelulaDaPrevisao previsao={previsao} mesRef={mesRef} bloqueado={!!bloqueioAberto(ficha.bloqueios ?? [])} className="col-span-2 mt-4" />}
            </dl>
            <GraficoSeries
              dados={serieDoRitmo.map(d => ({ label: `${d.dia.slice(8, 10)}/${d.dia.slice(5, 7)}`, lotes: d.lotes, mm: Math.round(d.mm) }))}
              series={[{ key: 'lotes', nome: 'Lotes operados', tipo: 'bar' }, { key: 'mm', nome: `Média móvel (${MEDIA_MOVEL})`, tipo: 'line' }]}
              altura={240}
            />
          </Panel>
        </div>
      )}

      <div className="grid gap-8 xl:grid-cols-3">
        <Panel className="xl:col-span-2"
          title={<>Dia a dia<span className="max-md:hidden"> · {fmtNum(giro.dias.length)} {giro.dias.length === 1 ? 'dia' : 'dias'} com giro</span><Dica className="ml-1.5 md:hidden" texto={periodoDoExtrato} /></>}
          subtitle={<span className="max-md:hidden">{[fraseDosDias, periodoDoExtrato].filter(Boolean).join(' ')}</span>}>
          {diasFora > 0
            ? <MostrarMais rotulo={diasDoMes > 0 ? `Ver os outros dias (${fmtNum(diasFora)})` : `Ver os dias de outros meses (${fmtNum(diasFora)})`}>{tabelaDias}</MostrarMais>
            : tabelaDias}
        </Panel>

        <div className="min-w-0 space-y-5">
          {/* com lote no mês: a parte de cada família no mês (número e barra) e, embaixo, no histórico; sem lote no
              mês (ou sem a leitura do mês), só o histórico, como o cartão era */}
          <Panel variant="card"
            title={<>Por família<Dica className="ml-1.5" texto={DICA_FAMILIA} /></>}
            subtitle={comMes ? `Parte dos lotes em ${mesCurto(mesRef)} e em todo o histórico.` : mesConfere ? `Sem lote em ${mesCurto(mesRef)} · todo o histórico.` : 'Todo o histórico · participação nos lotes.'}>
            {familias.totalHistorico === 0 && !comMes ? (
              <p className="text-dense text-fg-subtle">{porAtivo.length === 0 ? 'Sem lançamentos.' : 'Sem lote operado.'}</p>
            ) : (
              <ul className="space-y-2.5">
                {familias.fatias.map(f => {
                  const lotes = comMes ? f.lotesMes : f.lotesHistorico
                  const pct = comMes ? f.pctMes : f.pctHistorico
                  return (
                    <li key={f.familia}>
                      <div className="flex items-baseline justify-between gap-3 text-dense">
                        <span className="font-medium">{f.familia}{f.familia === 'Outros' && <Dica className="ml-1.5" texto={dicaOutros} />}</span>
                        <span className={cn('tabular-nums', lotes ? 'text-fg-muted' : 'text-fg-subtle')}>{lotes ? <>{n0(lotes)} · {pct != null ? fmtPct(pct, 0) : TRACO}</> : TRACO}</span>
                      </div>
                      <div className="bar-track mt-1 h-1.5" aria-hidden><div className="bar-fill" style={{ width: `${pct ?? 0}%`, opacity: 0.7 }} /></div>
                      {comMes && <p className="mt-1 text-micro tabular-nums text-fg-subtle">Histórico: {f.lotesHistorico ? <>{n0(f.lotesHistorico)} · {f.pctHistorico != null ? fmtPct(f.pctHistorico, 0) : TRACO}</> : TRACO}</p>}
                    </li>
                  )
                })}
              </ul>
            )}
          </Panel>

          {/* celular: o período (os últimos 400 lançamentos) vai para o "i", para o subtítulo caber em uma linha */}
          <Panel variant="card"
            title={<>Como opera{!giro.completo && <Dica className="ml-1.5 md:hidden" texto="Pela fatia dos lotes nos últimos 400 lançamentos." />}</>}
            subtitle={giro.completo ? 'Plataforma e modo, pela fatia dos lotes.' : <>Plataforma e modo, pela fatia dos lotes<span className="max-md:hidden"> nos últimos 400 lançamentos</span>.</>}>
            {plataformas.length === 0 ? (
              <p className="text-dense text-fg-subtle">Sem lançamentos.</p>
            ) : (
              <dl className="space-y-3 text-dense">
                <Fatias rotulo="Plataforma" itens={plataformas} />
                <Fatias rotulo="Modo" itens={modos} />
              </dl>
            )}
          </Panel>
        </div>
      </div>

      {/* celular: fechado; abre primeiro os lançamentos do mês e, num segundo toque, os outros */}
      <Panel title="Lançamentos" subtitle={<span className="max-md:hidden">{`Os mais recentes (até 400) · ${mesLongo(mesRef)} em destaque.`}</span>}>
        {extrato.length === 0 ? tabelaLancamentos : (
          <MostrarMais rotulo={separaLanc ? `Ver os lançamentos de ${mesCurto(mesRef)} (${fmtNum(lancDoMes)})` : `Ver os lançamentos (${fmtNum(extrato.length)})`}>
            <div className={ALEM_NO_CELULAR}>
              {separaLanc
                ? <MostrarMais rotulo={`Ver os outros lançamentos (${fmtNum(lancFora)})`}>{tabelaLancamentos}</MostrarMais>
                : tabelaLancamentos}
            </div>
          </MostrarMais>
        )}
      </Panel>
    </>
  )
}

// Só no celular: os meses em lista (tbl-lista). A linha de total leva o nome "12 meses". Ao lado do mês, a
// etiqueta "prévia" ou "fechado"; no mês fechado com o estimado guardado, ele e o ajuste vão na linha de apoio.
function ListaDeMeses({ itens }: { itens: MesDaLista[] }) {
  return (
    <div className="tbl-wrap">
      <table className="tbl tbl-lista">
        <tbody>
          {itens.map(m => (
            <tr key={m.rotulo} className={m.total ? 'total' : undefined}>
              <td className="cel-titulo tabular-nums">{m.rotulo}{m.status && <span className={cn('ml-2 text-label font-normal', m.status === 'fechado' ? 'text-fg' : 'text-fg-muted')}>{m.status}</span>}</td>
              <td className={cn('cel-valor', !m.lotes && 'subtle')} data-rotulo="lotes">{n0(m.lotes)}</td>
              <td className={cn('cel-sub', !m.receita && 'vazio')}>{rCurto(m.receita)}</td>
              <td className={cn('cel-sub', m.estimado == null && 'vazio')}>{m.estimado != null && `estimado antes do fechamento ${fmtBRL2(m.estimado)}`}</td>
              <td className={cn('cel-sub', m.ajuste == null && 'vazio')}>{m.ajuste != null && (semAjuste(m.ajuste) ? 'sem ajuste' : <>ajuste <span className={corDoAjuste(m.ajuste)}>{ajusteInteiro(m.ajuste)}</span></>)}</td>
              <td className={cn('cel-sub', !m.bovespa && 'vazio')}>{rCurto(m.bovespa)} de Bovespa</td>
              <td className={cn('cel-sub', !m.volume && 'vazio')}>{rCurto(m.volume)} negociados em ações</td>
              <td className={cn('cel-sub', !m.zerados && 'vazio')}>{n0(m.zerados)} zerados</td>
              <td className={cn('cel-sub', !m.pontos && 'vazio')}>{n0(m.pontos)} pontos</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// "Nelogica 92% · MetaTrader 8%": as três maiores fatias
function Fatias({ rotulo, itens }: { rotulo: string; itens: Fatia[] }) {
  return (
    <div>
      <dt className="text-fg-subtle">{rotulo}</dt>
      <dd className="mt-0.5">
        {itens.slice(0, 3).map((f, i) => (
          <span key={f.nome}>{i > 0 && <span className="text-fg-subtle"> · </span>}<span className="font-medium">{f.nome}</span> <span className="tabular-nums text-fg-muted">{fmtPct(f.pct, 0)}</span></span>
        ))}
        {itens.length > 3 && <span className="text-fg-subtle"> · + {itens.length - 3}</span>}
      </dd>
    </div>
  )
}
