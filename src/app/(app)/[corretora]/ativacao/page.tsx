export const dynamic = 'force-dynamic'

import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { getProfile } from '@/lib/auth/getProfile'
import { contexto, mesReferencia, type Params, type SearchParams } from '@/lib/gestao/pagina'
import { ativadosDoMesDeReferencia, dadosAtivados, dadosParaChamar } from '@/lib/gestao/consultasAtivacao'
import { s71NoBanco } from '@/lib/gestao/consultasPrimeirosGiros'
import {
  ABAS_ATIVACAO, ABAS_DA_S73, ABA_PADRAO, CAMPOS_PARA_CHAMAR, FILTRO_SEM, FILTRO_TODOS, ROTULO_DA_ABA,
  abaAtivacao, ativacaoPadrao, ativadosNoMes, filtrarPerdidos, filtroAtivacao, grupoAtivacao, hrefAtivacao, opcoesDeAtivacao, situacaoAtivacao,
  type AbaAtivacao, type LinhaAtivado, type LinhaPerdido,
} from '@/lib/gestao/ativacao'
import { listaDe, ultimoRegistroEmLote } from '@/lib/gestao/chamarHoje'
import { etapaDoFiltro } from '@/lib/gestao/etapas'
import { mesCurto, mesLongo, type MesRef } from '@/lib/gestao/meses'
import { compactar } from '@/lib/compacto'
import { fmtNum } from '@/lib/format'
import { horaBrasil } from '@/lib/gestao/mensagens'
import { diaBrasil } from '@/lib/periodo'
import { normTexto } from '@/lib/texto'
import { PageBody, PageHeader } from '@/components/ui/PageHeader'
import { Alert } from '@/components/ui/Alert'
import { Abas } from '@/components/gestao/Abas'
import { MesPicker, SelectParam } from '@/components/gestao/Filtros'
import { ParaChamar } from './ParaChamar'
import { Ativados } from './Ativados'
import { Perdidos } from './Perdidos'
import { SCRIPTS_DA_ATIVACAO, ScriptsPendentes } from './ScriptsPendentes'

// Os meses que têm cliente marcado como perdido (com quantos), do mais novo para o mais antigo, mais o mês
// do endereço quando ele não tem nenhum: o seletor sempre mostra o que está valendo
function mesesDosPerdidos(perdidos: readonly Pick<LinhaPerdido, 'marcado_em'>[], escolhido: MesRef | null): { valor: string; label: string }[] {
  const conta = new Map<string, number>()
  for (const l of perdidos) { const m = l.marcado_em.slice(0, 7); conta.set(m, (conta.get(m) ?? 0) + 1) }
  if (escolhido && !conta.has(escolhido.slice(0, 7))) conta.set(escolhido.slice(0, 7), 0)
  return [...conta].sort((a, b) => b[0].localeCompare(a[0])).map(([m, n]) => ({ valor: m, label: `${mesCurto(`${m}-01`)} · ${fmtNum(n)}` }))
}

// O número do cartão "Ativados em <mês>" de Para chamar. É o único dado da aba padrão que precisa de todos os
// lotes operados do mês: chega depois da lista (Suspense), para a lista e a resposta de cada clique não
// esperarem por ele. `eventos` = a leitura que a página já começou, junto com a da lista.
// Se essa leitura falhar (um tempo esgotado nos lotes do mês, por exemplo), só o cartão fica sem o número:
// a lista de quem chamar e os botões continuam funcionando. O erro vai para o log do servidor.
async function AtivadosNoMes({ eventos, filtro, mes }: { eventos: Promise<LinhaAtivado[]>; filtro: string; mes: MesRef }) {
  let n: number | null = null
  try {
    n = ativadosNoMes(await eventos, { filtro, mes })
  } catch (e) {
    console.error('Ativação: não foi possível calcular os ativados do mês', e)
  }
  if (n == null) return <><span aria-hidden>—</span><span className="sr-only">não foi possível calcular agora</span></>
  return <>{fmtNum(n)}</>
}

