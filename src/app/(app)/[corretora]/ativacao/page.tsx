export const dynamic = 'force-dynamic'

import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { getProfile } from '@/lib/auth/getProfile'
import { contexto, mesReferencia, type Params, type SearchParams } from '@/lib/gestao/pagina'
import { ativadosDoMesDeReferencia, dadosAtivados, dadosDaFila, dadosParaChamar, filaDoDiaNoBanco } from '@/lib/gestao/consultasAtivacao'
import { s71NoBanco } from '@/lib/gestao/consultasPrimeirosGiros'
import {
  ABAS_ATIVACAO, ABAS_DA_S73, ABA_PADRAO, CAMPOS_PARA_CHAMAR, FILTRO_SEM, FILTRO_TODOS, ROTULO_DA_ABA,
  abaAtivacao, ativacaoPadrao, ativadosNoMes, filtrarPerdidos, filtroAtivacao, grupoAtivacao, hrefAtivacao, opcoesDeAtivacao, situacaoAtivacao,
  type AbaAtivacao, type LinhaAtivado, type LinhaPerdido,
} from '@/lib/gestao/ativacao'
import { ehPessoa, listaDe, ultimoRegistroEmLote } from '@/lib/gestao/chamarHoje'
import { abaQueAbre, agendaDeRetornos, temFiltroNoEndereco } from '@/lib/gestao/filaDoDia'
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
import { FilaDoDia } from './FilaDoDia'
import { RetornosAgendados } from './RetornosAgendados'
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
// quem precisa ser chamado. Quando o cliente gira, ele sai da lista sozinho."). Cinco abas no endereço:
//  - Fila do dia (?aba=fila; S73): os clientes de hoje de uma pessoa, montados uma vez por dia e guardados no
//    banco, com os botões "Chamou e não respondeu", "Respondeu" e "Sem interesse / número errado";
//  - Para chamar (?aba=chamar): quem nunca operou, quem parou de operar e (S73) quem está em queda, em grupos
//    (chamar hoje, já chamados, para decidir), com os contatos da rodada e os botões "Registrar contato" e "Perdido";
//  - Retornos agendados (?aba=retornos; S73): quem volta a ser chamado, dia a dia;
//  - Ativados (?aba=ativados&mes=): quem saiu da lista porque operou, com o responsável na data, os
//    dias e os contatos até o giro e a comissão que o motor já tem;
//  - Perdidos (?aba=perdidos): quem foi marcado como "ninguém precisa mais chamar", com o "Desfazer".
// Sem ?aba=, a página abre na Fila do dia para quem entra com o próprio login (o filtro numa pessoa, nenhum filtro
// da lista no endereço, com a S73) e em Para chamar nos outros casos: a rotina automática abre a página com
// filtros no endereço e usa os botões de Para chamar (abaQueAbre, em filaDoDia.ts). Sem a S73, as duas abas novas
// não existem e o endereço delas abre Para chamar.
// O endereço manda: ?ativacao= é o responsável pela ativação (nome, "sem" ou "todos"; sem ele, quem está
// logado, se tiver cliente na lista); ?situacao=, ?busca=, ?grupo= e ?etapa= (S70) só existem em Para chamar;
// ?mes= só em Ativados e Perdidos. A lista de Para chamar é sempre a de hoje: usa o mês de referência da
// corretora (o da tela Clientes sem ?mes=), nunca o mês escolhido no endereço.
export default async function AtivacaoPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const ctx = await contexto(params, searchParams)
  const { corretora, base, q } = ctx
  // a aba do endereço; sem ?aba=, a aba que abre é decidida depois de ler a lista (o filtro sai dela)
  const abaPedida: AbaAtivacao | null = q.aba ? abaAtivacao(q.aba) : null
  const noEndereco = q.ativacao?.trim() || null
  const daLista = { situacao: situacaoAtivacao(q.situacao), busca: q.busca, grupo: grupoAtivacao(q.grupo), etapa: q.etapa }
  const filtroNoEndereco = temFiltroNoEndereco({ ativacao: noEndereco, situacao: q.situacao, busca: q.busca, grupo: q.grupo, etapa: q.etapa })
  // ?mes= só existe em Ativados e Perdidos: o link que vem de lá ainda o traz e ele sai do endereço aqui. A aba
  // pedida continua escrita (sem ela o endereço poderia abrir em outra aba); sem aba pedida, o endereço segue sem ela.
  if (q.mes != null && abaPedida !== 'ativados' && abaPedida !== 'perdidos') {
    redirect(hrefAtivacao(base, { aba: abaPedida ?? ABA_PADRAO, padrao: abaPedida ? null : ABA_PADRAO, ativacao: noEndereco, ...daLista }))
  }

  const mesPadrao = await mesReferencia(corretora)
  // A lista de hoje serve a todas as abas (dela saem os Perdidos, as opções do filtro e quem é o padrão do filtro)
  // e começa a ser lida já. A pergunta da S73 é a mesma que a lista faz (não vai ao banco duas vezes): ela diz se
  // a Fila do dia existe e se pode ser a aba que abre. O catch vazio é só para a promessa não ficar sem dono se
  // a pergunta falhar antes; o erro chega do mesmo jeito pelo await de baixo.
  const perfil = getProfile()
  const leLista = dadosParaChamar(corretora, mesPadrao)
  leLista.catch(() => {})
  const comS73 = await filaDoDiaNoBanco()
  // Os ativados do mês de referência (só o cartão de Para chamar usa) começam a ser lidos junto com a lista quando
  // já se sabe que a aba é Para chamar, e ninguém aqui espera por eles: quem espera é o cartão. Sem ?aba=, com a
  // S73 e sem filtro no endereço, a aba depende do filtro, e a leitura começa depois da lista.
  const chamarComCerteza = abaPedida === 'chamar' || (abaPedida == null && (filtroNoEndereco || !comS73))
  const eventosCedo = chamarComCerteza ? ativadosDoMesDeReferencia(corretora, mesPadrao) : null
  eventosCedo?.catch(() => {})
  const [lista, ativados, profile, temS71] = await Promise.all([
    leLista,
    abaPedida === 'ativados' ? dadosAtivados(corretora, ctx.mesRef, mesPadrao) : null,
    perfil,
    // a S71 só é lida na aba Ativados; nas outras, só o administrador pergunta se ela está no banco (para o aviso)
    abaPedida === 'ativados' ? null : perfil.then(p => (p?.role === 'admin' ? s71NoBanco() : null)),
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

  // a aba aberta: a do endereço ou, sem ela, a que abre (abaQueAbre); sem a S73, as abas novas viram Para chamar
  const pedidaOuPadrao = abaPedida ?? abaQueAbre({ comS73, filtro, filtroNoEndereco })
  const aba: AbaAtivacao = !comS73 && ABAS_DA_S73.includes(pedidaOuPadrao) ? ABA_PADRAO : pedidaOuPadrao
  const eventosDoMes = aba === 'chamar' ? eventosCedo ?? ativadosDoMesDeReferencia(corretora, mesPadrao) : null
  eventosDoMes?.catch(() => {})
  // a aba que o endereço sem ?aba= abriria com o que os links das abas levam (o responsável do endereço e o mês)
  const padraoDasAbas = abaQueAbre({ comS73, filtro, filtroNoEndereco: noEndereco != null })

  // a lista de quem está no filtro: os clientes da pessoa e, com uma pessoa no filtro, as contas novas que
  // ainda não têm responsável (listaDe). É o que a aba conta e o que vai para a tela.
  const paraChamar = listaDe(lista.paraChamar, filtro, lista.hoje)
  const mesNoEndereco = ctx.mesEscolhido ? ctx.mesRef.slice(0, 7) : null
  // até quando vão os registros feitos em nome de outra pessoa (os da automação), no dia e na hora de Brasília
  const ultimoLote = aba === 'chamar' ? ultimoRegistroEmLote(lista.registros, lista.responsaveis, filtro) : null
  const automacaoAte = ultimoLote ? { dia: diaBrasil(ultimoLote), hora: horaBrasil(new Date(ultimoLote)) } : null
  // S73: a fila de hoje da pessoa (montada aqui na primeira vez que alguém abre a aba no dia) e a agenda dos retornos
  const fila = aba === 'fila' ? await dadosDaFila(corretora, mesPadrao, filtro) : null
  const agenda = aba === 'retornos' ? agendaDeRetornos(paraChamar, lista.hoje, ehPessoa(filtro)) : null

  const descricao: Record<AbaAtivacao, string> = {
    fila: 'Os clientes para chamar hoje, montados uma vez por dia: primeiro os retornos vencidos, depois quem está na primeira tentativa, do mais crítico para o menos.',
    retornos: 'Quem volta a ser chamado e em que dia: pela cadência de não resposta, pela espera depois de quem respondeu ou pelo retorno combinado na ficha.',
    // com a S73, quem está em queda também está na lista (sem ela, o texto de sempre)
    chamar: comS73
      ? 'Quem precisa ser chamado: quem migrou e nunca operou, quem parou de operar e quem está em queda. Quando o cliente volta a operar, sai da lista sozinho.'
      : 'Quem precisa ser chamado até operar: quem migrou e nunca operou e quem parou de operar. Quando o cliente gira, sai da lista sozinho.',
    ativados: `Quem saiu da lista porque operou em ${mesLongo(ctx.mesRef)}: a primeira operação ou a volta depois de parado.`,
    perdidos: 'Quem foi tirado da lista porque ninguém precisa mais chamar. Dá para desfazer.',
  }
  // Ativados e Perdidos: responsável e mês na linha de mexer do cabeçalho (em Para chamar o responsável fica
  // com os outros filtros da lista). Em Perdidos o mês é opcional: sem ele, todas as marcas que ainda valem.
  // O rótulo vai inteiro: "Responsável" sozinho é o nome de outro filtro, o da tela Clientes ("Não confundir
  // com Assessor nem com Responsável do cliente").
  // Na Fila do dia e em Retornos agendados o seletor grava a aba junto: com ?ativacao= no endereço e sem ?aba=, a
  // página abriria em Para chamar.
  const responsavel = <SelectParam param="ativacao" valor={filtro} opcoes={opcoes} label="Responsável pela ativação" todos={null}
    junto={aba === 'fila' || aba === 'retornos' ? { aba } : undefined} />
  const acoes = aba === 'ativados'
    ? <>{responsavel}<MesPicker valor={ctx.mesRef} label="Mês" /></>
    : aba === 'perdidos'
      ? <>{responsavel}<SelectParam param="mes" valor={mesNoEndereco ?? ''} opcoes={mesesDosPerdidos(filtrarPerdidos(lista.perdidos, filtro), ctx.mesEscolhido ? ctx.mesRef : null)} label="Mês" todos="Todos os meses" /></>
      : aba === 'fila' || aba === 'retornos' ? responsavel : undefined

  return (
    <>
      <PageHeader eyebrow={ctx.eyebrow} title="Ativação" description={descricao[aba]} actions={acoes}>
        {/* o responsável do endereço segue de uma aba para a outra; o mês, só entre Ativados e Perdidos */}
        <Abas caminho={`${base}/ativacao`} query={{ ativacao: noEndereco, mes: aba === 'ativados' || aba === 'perdidos' ? mesNoEndereco : null }} valor={aba} padrao={padraoDasAbas} rotulo="Seções da ativação"
          opcoes={ABAS_ATIVACAO.filter(a => comS73 || !ABAS_DA_S73.includes(a)).map(a => ({ valor: a, label: ROTULO_DA_ABA[a], conta: a === 'chamar' ? fmtNum(paraChamar.length) : null }))} />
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
        {aba === 'fila' && fila && (
          <FilaDoDia key={`${filtro}|${lista.hoje}`} dados={fila} corretora={corretora} base={base} hoje={lista.hoje} filtro={filtro} usuario={lista.usuario}
            hrefChamarHoje={hrefAtivacao(base, { aba: 'chamar', padrao: null, ativacao: noEndereco, grupo: 'hoje' })}
            hrefRetornos={hrefAtivacao(base, { aba: 'retornos', ativacao: noEndereco })} />
        )}
        {aba === 'retornos' && agenda && (
          <RetornosAgendados dias={agenda} hoje={lista.hoje} pessoa={ehPessoa(filtro) ? filtro : null} base={base}
            hrefFila={ehPessoa(filtro) ? hrefAtivacao(base, { aba: 'fila', padrao: null, ativacao: noEndereco }) : null} />
        )}
        {aba === 'ativados' && ativados && <Ativados linhas={ativados.linhas} filtro={filtro} corretora={corretora} base={base} mes={ctx.mesRef} hoje={ativados.hoje} ateOGiro={ativados.ateOGiro} />}
        {/* antes da S63 o administrador vê só o aviso acima; os outros, a aba vazia */}
        {aba === 'perdidos' && !(lista.semS63 && admin) && (
          <Perdidos linhas={lista.perdidos} filtro={filtro} mes={ctx.mesEscolhido ? ctx.mesRef : null} corretora={corretora} base={base} hoje={lista.hoje} semMarcar={lista.semS63} />
        )}
        {/* um aviso só, no fim, para os scripts novos que ainda não rodaram: sem eles a parte nova fica desligada */}
        {admin && <ScriptsPendentes faltam={[
          ...(lista.semS69 ? [SCRIPTS_DA_ATIVACAO.s69] : []), ...(lista.semS70 ? [SCRIPTS_DA_ATIVACAO.s70] : []), ...(semS71 ? [SCRIPTS_DA_ATIVACAO.s71] : []),
          ...(lista.semS73 ? [SCRIPTS_DA_ATIVACAO.s73] : []),
        ]} />}
      </PageBody>
    </>
  )
}
