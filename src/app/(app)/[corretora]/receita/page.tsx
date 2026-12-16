export const dynamic = 'force-dynamic'

import type { CSSProperties } from 'react'
import Link from 'next/link'
import { contexto, type Params, type SearchParams } from '@/lib/gestao/pagina'
import { clientesLista, giroDiario, painelMensal, ultimaData } from '@/lib/gestao/consultas'
import { ativoNoMes, mediana, porResponsavel, valorDoCliente, valorPorGrupo, valorPorSafra, SEM_RESP } from '@/lib/gestao/derivados'
import { MOMENTO_GRUPO, MOMENTO_RESUMO, somarPorMomento } from '@/lib/gestao/momentoCliente'
import { explicaComparacao, projetarMes, variacaoDe } from '@/lib/gestao/projecao'
import { apoioDaReceita, doPrimeiroComDado, fraseDaReceita, fraseSoBovespa, maiores } from '@/lib/gestao/receitaTela'
import { bovespaDaCorretora } from '@/lib/gestao/consultasBovespa'
import { bovespaPorCliente, bovespaPorMes, comBovespa, projecaoComBovespa, textoRegraBovespa } from '@/lib/gestao/receitaBovespa'
import type { PainelMensalRow } from '@/lib/gestao/tipos'
import { janelaMeses, limitesDoMes, mesCurto, somarMeses } from '@/lib/gestao/meses'
import { fmtDate, hojeBrasil } from '@/lib/periodo'
import { fmtNum, fmtPct } from '@/lib/format'
import { cn } from '@/lib/utils'
import { PageBody, PageHeader } from '@/components/ui/PageHeader'
import { DeltaPill, KpiCard, KpiRow } from '@/components/ui/Kpi'
import { Panel } from '@/components/ui/Panel'
import { Alert } from '@/components/ui/Alert'
import { Dica } from '@/components/ui/Dica'
import { Recolhido } from '@/components/ui/Recolhido'
import { MesPicker } from '@/components/gestao/Filtros'
import { Resumo } from '@/components/gestao/Resumo'
import { BarraCelula, LinhaVazia, TRACO, dataCurta, n0, n2, r0, rCurto } from '@/components/gestao/Celulas'
import { GraficoSeries } from '@/components/gestao/Graficos'
import { TabelaReceita } from './TabelaReceita'
import { fatiaDoTotal, fraseDosMaiores, notaDoGrafico } from './celular'
import { compactar } from '@/lib/compacto'
import { CAMPOS_RECEITA_LINHA } from '@/lib/gestao/tipos'

// Receita: quanto entrou no mês, de onde veio e em quanto vai fechar. A tela abre com a resposta em uma
// frase e quatro números; depois, a receita mês a mês por tipo, de onde ela vem (os 10 maiores clientes
// e a divisão por responsável) e a tabela por cliente, com o detalhe de cada um na linha expandida.
// O que saiu da visão principal no redesenho de 16/11/2026 continua aqui: os números mês a mês em "ver
// os números" e o valor do cliente, as safras e a receita por estado em "Análises". Só o ranking de
// lotes saiu de vez, porque repetia a tabela. As contas são as mesmas de antes.
// No celular (18/11/2026, DESIGN.md §8) a ordem é a mesma e as tabelas de pessoas viram lista: o nome, uma
// linha de apoio com o que no computador são colunas e um número à direita com o nome dele embaixo. O
// bloco dos 10 maiores não aparece (são as primeiras linhas da lista por cliente) e a tabela mês a mês
// continua tabela, com todas as colunas, rolando de lado dentro da moldura.
// Bovespa (S67, 27/11/2026): na Genial a receita de Bovespa (0,5 % do volume do arquivo BOVESPA, desde nov/26)
// soma na receita do mês, de 12 meses, no "fecha em", no gráfico e nas tabelas, com "BMF · Bovespa" à parte; o
// R$ por lote, o valor do cliente e as safras continuam só dos lotes. No BTG a receita de ações já está nos lotes:
// os totais não mudam, e a receita fixa se divide em Bovespa (papel de bolsa) e o resto. Sem a S67 o Bovespa é
// zero e a tela é a de antes. Com a S67, a Genial só muda quando entrar arquivo BOVESPA; o BTG muda na hora, porque
// a parte de bolsa vem dos lotes (out/26: receita fixa de R$ 205,34 vira Bovespa R$ 204,85, e o resto de R$ 0,49,
// duas posições em WIN, some por arredondar para R$ 0; nov/26: Bovespa R$ 27).

// Celular: lugar do número à direita nas listas ("R$ 63.119" e, nas de 12 meses, "R$ 1.804.393")
const LISTA: CSSProperties = { '--lista-direita': '7rem' } as CSSProperties
const LISTA_LARGA: CSSProperties = { '--lista-direita': '8.5rem' } as CSSProperties
// Celular: o que no computador é o cabeçalho da coluna vai escrito depois do número, na linha de apoio
// (data-sufixo da base). Os espaços não quebram, para a linha partir antes do número e não no meio de
// "em 12 meses".
const NBSP = String.fromCharCode(160)
const nb = (texto: string) => texto.replace(/ /g, NBSP)