// Ativação: a lista única de quem precisa ser chamado até operar (Lucas, 23/11/2026: "É a lista única de
// quem precisa ser chamado. Quando o cliente gira, ele sai da lista sozinho."). Três abas no endereço:
//  - Para chamar (padrão): quem nunca operou e quem parou de operar, em grupos (chamar hoje, já chamados,
//    para decidir), com os contatos da rodada e os botões "Registrar contato" e "Perdido";
//  - Ativados (?aba=ativados&mes=): quem saiu da lista porque operou, com o responsável na data, os
//    dias e os contatos até o giro e a comissão que o motor já tem;
//  - Perdidos (?aba=perdidos): quem foi marcado como "ninguém precisa mais chamar", com o "Desfazer".
// O endereço manda: ?ativacao= é o responsável pela ativação (nome, "sem" ou "todos"; sem ele, quem está
// logado, se tiver cliente na lista); ?situacao=, ?busca=, ?grupo= e ?etapa= (S70) só existem em Para chamar;
// ?mes= só nas outras duas. A lista de Para chamar é sempre a de hoje: usa o mês de referência da corretora (o
// da tela Clientes sem ?mes=), nunca o mês escolhido no endereço.
export default async function AtivacaoPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const ctx = await contexto(params, searchParams)
  const { corretora, base, q } = ctx
  // a Fila do dia e os Retornos agendados (S73) ganham tela na parte seguinte: até lá, o endereço deles abre Para chamar
  const pedida = abaAtivacao(q.aba)
  const aba: AbaAtivacao = ABAS_DA_S73.includes(pedida) ? ABA_PADRAO : pedida
  const noEndereco = q.ativacao?.trim() || null
  // Para chamar não tem mês: o link que vem das outras abas ainda o traz e ele sai do endereço aqui
  if (aba === 'chamar' && q.mes != null) redirect(hrefAtivacao(base, { ativacao: noEndereco, situacao: situacaoAtivacao(q.situacao), busca: q.busca, grupo: grupoAtivacao(q.grupo), etapa: q.etapa }))

  const mesPadrao = await mesReferencia(corretora)
  // Os ativados do mês de referência (só o cartão de Para chamar usa) começam a ser lidos já, junto com a
  // lista, e ninguém aqui espera por eles: quem espera é o cartão. O catch vazio é só para a promessa não
  // ficar sem dono se a lista falhar antes; o cartão recebe o erro do mesmo jeito.
  const eventosDoMes = aba === 'chamar' ? ativadosDoMesDeReferencia(corretora, mesPadrao) : null
  eventosDoMes?.catch(() => {})
  // a lista de hoje serve às três abas: dela saem os Perdidos, as opções do filtro e quem é o padrão do filtro
  const perfil = getProfile()
  const [lista, ativados, profile, temS71] = await Promise.all([
    dadosParaChamar(corretora, mesPadrao),
    aba === 'ativados' ? dadosAtivados(corretora, ctx.mesRef, mesPadrao) : null,
    perfil,
    // a S71 só é lida na aba Ativados; nas outras, só o administrador pergunta se ela está no banco (para o aviso)
    aba === 'ativados' ? null : perfil.then(p => (p?.role === 'admin' ? s71NoBanco() : null)),
  ])
  const admin = profile?.role === 'admin'
  const semS71 = ativados ? ativados.ateOGiro.semS71 : temS71 === false

  // "abre já filtrado em quem está logado, com opção de ver todos": o padrão é decidido aqui e aparece no
  // seletor; o que veio no endereço é casado com a grafia da opção (?ativacao=milena acha "Milena")
  const pedido = filtroAtivacao(q.ativacao, ativacaoPadrao(lista.usuario, lista.responsaveis, lista.paraChamar))
  const ehNome = normTexto(pedido) !== normTexto(FILTRO_TODOS) && normTexto(pedido) !== normTexto(FILTRO_SEM)
  const opcoes = opcoesDeAtivacao(lista.atendentes, [
    ...lista.paraChamar.map(l => l.ativador), ...lista.perdidos.map(l => l.responsavel),
    ...(ativados?.linhas ?? []).map(l => (l.responsavel != null && 'nome' in l.responsavel ? l.responsavel.nome : null)),
    ehNome ? pedido : null,
  ])
  const filtro = opcoes.find(o => normTexto(o.valor) === normTexto(pedido))?.valor ?? pedido

  // a lista de quem está no filtro: os clientes da pessoa e, com uma pessoa no filtro, as contas novas que
  // ainda não têm responsável (listaDe). É o que a aba conta e o que vai para a tela.
  const paraChamar = listaDe(lista.paraChamar, filtro, lista.hoje)
  const mesNoEndereco = ctx.mesEscolhido ? ctx.mesRef.slice(0, 7) : null
  // até quando vão os registros feitos em nome de outra pessoa (os da automação), no dia e na hora de Brasília
  const ultimoLote = aba === 'chamar' ? ultimoRegistroEmLote(lista.registros, lista.responsaveis, filtro) : null
  const automacaoAte = ultimoLote ? { dia: diaBrasil(ultimoLote), hora: horaBrasil(new Date(ultimoLote)) } : null

  const descricao: Record<AbaAtivacao, string> = {
    fila: 'Os clientes de hoje, montados uma vez por dia.',
    retornos: 'Quem volta a ser chamado, dia a dia.',
    chamar: 'Quem precisa ser chamado até operar: quem migrou e nunca operou e quem parou de operar. Quando o cliente gira, sai da lista sozinho.',
    ativados: `Quem saiu da lista porque operou em ${mesLongo(ctx.mesRef)}: a primeira operação ou a volta depois de parado.`,
    perdidos: 'Quem foi tirado da lista porque ninguém precisa mais chamar. Dá para desfazer.',
  }
  // Ativados e Perdidos: responsável e mês na linha de mexer do cabeçalho (em Para chamar o responsável fica
  // com os outros filtros da lista). Em Perdidos o mês é opcional: sem ele, todas as marcas que ainda valem.
  // O rótulo vai inteiro: "Responsável" sozinho é o nome de outro filtro, o da tela Clientes ("Não confundir
  // com Assessor nem com Responsável do cliente").
  const responsavel = <SelectParam param="ativacao" valor={filtro} opcoes={opcoes} label="Responsável pela ativação" todos={null} />
  const acoes = aba === 'ativados'
    ? <>{responsavel}<MesPicker valor={ctx.mesRef} label="Mês" /></>
    : aba === 'perdidos'
      ? <>{responsavel}<SelectParam param="mes" valor={mesNoEndereco ?? ''} opcoes={mesesDosPerdidos(filtrarPerdidos(lista.perdidos, filtro), ctx.mesEscolhido ? ctx.mesRef : null)} label="Mês" todos="Todos os meses" /></>
      : undefined

  return (
    <>
      <PageHeader eyebrow={ctx.eyebrow} title="Ativação" description={descricao[aba]} actions={acoes}>
        {/* o responsável do endereço segue de uma aba para a outra; o mês, só entre Ativados e Perdidos */}
        <Abas caminho={`${base}/ativacao`} query={{ ativacao: noEndereco, mes: aba === 'chamar' ? null : mesNoEndereco }} valor={aba} padrao={ABA_PADRAO} rotulo="Seções da ativação"
          opcoes={ABAS_ATIVACAO.filter(a => !ABAS_DA_S73.includes(a)).map(a => ({ valor: a, label: ROTULO_DA_ABA[a], conta: a === 'chamar' ? fmtNum(paraChamar.length) : null }))} />
      </PageHeader>
      <PageBody>
        {lista.semS63 && admin && aba !== 'ativados' && (
          <Alert tone="warn" title="Perdido ainda não ativado no banco">
            Rode a S63 no Supabase para marcar clientes como perdidos; até lá o botão “Perdido” não aparece e a aba Perdidos fica vazia.
          </Alert>
        )}
        {/* a chave remonta a lista quando muda o responsável do filtro ou o dia: a ordem guardada, as notas e
            o que foi feito na tela são da lista de uma pessoa, num dia */}
        {aba === 'chamar' && eventosDoMes && (
          <ParaChamar
            key={`${filtro}|${lista.hoje}`}
            linhas={compactar(paraChamar, CAMPOS_PARA_CHAMAR)} corretora={corretora} base={base} hoje={lista.hoje} mes={mesPadrao}
            ativadosNoMes={(
              <Suspense fallback={<><span className="skeleton inline-block h-6 w-10 rounded-sm align-middle" aria-hidden /><span className="sr-only">carregando</span></>}>
                <AtivadosNoMes eventos={eventosDoMes} filtro={filtro} mes={mesPadrao} />
              </Suspense>
            )}
            filtro={filtro} opcoes={opcoes} ativacaoNoEndereco={noEndereco} atendentes={lista.atendentes}
            situacaoInicial={situacaoAtivacao(q.situacao)} buscaInicial={q.busca ?? ''} grupoInicial={grupoAtivacao(q.grupo)} semPerdido={lista.semS63}
            automacaoAte={automacaoAte} lidaAs={horaBrasil(new Date())} semApoio={lista.semApoio} comResultado={!lista.semS69} comRespondeu={!lista.semS73}
            etapas={lista.etapas} etapaInicial={etapaDoFiltro(q.etapa, lista.etapas)}
          />
        )}
        {aba === 'ativados' && ativados && <Ativados linhas={ativados.linhas} filtro={filtro} corretora={corretora} base={base} mes={ctx.mesRef} hoje={ativados.hoje} ateOGiro={ativados.ateOGiro} />}
        {/* antes da S63 o administrador vê só o aviso acima; os outros, a aba vazia */}
        {aba === 'perdidos' && !(lista.semS63 && admin) && (
          <Perdidos linhas={lista.perdidos} filtro={filtro} mes={ctx.mesEscolhido ? ctx.mesRef : null} corretora={corretora} base={base} hoje={lista.hoje} semMarcar={lista.semS63} />
        )}
        {/* um aviso só, no fim, para os scripts novos que ainda não rodaram: sem eles a parte nova fica desligada */}
        {admin && <ScriptsPendentes faltam={[...(lista.semS69 ? [SCRIPTS_DA_ATIVACAO.s69] : []), ...(lista.semS70 ? [SCRIPTS_DA_ATIVACAO.s70] : []), ...(semS71 ? [SCRIPTS_DA_ATIVACAO.s71] : [])]} />}
      </PageBody>
    </>
  )
}