export default async function ReceitaPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const ctx = await contexto(params, searchParams)
  const { corretora, mesRef, base } = ctx
  const meses = janelaMeses(mesRef, 12)
  const hoje = fmtDate(hojeBrasil())
  const [todos, mensal, giro, ultima, bov] = await Promise.all([
    clientesLista(corretora, mesRef), painelMensal(corretora, mesRef, 12),
    giroDiario(corretora, somarMeses(mesRef, -24), limitesDoMes(mesRef).fim), ultimaData(corretora),
    bovespaDaCorretora(corretora),
  ])
  const naoRecusaram = todos.filter(c => c.status !== 'Recusou')
  // Bovespa de cada cliente: na Genial já soma na receita do mês, de 12 meses e do histórico; no BTG fica à parte
  const clientes = comBovespa(naoRecusaram, bovespaPorCliente(bov.extras, mesRef), bov.soma)
  const migrados = clientes.filter(c => c.status === 'Migrado')
  const mesAnt = somarMeses(mesRef, -1)
  const bovMensal = bovespaPorMes(bov.extras), bovDosClientes = bovespaPorMes(bov.extras, true)
  const bovMesCli = bovDosClientes.get(mesRef)
  // Fechamento previsto (perfil intra-mês do histórico) e variação contra o mesmo ponto do mês anterior. Na
  // Genial a receita leva o Bovespa (o do mês vai ao fim do mês pelo ritmo dos dias até onde o BOVESPA foi
  // lançado; o mês anterior, com o dele)
  const projGiro = projetarMes(giro, mesRef, ultima, hoje)
  const proj = bov.soma ? projecaoComBovespa(projGiro, bovMesCli?.receita ?? 0, bovDosClientes.get(mesAnt)?.receita ?? 0, bovMesCli?.ultimoDia) : projGiro

  const receitaMes = clientes.reduce((s, c) => s + c.receita_mes, 0)
  const receitaLotesMes = clientes.reduce((s, c) => s + c.receita_lotes_mes, 0)
  const bovespaMes = clientes.reduce((s, c) => s + c.bovespa_mes, 0)
  const bovespa12 = clientes.reduce((s, c) => s + c.bovespa_12m, 0)
  const temBovespaCli = clientes.some(c => c.bovespa_mes > 0)
  const corretagemMes = clientes.reduce((s, c) => s + c.receita_corretagem_mes, 0)
  const zeragemMes = clientes.reduce((s, c) => s + c.receita_zeragem_mes, 0)
  const receita12 = clientes.reduce((s, c) => s + c.receita_12m, 0)
  const lotes12 = clientes.reduce((s, c) => s + c.lotes_12m, 0)
  const lotesMes = clientes.reduce((s, c) => s + c.lotes_mes, 0)
  const zeradosMes = clientes.reduce((s, c) => s + c.zerados_mes, 0)
  const comReceita = clientes.filter(c => c.receita_mes > 0)
  const ativos = clientes.filter(ativoNoMes)
  const tarifaMedia = clientes.length ? clientes.reduce((s, c) => s + c.tarifa, 0) / clientes.length : 0
  const maiorEmLotes = [...clientes].sort((a, b) => b.lotes_12m - a.lotes_12m)[0]
  const mensalMap = new Map(mensal.map(m => [m.mes_ref, m]))
  const doMes = mensalMap.get(mesRef), doAnterior = mensalMap.get(mesAnt)
  // BTG: a receita fixa se divide em Bovespa (papel de bolsa) e o resto (DI1, cripto, posição em futuro). Só há
  // subtração no mês com Bovespa; o resto em centavos, que a tela mostraria como "R$ 0", fica de fora (o total do
  // mês continua sendo o da receita, e nenhum número que já existe muda)
  const bovDe = (mes: string) => bovMensal.get(mes)?.receita ?? 0
  const fixaDe = (x: PainelMensalRow | undefined, bovDoMes: number) => {
    const fixa = x?.receita_acoes ?? 0
    if (bov.soma || !(bovDoMes > 0)) return fixa
    const resto = Math.max(0, fixa - bovDoMes)
    return Math.round(resto) === 0 ? 0 : resto
  }
  const fixaMes = fixaDe(doMes, bovDe(mesRef))
  // R$ por lote: só a receita dos lotes (o Bovespa da Genial não é lote)
  const porLote = lotesMes ? receitaLotesMes / lotesMes : null
  const porLoteAnterior = doAnterior && doAnterior.lotes ? doAnterior.receita / doAnterior.lotes : null

  // Receita mês a mês por tipo, sem os meses vazios do começo (o BTG começou em set/26). O total do mês leva o
  // Bovespa só na Genial (no BTG ele já está na receita dos lotes, dentro da receita fixa).
  const serie = doPrimeiroComDado(meses.map(m => ({ mes: m, x: mensalMap.get(m), bov: bovDe(m) })), l => (!!l.x && (l.x.lotes > 0 || l.x.receita > 0 || l.x.incentivo > 0)) || l.bov > 0)
  const totalDe = (l: { x?: PainelMensalRow; bov: number }) => (l.x?.receita ?? 0) + (bov.soma ? l.bov : 0)
  const temFixa = serie.some(l => fixaDe(l.x, l.bov) > 0), temIncentivo = serie.some(l => (l.x?.incentivo ?? 0) > 0), temBovespa = serie.some(l => l.bov > 0)
  const totMensal = serie.reduce((a, l) => ({ lotes: a.lotes + (l.x?.lotes ?? 0), rc: a.rc + (l.x?.receita_corretagem ?? 0), rz: a.rz + (l.x?.receita_zeragem ?? 0), ra: a.ra + fixaDe(l.x, l.bov), bov: a.bov + l.bov, inc: a.inc + (l.x?.incentivo ?? 0), total: a.total + totalDe(l) }), { lotes: 0, rc: 0, rz: 0, ra: 0, bov: 0, inc: 0, total: 0 })
  const receitaDosMeses = totMensal.total
  // A soma dos meses é da corretora inteira; a soma por cliente (receita12) só de quem está cadastrado e não
  // recusou. Na Genial as duas diferem (contas com lotes sem cliente cadastrado): a tela diz de quanto e por quê.
  const foraDosClientes = { receita: receitaDosMeses - receita12, lotes: totMensal.lotes - lotes12 }

  // De onde vem: os 10 maiores clientes do mês e a divisão por responsável. A divisão é a de antes (só
  // clientes migrados); o que vier de conta ainda em abertura entra numa linha à parte, para fechar com o total.
  const top = maiores(clientes, c => c.receita_mes, 10)
  const resp = porResponsavel(migrados).filter(g => g.receitaMes > 0 || g.receita12m > 0).sort((a, b) => b.receitaMes - a.receitaMes || b.receita12m - a.receita12m)
  const emAbertura = clientes.filter(c => c.status !== 'Migrado')
  const abertura = { comReceita: emAbertura.filter(c => c.receita_mes > 0).length, receitaMes: emAbertura.reduce((s, c) => s + c.receita_mes, 0), receita12m: emAbertura.reduce((s, c) => s + c.receita_12m, 0), bovespaMes: emAbertura.reduce((s, c) => s + c.bovespa_mes, 0) }
  const temAbertura = abertura.receitaMes > 0 || abertura.receita12m > 0

  // Análises (recolhidas): valor do cliente, safras e receita por estado. O valor do cliente e as safras ficam só
  // com os lotes (os meses com operação contam só lotes; com o Bovespa da Genial a receita por mês inflaria).
  const migradosLotes = naoRecusaram.filter(c => c.status === 'Migrado')
  const semS44 = migradosLotes.some(c => c.receita_12m > 0) && migradosLotes.every(c => c.receita_total === 0)
  const ltv = valorDoCliente(migradosLotes)
  const ltvResp = valorPorGrupo(migradosLotes, c => c.responsavel ?? SEM_RESP)
  const ltvSafra = valorPorSafra(migradosLotes, 6)
  const porEstado = somarPorMomento(clientes)
  // Os textos do Bovespa nos cartões: na Genial, a regra; no BTG, que ele já está dentro
  const bovSoma = bov.soma && temBovespaCli
  const dicaBovespa = !temBovespaCli ? '' : bov.soma && bov.regra
    ? ` Soma também o Bovespa: ${textoRegraBovespa(bov.regra)}.`
    : ' O Bovespa (ações, FIIs, BDRs e opções) já está dentro: R$ 9 por day trade até o Fechamento; depois, o que o BTG pagou em BOLSA.'
  const n1 = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
  // Celular: a nota embaixo do gráfico e o nome da coluna "Clientes com receita" escrito depois do número
  const nota = notaDoGrafico({ incentivo: temIncentivo, parcial: proj.parcial, mesRef, ultimaData: proj.ultimaData })
  // Celular, tabela mês a mês: recuo da primeira coluna depois do Total (o "!" vence o px-1 da tabela)
  const aposTotal = 'max-md:pl-14!'
  const comReceitaTxt = (n: number) => (n === 1 ? 'cliente com receita' : 'clientes com receita')

  return (
    <>
      <PageHeader eyebrow={ctx.eyebrow} title="Receita" actions={<MesPicker valor={mesRef} />} />
      <PageBody>
        <Resumo frase={bov.soma && projGiro.metodo === 'sem-lotes' && receitaLotesMes <= 0 && bovespaMes > 0 ? fraseSoBovespa(mesRef, receitaMes) : fraseDaReceita(proj, receitaMes, bov.soma ? bovMesCli?.ultimoDia : null)} apoio={apoioDaReceita({ corretagem: corretagemMes, zeragem: zeragemMes, outras: fixaMes, bovespa: bov.soma ? bovespaMes : bovDe(mesRef), incentivo: doMes?.incentivo ?? 0 })} />

        {bov.regraInvalida && bov.extras.some(e => e.volume > 0) && (
          <Alert tone="warn">A regra do Bovespa em Parâmetros não se lê: a receita de Bovespa ficou de fora. Confira em Parâmetros, no cartão &quot;Bovespa, consórcio e seguro&quot;.</Alert>
        )}

        {/* com Bovespa, o "BMF · Bovespa" do primeiro cartão levaria o apoio dos dois cartões da frente a quatro linhas
            no celular: o primeiro fica na largura toda (DESIGN.md §8.5) */}
        <KpiRow cols={4} principalLargo={temBovespaCli}>
          <KpiCard destaque label={`Receita em ${mesCurto(mesRef)}`} value={rCurto(receitaMes)} delta={variacaoDe(proj, proj.receita, rCurto)}
            sub={temBovespaCli ? `BMF ${rCurto(receitaMes - bovespaMes)} · Bovespa ${rCurto(bovespaMes)}` : undefined}
            dica={[`Corretagem mais zeragem dos clientes no mês. Recusados ficam de fora; o incentivo da corretora não entra.${dicaBovespa}`, explicaComparacao(proj)].filter(Boolean).join(' ')} />
          {proj.parcial ? (
            <KpiCard label="Fecha em" value={rCurto(proj.receita.projetado)}
              delta={{ atual: proj.receita.projetado, anterior: proj.receita.anteriorTotal, rotulo: `vs ${mesCurto(mesAnt)} inteiro`, fmt: rCurto }}
              dica={`Previsão para o mês inteiro: a receita até agora, levada ao fim do mês pelo ritmo que os meses anteriores tinham neste mesmo ponto.${bovSoma ? ' O Bovespa do mês vai junto, no mesmo ritmo.' : ''}`} />
          ) : (
            <KpiCard label="Receita em 12 meses" value={rCurto(receita12)} valueClassName={receita12 >= 1_000_000 ? 'max-md:text-section' : undefined} sub={`${fmtNum(lotes12)} lotes${bovespa12 > 0 ? ` · Bovespa ${rCurto(bovespa12)}` : ''}`}
              dica={`Soma dos clientes cadastrados nos 12 meses até este mês. Lotes de contas sem cliente cadastrado ficam de fora; por isso pode ser menor que a soma dos meses do gráfico.${dicaBovespa}`} />
          )}
          <KpiCard label="R$ por lote" value={porLote != null ? n2(Math.round(porLote * 1000) / 1000) : TRACO}
            delta={porLote != null ? { atual: porLote, anterior: porLoteAnterior, rotulo: `vs ${mesCurto(mesAnt)}`, fmt: v => n2(Math.round(v * 1000) / 1000) } : null}
            dica={`${bovSoma ? 'Receita dos lotes do mês, sem o Bovespa,' : 'Receita do mês'} dividida pelos lotes do mês (${fmtNum(lotesMes)} lotes, ${fmtNum(zeradosMes)} contratos zerados). A tarifa média cadastrada é ${n2(Math.round(tarifaMedia * 100) / 100)}.`} />
          <KpiCard label="Clientes com receita" value={fmtNum(comReceita.length)} sub={`${fmtPct(migrados.length ? (comReceita.length / migrados.length) * 100 : 0, 0)} dos ${fmtNum(migrados.length)} migrados`}
            dica="Clientes com alguma receita no mês, comparados com todos os que já migraram." />
        </KpiRow>

        {/* celular: os três totais do subtítulo ficam na linha Total de "ver os números mês a mês" */}
        <Panel title="Receita por mês" subtitle={serie.length ? <span className="max-md:hidden">{`${rCurto(receitaDosMeses)} de ${mesCurto(serie[0].mes)} a ${mesCurto(mesRef)}${temBovespa ? ` (${rCurto(totMensal.bov)} de Bovespa)` : ''}, com ${fmtNum(totMensal.lotes)} lotes${temIncentivo ? `, mais ${rCurto(totMensal.inc)} de incentivo` : ''}.`}</span> : undefined}>
          {serie.length === 0 ? <p className="py-10 text-center text-dense text-fg-subtle">Sem receita lançada na janela.</p> : (
            <>
              {/* o Bovespa entra por último: a cor de cada série sai da posição dela, e assim as de hoje ficam */}
              <GraficoSeries
                dados={serie.map(l => ({ label: mesCurto(l.mes), corretagem: l.x?.receita_corretagem ?? 0, zeragem: l.x?.receita_zeragem ?? 0, fixa: fixaDe(l.x, l.bov), incentivo: l.x?.incentivo ?? 0, bovespa: l.bov }))}
                series={[
                  { key: 'corretagem', nome: 'Corretagem', tipo: 'bar' as const, empilhar: 'r' },
                  { key: 'zeragem', nome: 'Zeragem', tipo: 'bar' as const, empilhar: 'r' },
                  ...(temFixa ? [{ key: 'fixa', nome: 'Receita fixa', tipo: 'bar' as const, empilhar: 'r' }] : []),
                  ...(temIncentivo ? [{ key: 'incentivo', nome: 'Incentivo', tipo: 'bar' as const, empilhar: 'r' }] : []),
                  ...(temBovespa ? [{ key: 'bovespa', nome: 'Bovespa', tipo: 'bar' as const, empilhar: 'r' }] : []),
                ]}
                colorido formato="brl" altura={260}
              />
              {nota && <p className="mt-2 text-label text-fg-muted md:hidden">{nota}</p>}
              <Recolhido tamanho="linha" titulo="ver os números mês a mês">
                <div className="tbl-wrap">
                  <table className="tbl tbl-dense max-md:[&_td]:px-1 max-md:[&_th]:px-1">
                    {/* celular: nenhuma coluna some; a receita fixa e o incentivo ficam no lugar e os lotes vão para o fim, para o
                        Total não sair da primeira vista. A primeira coluna depois do Total leva um recuo que a empurra
                        inteira para fora da moldura: a primeira vista termina no Total e o resto só aparece inteiro
                        quando a pessoa arrasta (sem o recuo ficavam pedaços de algarismo na borda). O Bovespa (S67)
                        fica antes do Total no computador e logo depois dele no celular, como os lotes. */}
                    <thead><tr><th>Mês</th><th className="num col-p2">Lotes</th><th className="num">Corretagem</th><th className="num">Zeragem</th>{temFixa && <th className="num">Fixa</th>}{temBovespa && <th className="num max-md:hidden">Bovespa</th>}<th className="num">Total</th>{temBovespa && <th className={cn('num md:hidden', aposTotal)}>Bovespa</th>}{temIncentivo && <th className={cn('num', !temBovespa && aposTotal)}>Incentivo</th>}<th className={cn('num md:hidden', !temIncentivo && !temBovespa && aposTotal)}>Lotes</th></tr></thead>
                    <tbody>
                      {serie.map(l => (
                        <tr key={l.mes} className={cn(l.mes === mesRef && 'font-semibold')}>
                          <td>{mesCurto(l.mes)}</td><td className="num col-p2">{n0(l.x?.lotes)}</td><td className="num">{rCurto(l.x?.receita_corretagem)}</td><td className="num">{rCurto(l.x?.receita_zeragem)}</td>
                          {temFixa && <td className="num">{rCurto(fixaDe(l.x, l.bov))}</td>}{temBovespa && <td className="num max-md:hidden">{rCurto(l.bov)}</td>}<td className="num">{rCurto(totalDe(l))}</td>{temBovespa && <td className={cn('num md:hidden', aposTotal)}>{rCurto(l.bov)}</td>}{temIncentivo && <td className={cn('num', !temBovespa && aposTotal)}>{rCurto(l.x?.incentivo)}</td>}<td className={cn('num md:hidden', !temIncentivo && !temBovespa && aposTotal)}>{n0(l.x?.lotes)}</td>
                        </tr>
                      ))}
                      <tr className="total">
                        <td>Total</td><td className="num col-p2">{n0(totMensal.lotes)}</td><td className="num">{rCurto(totMensal.rc)}</td><td className="num">{rCurto(totMensal.rz)}</td>
                        {temFixa && <td className="num">{rCurto(totMensal.ra)}</td>}{temBovespa && <td className="num max-md:hidden">{rCurto(totMensal.bov)}</td>}<td className="num">{rCurto(receitaDosMeses)}</td>{temBovespa && <td className={cn('num md:hidden', aposTotal)}>{rCurto(totMensal.bov)}</td>}{temIncentivo && <td className={cn('num', !temBovespa && aposTotal)}>{rCurto(totMensal.inc)}</td>}<td className={cn('num md:hidden', !temIncentivo && !temBovespa && aposTotal)}>{n0(totMensal.lotes)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                {foraDosClientes.receita > 1 && (
                  <p className="mt-2 max-w-3xl text-label text-fg-muted">
                    A soma dos meses passa da soma por cliente ({rCurto(receita12)}) em {rCurto(foraDosClientes.receita)}{foraDosClientes.lotes > 0 ? ` e ${fmtNum(foraDosClientes.lotes)} lotes` : ''}: são lotes{bov.soma && temBovespa ? ' e negócios em ações' : ''} de contas sem cliente cadastrado ou de quem recusou, que não entram na tabela por cliente.{' '}
                    <Link href={`${base}/importar`} className="link">Ver as contas sem cliente</Link>
                  </p>
                )}
              </Recolhido>
            </>
          )}
        </Panel>

        <div className="grid gap-8 xl:grid-cols-2">
          {/* celular: os mesmos 10, na mesma ordem e com a mesma fatia, abrem a lista "Receita por cliente" */}
          <Panel className="max-md:hidden" title="De onde vem: os 10 maiores clientes" subtitle={top.itens.length ? `Juntos, ${fmtPct(top.pctJuntos, 0)} da receita de ${mesCurto(mesRef)}.` : undefined}>
            <div className="tbl-wrap">
              <table className="tbl tbl-dense">
                <thead><tr><th>Cliente</th><th className="num"><span className="md:hidden">Receita</span><span className="hidden md:inline">Receita no mês</span></th><th className="num"><span className="md:hidden">%</span><span className="hidden md:inline">% do total</span></th></tr></thead>
                <tbody>
                  {top.itens.length === 0 && <LinhaVazia colunas={3}>Sem receita no mês.</LinhaVazia>}
                  {top.itens.map(c => (
                    <tr key={c.cliente_id}>
                      <td className="max-w-[170px] truncate md:max-w-[260px]"><Link href={`${base}/clientes/${c.cliente_id}`} className="link font-medium">{c.nome}</Link></td>
                      {/* no celular só o número: a barrinha empurrava a tabela para fora da tela */}
                      <td className="num"><span className="md:hidden">{rCurto(c.valor)}</span><span className="hidden md:inline"><BarraCelula valor={c.valor} max={top.itens[0]?.valor ?? 0} fmt={rCurto} largura={64} /></span></td>
                      <td className="num">{fmtPct(c.pct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel title="De onde vem: por responsável" subtitle={<span className="max-md:hidden">Quem cuida dos clientes que geraram a receita do mês.</span>}>
            <div className="tbl-wrap">
              {/* celular: lista. A fatia vai embaixo do valor; quantos clientes e os 12 meses, na linha de apoio */}
              {/* Bovespa no mês: só quando algum cliente tem (na Genial já está dentro da receita do mês; no BTG também) */}
              <table className="tbl tbl-dense tbl-lista" style={LISTA}>
                <thead><tr><th>Responsável</th><th className="num col-p2">Clientes com receita</th><th className="num"><span className="md:hidden">Receita</span><span className="hidden md:inline">Receita no mês</span></th><th className="num"><span className="md:hidden">%</span><span className="hidden md:inline">% do total</span></th>{temBovespaCli && <th className="num col-p2">Bovespa no mês</th>}<th className="num col-p2">Receita 12 meses</th></tr></thead>
                <tbody>
                  {resp.length === 0 && !temAbertura && <LinhaVazia colunas={temBovespaCli ? 6 : 5}>Sem receita na janela.</LinhaVazia>}
                  {resp.map(g => (
                    <tr key={g.grupo}>
                      <td className="cel-titulo font-medium">{g.grupo}</td><td className={cn('num col-p2 cel-sub', !g.comReceita && 'vazio')} data-sufixo={nb(comReceitaTxt(g.comReceita))}>{n0(g.comReceita)}</td>
                      <td className="num cel-valor" data-rotulo={fatiaDoTotal(g.receitaMes, receitaMes)}>{rCurto(g.receitaMes)}</td><td className="num">{receitaMes ? fmtPct((g.receitaMes / receitaMes) * 100) : TRACO}</td>
                      {temBovespaCli && <td className={cn('num col-p2 cel-sub', !g.bovespaMes && 'vazio')} data-sufixo={nb('de Bovespa')}>{rCurto(g.bovespaMes ?? 0)}</td>}
                      <td className={cn('num col-p2 cel-sub', !g.receita12m && 'vazio')} data-sufixo={nb('em 12 meses')}>{rCurto(g.receita12m)}</td>
                    </tr>
                  ))}
                  {temAbertura && (
                    <tr>
                      <td className="muted cel-titulo">Contas em abertura</td><td className={cn('num col-p2 cel-sub', !abertura.comReceita && 'vazio')} data-sufixo={nb(comReceitaTxt(abertura.comReceita))}>{n0(abertura.comReceita)}</td>
                      <td className="num cel-valor" data-rotulo={fatiaDoTotal(abertura.receitaMes, receitaMes)}>{rCurto(abertura.receitaMes)}</td><td className="num">{receitaMes ? fmtPct((abertura.receitaMes / receitaMes) * 100) : TRACO}</td>
                      {temBovespaCli && <td className={cn('num col-p2 cel-sub', !abertura.bovespaMes && 'vazio')} data-sufixo={nb('de Bovespa')}>{rCurto(abertura.bovespaMes)}</td>}
                      <td className={cn('num col-p2 cel-sub', !abertura.receita12m && 'vazio')} data-sufixo={nb('em 12 meses')}>{rCurto(abertura.receita12m)}</td>
                    </tr>
                  )}
                  {(resp.length > 0 || temAbertura) && (
                    <tr className="total">
                      <td className="cel-titulo">Total</td><td className={cn('num col-p2 cel-sub', !comReceita.length && 'vazio')} data-sufixo={nb(comReceitaTxt(comReceita.length))}>{n0(comReceita.length)}</td>
                      <td className="num cel-valor">{rCurto(receitaMes)}</td><td className="num">{receitaMes ? '100,0%' : TRACO}</td>
                      {temBovespaCli && <td className={cn('num col-p2 cel-sub', !bovespaMes && 'vazio')} data-sufixo={nb('de Bovespa')}>{rCurto(bovespaMes)}</td>}
                      <td className={cn('num col-p2 cel-sub', !receita12 && 'vazio')} data-sufixo={nb('em 12 meses')}>{rCurto(receita12)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>

        <TabelaReceita clientes={compactar(clientes, CAMPOS_RECEITA_LINHA)} base={base} totalMes={top.total} resumoCelular={fraseDosMaiores(top.itens.length, top.pctJuntos, mesRef)}
          bovespa={temBovespaCli ? (bov.soma ? 'soma' : 'dentro') : undefined} />

        <Recolhido titulo="Análises" resumo="valor do cliente, safras de migração e receita por estado">
          <div className="grid gap-8 xl:grid-cols-2">
            <Panel title={<span className="inline-flex items-center gap-1.5">Valor do cliente<Dica texto={`Receita bruta de todo o histórico (corretagem, zeragem e avulsas, antes de repasse e impostos) dividida pelas migrações: quanto vale levar um cliente.${bov.soma && temBovespaCli ? ' Só os lotes: o Bovespa não entra aqui.' : ''}`} /></span>}>
              {semS44 ? <Alert tone="warn" className="mb-4">Receita no histórico ainda não disponível: rode o script S44 no banco.</Alert> : null}
              <dl className="grid grid-cols-2 gap-x-4 gap-y-4 text-dense">
                <div>
                  <dt className="label">Por migração</dt>
                  <dd className="mt-0.5 text-section font-semibold tabular-nums">{rCurto(ltv.ltvPorMigracao)}</dd>
                  <dd className="text-micro text-fg-muted">{fmtNum(ltv.migrados)} migrados, com quem nunca operou</dd>
                </div>
                <div>
                  <dt className="label">Por cliente que operou</dt>
                  <dd className="mt-0.5 text-section font-semibold tabular-nums">{rCurto(ltv.receitaPorClienteComGiro)}</dd>
                  <dd className="text-micro text-fg-muted">mediana {rCurto(ltv.medianaComGiro)} · {fmtNum(ltv.comGiro)} clientes</dd>
                </div>
                <div>
                  <dt className="label">Por mês com operação</dt>
                  <dd className="mt-0.5 text-section font-semibold tabular-nums">{rCurto(ltv.receitaPorMesAtivo)}</dd>
                  <dd className="text-micro text-fg-muted">vida média de {n1(ltv.mesesAtivosMedio)} meses com operação</dd>
                </div>
                <div>
                  <dt className="label">Receita no histórico</dt>
                  <dd className="mt-0.5 text-section font-semibold tabular-nums">{rCurto(ltv.receitaTotal)}</dd>
                  <dd className="text-micro text-fg-muted">desde o primeiro lote</dd>
                </div>
              </dl>
              <div className="tbl-wrap mt-4">
                {/* celular: "R$ 2.924,30 por mês com operação" vai sempre numa linha própria, embaixo de migrados e
                    operaram (no fim da fila ele partia em lugares diferentes de uma pessoa para outra). O número
                    da direita (hoje até R$ 1.659,74) cabe em 7rem, e a largura menor deixa essa linha caber inteira. */}
                <table className="tbl tbl-dense tbl-lista" style={LISTA}>
                  <thead><tr><th>Responsável</th><th className="num">Migrados</th><th className="num col-p2">Operaram</th><th className="num">Por migração</th><th className="num col-p2">Por mês com operação</th></tr></thead>
                  <tbody>
                    {ltvResp.map(g => (
                      <tr key={g.grupo}>
                        <td className="cel-titulo font-medium">{g.grupo}</td><td className={cn('num cel-sub', !g.migrados && 'vazio')} data-sufixo={nb(g.migrados === 1 ? 'migrado' : 'migrados')}>{n0(g.migrados)}</td>
                        <td className={cn('num col-p2 cel-sub', !g.comGiro && 'vazio')} data-sufixo={nb(g.comGiro === 1 ? 'operou' : 'operaram')}>{n0(g.comGiro)}</td>
                        <td className="num cel-valor" data-rotulo="por migração">{r0(g.ltvPorMigracao)}</td><td className={cn('num col-p2 cel-sub max-md:block! max-md:before:content-none!', !g.receitaPorMesAtivo && 'vazio')} data-sufixo="por mês com operação">{r0(g.receitaPorMesAtivo)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>

            <div className="min-w-0 space-y-8">
              {ltvSafra.length > 0 && (
                <Panel title={<span className="inline-flex items-center gap-1.5">Safras de migração<Dica texto="Quem migrou em cada mês e quanto já rendeu desde então. Safra recente ainda está rendendo: compare só safras com a mesma idade." /></span>}>
                  <div className="tbl-wrap">
                    <table className="tbl tbl-dense tbl-lista" style={LISTA_LARGA}>
                      <thead><tr><th>Migrou em</th><th className="num">Migrados</th><th className="num col-p2">Operaram</th><th className="num col-p2">Receita</th><th className="num">Por migração</th></tr></thead>
                      <tbody>
                        {ltvSafra.map(s => (
                          <tr key={s.safra}>
                            <td className="cel-titulo font-medium">{mesCurto(s.safra)}</td><td className={cn('num cel-sub', !s.migrados && 'vazio')} data-sufixo={nb(s.migrados === 1 ? 'migrado' : 'migrados')}>{n0(s.migrados)}</td>
                            <td className={cn('num col-p2 cel-sub', !s.comGiro && 'vazio')} data-sufixo={nb(s.comGiro === 1 ? 'operou' : 'operaram')}>{n0(s.comGiro)}</td>
                            <td className={cn('num col-p2 cel-sub', !s.receitaTotal && 'vazio')} data-sufixo={nb('de receita')}>{rCurto(s.receitaTotal)}</td><td className="num cel-valor" data-rotulo="por migração">{r0(s.ltvPorMigracao)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              )}

              <Panel title="Por estado do cliente" subtitle={<>Os grupos da tela Clientes<span className="max-md:hidden">; um clique abre a lista</span>.</>}>
                <div className="tbl-wrap">
                  {/* celular: a linha leva à lista de Clientes; o que o grupo quer dizer (no computador, a dica do link) vai embaixo do nome */}
                  <table className="tbl tbl-dense tbl-lista lista-abre" style={LISTA_LARGA}>
                    <thead><tr><th>Grupo</th><th className="num">Clientes</th><th className="num col-p2">Lotes 12 meses</th><th className="num">Receita 12 meses</th></tr></thead>
                    <tbody>
                      {porEstado.length === 0 && <LinhaVazia colunas={4} />}
                      {porEstado.map(l => (
                        <tr key={l.momento}>
                          <td className="cel-titulo whitespace-nowrap">
                            <Link href={`${base}/clientes?momento=${l.momento}`} className="link font-medium" title={MOMENTO_RESUMO[l.momento]}>{MOMENTO_GRUPO[l.momento]}</Link>
                            <span className="block text-label font-normal text-fg-muted md:hidden">{MOMENTO_RESUMO[l.momento]}</span>
                          </td>
                          <td className="num cel-sub" data-sufixo={nb(l.clientes === 1 ? 'cliente' : 'clientes')}>{n0(l.clientes)}</td><td className={cn('num col-p2 cel-sub', !l.lotes12m && 'vazio')} data-sufixo={nb('lotes em 12 meses')}>{n0(l.lotes12m)}</td>
                          <td className="num cel-valor" data-rotulo={l.receita12m ? 'em 12 meses' : undefined}>{rCurto(l.receita12m)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>

              <Panel title="Outros números do mês">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-4 text-dense md:grid-cols-3">
                  <div><dt className="label">Receita por cliente ativo</dt><dd className="mt-0.5 font-semibold tabular-nums">{ativos.length ? rCurto(receitaMes / ativos.length) : TRACO}</dd><dd className="text-micro text-fg-muted">mediana {rCurto(mediana(comReceita.map(c => c.receita_mes)))}</dd></div>
                  <div><dt className="label">Maior cliente</dt><dd className="mt-0.5 font-semibold tabular-nums">{maiorEmLotes && lotes12 ? fmtPct((maiorEmLotes.lotes_12m / lotes12) * 100, 0) : TRACO}</dd><dd className="text-micro text-fg-muted">dos lotes de 12 meses</dd></div>
                  <div>
                    <dt className="label">Lotes no mês</dt><dd className="mt-0.5 font-semibold tabular-nums">{fmtNum(lotesMes)}</dd>
                    <dd><DeltaPill delta={variacaoDe(proj, proj.lotes, fmtNum)} /></dd>
                    <dd className="text-micro text-fg-muted">{fmtNum(zeradosMes)} contratos zerados{proj.parcial ? ` · fecha em ${fmtNum(Math.round(proj.lotes.projetado))}` : ''}</dd>
                  </div>
                  <div><dt className="label">Tarifa média cadastrada</dt><dd className="mt-0.5 font-semibold tabular-nums">{n2(Math.round(tarifaMedia * 100) / 100)}</dd><dd className="text-micro text-fg-muted">R$ por lote</dd></div>
                  <div><dt className="label">Lançado até</dt><dd className="mt-0.5 font-semibold tabular-nums">{dataCurta(ultima)}</dd><dd className="text-micro text-fg-muted">último dia com lotes</dd></div>
                </dl>
              </Panel>
            </div>
          </div>
        </Recolhido>
      </PageBody>
    </>
  )
}
