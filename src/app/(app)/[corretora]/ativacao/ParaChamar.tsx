'use client'

// Ativação › Para chamar: a lista única de quem precisa ser chamado até operar (Lucas, 23/11/2026: "É a
// lista única de quem precisa ser chamado. Quando o cliente gira, ele sai da lista sozinho."). Em cima, a
// frase e os quatro cartões; embaixo, uma linha por cliente com a situação, o responsável pela ativação, os
// contatos da rodada e as duas ações.
// Os botões se chamam exatamente "Registrar contato" e "Perdido" ("a rotina automática vai usar"): texto à
// vista, sem aria-label por linha. Quem diz de qual cliente é o botão é o link do nome, na mesma linha.
// Pelo mesmo motivo nada aqui abre diálogo do navegador (confirm, alert): ele trava a rotina, que não tem
// como responder. A pergunta do segundo contato do dia é uma janela da própria página.
// "A linha atualiza na hora, sem recarregar a página": o que foi feito aqui (contato, perdido, troca de
// responsável) vale na tela enquanto os dados do servidor são os mesmos; quando o servidor manda a lista
// nova, que já traz a mudança, o que era daqui é esquecido (o mesmo jeito da Fila).
// Celular (DESIGN.md §8): o nome com o WhatsApp ao lado, uma linha de apoio (situação · responsável ·
// contatos) e os dois botões numa linha, meia largura cada; a busca fica à vista e os filtros sobem na folha.
import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { MessageCircle, PhoneCall, Search, X, XCircle } from 'lucide-react'
import { Panel } from '@/components/ui/Panel'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Alert } from '@/components/ui/Alert'
import { Select } from '@/components/ui/Input'
import { KpiCard, KpiRow } from '@/components/ui/Kpi'
import { Dica } from '@/components/ui/Dica'
import { FolhaCelular } from '@/components/ui/FolhaCelular'
import { useToast } from '@/components/ui/Toast'
import { buttonClasses } from '@/components/ui/buttonStyles'
import { Resumo } from '@/components/gestao/Resumo'
import { SelectParam } from '@/components/gestao/Filtros'
import { MotivoPerda } from '@/components/gestao/MotivoPerda'
import { LinhaVazia } from '@/components/gestao/Celulas'
import { registrarContato } from '@/lib/gestao/acoesFila'
import { marcarPerdido, trocarResponsavelAtivacao } from '@/lib/gestao/acoesAtivacao'
import {
  FILTRO_SEM, FILTRO_TODOS, SEM_RESPONSAVEL_PELA_ATIVACAO, abaAtivacao, aposContato, filtrarParaChamar, fraseParaChamar, hrefAtivacao, situacaoAtivacao,
  temContatoHoje, textoContatos, textoResponsavel, type LinhaParaChamar, type TipoNaLista,
} from '@/lib/gestao/ativacao'
import { MOTIVOS_PERDIDO_CLIENTE } from '@/lib/gestao/origens'
import { linkTelefone } from '@/lib/gestao/fila'
import { telefoneCurto } from '@/lib/gestao/listaClientes'
import { mesCurto, type MesRef } from '@/lib/gestao/meses'
import type { Corretora } from '@/lib/corretoras'
import { casaBusca, indexarBusca, lerBusca } from '@/lib/busca'
import { expandir, type Compacto } from '@/lib/compacto'
import { fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'
import { BotaoMostrarMais, CelulaSituacao, NAO_E_O_FUNIL, PASSO, contatosPorExtenso } from './partes'

const DICA_LISTA = 'Em cima fica quem ainda não teve contato nesta rodada, de quem espera há mais tempo para quem entrou agora; depois, quem teve o último contato há mais tempo. Quem recebe um contato agora continua no lugar até a página ser aberta de novo. Quando o cliente opera, sai da lista sozinho e aparece em Ativados.'
const DICA_RESPONSAVEL = 'É o campo Campanha de ativação da ficha (a coluna Ativação em Clientes): quem chama o cliente e de quem é a comissão da ativação quando ele operar. Não é o Assessor nem o Responsável do cliente.'
// a regra dos contatos da rodada (contatosDaRodada): quem nunca operou está na primeira rodada e leva todos
const DICA_CONTATOS = 'Os contatos da rodada atual: para quem nunca operou, todos os já feitos com o cliente nesta corretora; para quem parou, só os de depois do último giro. O total de contatos do cliente continua na ficha.'
const DICA_ATIVADOS_NO_MES = `Clientes que operaram pela primeira vez ou voltaram a operar depois de parados, no mês, contados por quem era o responsável pela ativação no dia do giro. ${NAO_E_O_FUNIL}`
const ROTULO_SITUACAO: Record<TipoNaLista, string> = { nunca: 'Nunca operaram', parou: 'Pararam de operar' }
const clientes = (n: number) => `${fmtNum(n)} ${n === 1 ? 'cliente' : 'clientes'}`
// link dentro da frase da lista vazia: no celular o toque pega uma área maior que a palavra
const LINK_NO_VAZIO = 'link after:absolute after:-inset-3 md:after:hidden'

// O que foi feito nesta tela desde que o servidor mandou a lista (`base` = a lista que ele mandou): contatos
// registrados, quem foi marcado como perdido e quem trocou de responsável. Vale só enquanto a lista é a mesma.
type Aqui = { base: unknown; contatos: Map<string, number>; perdidos: Set<string>; ativador: Map<string, string> }
const nadaAqui = (base: unknown): Aqui => ({ base, contatos: new Map(), perdidos: new Set(), ativador: new Map() })

type FiltrosDaLista = { situacao: TipoNaLista | ''; busca: string }

// Situação e busca como estão no endereço, lidas no navegador: no botão voltar o Next reaproveita a página
// com as propriedades antigas, mas o endereço é o restaurado. Só vale quando o endereço já é o desta aba
// (ao chegar por um link, ele ainda é o da tela anterior e vale o que o servidor mandou).
function filtrosDoEndereco(base: string): FiltrosDaLista | null {
  if (typeof window === 'undefined') return null
  try {
    if (window.location.pathname !== `${base}/ativacao`) return null
    const p = new URLSearchParams(window.location.search)
    if (abaAtivacao(p.get('aba')) !== 'chamar') return null
    return { situacao: situacaoAtivacao(p.get('situacao')), busca: p.get('busca') ?? '' }
  } catch {
    return null
  }
}

// "Guarde os filtros na URL, como nas outras telas": a situação e a busca filtram no navegador e vão para o
// endereço sem navegar nem recarregar (um instante depois da última mudança e no começo de qualquer clique,
// antes de um link sair da tela). Os outros parâmetros do endereço ficam como estão.
// O router do Next precisa saber do endereço novo (replaceState sem o estado interno dele: é a forma que a
// documentação do Next dá). Sem isso ele continua com o endereço antigo: trocar o responsável tirava a
// situação e a busca do endereço com a tela ainda filtrada, e cada "Registrar contato" devolvia o endereço
// antigo e somava uma entrada no histórico (um "voltar" a mais por contato). Só no clique em um link o
// endereço é trocado por fora do router, como em Clientes e Leads, para a navegação que começa ali não ser
// cancelada.
function useFiltrosNoEndereco({ situacao, busca }: FiltrosDaLista) {
  useEffect(() => {
    const caminho = window.location.pathname
    const gravar = (peloRouter: boolean) => {
      try {
        if (window.location.pathname !== caminho) return   // já saiu da tela
        const url = new URL(window.location.href)
        if (abaAtivacao(url.searchParams.get('aba')) !== 'chamar') return
        const termo = busca.trim()
        if (situacao) url.searchParams.set('situacao', situacao); else url.searchParams.delete('situacao')
        if (termo) url.searchParams.set('busca', termo); else url.searchParams.delete('busca')
        const novo = `${url.pathname}${url.search}${url.hash}`
        if (novo === `${window.location.pathname}${window.location.search}${window.location.hash}`) return
        window.history.replaceState(peloRouter ? null : { ...(window.history.state ?? {}) }, '', novo)
      } catch { /* o endereço fica como está */ }
    }
    const t = setTimeout(() => gravar(true), 500)
    const noClique = (e: MouseEvent) => gravar(!(e.target instanceof Element && e.target.closest('a[href]')))
    document.addEventListener('click', noClique, true)
    return () => { clearTimeout(t); document.removeEventListener('click', noClique, true) }
  }, [situacao, busca])
}

export function ParaChamar({ linhas: compacto, ativadosNoMes, perdidosNoMes, corretora, base, hoje, mes, filtro, opcoes, ativacaoNoEndereco, atendentes, situacaoInicial, buscaInicial, semPerdido }: {
  linhas: Compacto<LinhaParaChamar>   // a lista de hoje, na ordem padrão, já no filtro de responsável
  ativadosNoMes: ReactNode            // o número do cartão "Ativados em <mês>": vem pronto do servidor e chega depois da lista
  perdidosNoMes: number               // marcados como perdidos no mês de referência, no filtro de responsável
  corretora: Corretora
  base: string
  hoje: string
  mes: MesRef                         // o mês de referência da corretora (o da tela Clientes), nunca o de ?mes=
  filtro: string                      // responsável pela ativação que está valendo: nome, "sem" ou "todos"
  opcoes: { valor: string; label: string }[]
  ativacaoNoEndereco: string | null   // o que veio em ?ativacao= (vai junto nos links para as outras abas)
  atendentes: string[]                // quem pode ser responsável pela ativação (Parâmetros › Responsáveis)
  situacaoInicial: TipoNaLista | ''
  buscaInicial: string
  semPerdido: boolean                 // a S63 ainda não rodou: sem o botão "Perdido"
}) {
  const router = useRouter()
  const { avisar } = useToast()
  const doServidor = useMemo(() => expandir(compacto), [compacto])

  const [inicio] = useState<FiltrosDaLista>(() => filtrosDoEndereco(base) ?? { situacao: situacaoInicial, busca: buscaInicial })
  const [situacao, setSituacao] = useState(inicio.situacao)
  const [busca, setBusca] = useState(inicio.busca)
  useFiltrosNoEndereco({ situacao, busca })
  // quantas linhas aparecem: volta para o primeiro passo quando muda o responsável (vem do servidor) ou um filtro daqui
  const [limiteDe, setLimiteDe] = useState({ filtro, n: PASSO })
  const limite = limiteDe.filtro === filtro ? limiteDe.n : PASSO

  const [aquiDe, setAquiDe] = useState<Aqui>(() => nadaAqui(compacto))
  const aqui = aquiDe.base === compacto ? aquiDe : null
  const mexerAqui = (baseNoClique: unknown, fn: (a: Aqui) => Aqui) => setAquiDe(a => fn(a.base === baseNoClique ? a : nadaAqui(baseNoClique)))
  // A lista vem do servidor com quem espera há mais tempo em cima. Depois de um contato, a linha desceria
  // para o fim e sumiria da vista de quem acabou de clicar: a ordem em que a tela estava no clique fica
  // valendo até a página ser aberta de novo (ou o responsável do filtro mudar).
  const [ordemFixa, setOrdemFixa] = useState<{ filtro: string; ids: string[] } | null>(null)

  const [salvando, setSalvando] = useState<Set<string>>(() => new Set())
  const [notas, setNotas] = useState<Record<string, string>>({})
  // "com nota opcional" vale também no celular. Ali o campo fica recolhido para a linha não crescer: "+ nota",
  // ao lado dos contatos, abre o campo da linha em cima dos dois botões, já com o cursor nele.
  const [notaAberta, setNotaAberta] = useState<string | null>(null)
  const camposDeNota = useRef(new Map<string, HTMLInputElement>())
  useEffect(() => { if (notaAberta) camposDeNota.current.get(notaAberta)?.focus() }, [notaAberta])
  // o cliente que já tem contato de hoje e espera a resposta de "Registrar outro?"
  const [repetindo, setRepetindo] = useState<LinhaParaChamar | null>(null)
  const [perdendo, setPerdendo] = useState<LinhaParaChamar | null>(null)
  const [motivo, setMotivo] = useState('')
  const [fechando, setFechando] = useState(false)
  const [erroPerda, setErroPerda] = useState<string | null>(null)
  const [trocando, setTrocando] = useState<LinhaParaChamar | null>(null)
  const [novoNome, setNovoNome] = useState('')
  const [salvandoTroca, setSalvandoTroca] = useState(false)
  const [erroTroca, setErroTroca] = useState<string | null>(null)

  // a lista do servidor com o que foi feito aqui, na ordem que está valendo e dentro do filtro de responsável
  // (quem acabou de passar para outra pessoa sai da lista de quem está no filtro)
  const doFiltro = useMemo(() => {
    let lista = doServidor
    if (aqui) {
      lista = []
      for (const l of doServidor) {
        if (aqui.perdidos.has(l.cliente_id)) continue
        let x = l
        // a ação devolve o total histórico do cliente; na rodada, cada contato daqui soma um
        for (let i = aqui.contatos.get(l.cliente_id) ?? 0; i > 0; i--) x = aposContato(x, hoje)
        const novo = aqui.ativador.get(l.cliente_id)
        lista.push(novo ? { ...x, ativador: novo } : x)
      }
    }
    if (ordemFixa && ordemFixa.filtro === filtro) {
      const lugar = new Map(ordemFixa.ids.map((id, i) => [id, i]))
      const de = (l: LinhaParaChamar) => lugar.get(l.cliente_id) ?? -1   // quem entrou na lista depois vem em cima (entre eles, na ordem do servidor), não atrás do "mostrar mais"
      lista = [...lista].sort((a, b) => de(a) - de(b))
    }
    return filtrarParaChamar(lista, filtro)
  }, [doServidor, aqui, ordemFixa, filtro, hoje])

  // busca pelo nome ou pelo telefone, no navegador
  const indice = useMemo(() => new Map(doServidor.map(l => [l.cliente_id, indexarBusca({ textos: [l.nome], telefones: [l.telefone] })])), [doServidor])
  const filtradas = useMemo(() => {
    const termo = lerBusca(busca)
    return filtrarParaChamar(doFiltro, filtro, situacao).filter(l => { if (!termo) return true; const ix = indice.get(l.cliente_id); return !!ix && casaBusca(termo, ix) })
  }, [doFiltro, filtro, situacao, busca, indice])
  const visiveis = filtradas.slice(0, limite)

  // A frase e os cartões seguem o responsável do filtro, não a situação nem a busca, e acompanham o que foi feito aqui
  const total = doFiltro.length
  const nunca = doFiltro.filter(l => l.tipo === 'nunca').length
  const semContato = doFiltro.filter(l => l.contatos === 0).length
  const resumo = fraseParaChamar({ linhas: doFiltro, filtro, corretora })
  // quem foi marcado aqui entra na conta do mês antes de o servidor responder
  const perdidosDoMes = perdidosNoMes + (aqui && hoje.slice(0, 7) === mes.slice(0, 7) ? aqui.perdidos.size : 0)
  // "responsável" sozinho é outro campo na tela Clientes (o Responsável do cliente): fora da coluna vai o nome inteiro
  const quem = filtro === FILTRO_TODOS ? 'a lista inteira' : filtro === FILTRO_SEM ? SEM_RESPONSAVEL_PELA_ATIVACAO : `com ${filtro}`

  const escolherSituacao = (v: TipoNaLista | '') => { setSituacao(v); setLimiteDe({ filtro, n: PASSO }) }
  const escolherBusca = (v: string) => { setBusca(v); setLimiteDe({ filtro, n: PASSO }) }
  const limpar = () => { setSituacao(''); setBusca(''); setLimiteDe({ filtro, n: PASSO }) }
  // "com opção de ver todos": todos vai escrito no endereço, porque sem o parâmetro a tela abre em quem está logado
  const verTodos = () => router.push(hrefAtivacao(base, { ativacao: FILTRO_TODOS, situacao, busca }))

  // `outroHoje` = a pessoa já respondeu "Registrar outro" na janela do segundo contato do dia
  const registrar = async (l: LinhaParaChamar, outroHoje = false) => {
    const id = l.cliente_id
    if (salvando.has(id)) return
    // "Já tem contato de hoje. Registrar outro?": a pergunta abre na página, não no diálogo do navegador
    if (!outroHoje && temContatoHoje(l, hoje)) { setRepetindo(l); return }
    setRepetindo(null)
    const baseNoClique = compacto
    setOrdemFixa({ filtro, ids: doFiltro.map(x => x.cliente_id) })
    setSalvando(s => new Set(s).add(id))
    // o mesmo registro do botão "Registrar contato" da ficha: a data de hoje, no nome de quem está logado
    const r = await registrarContato({ tipo: 'cliente', id, corretora }, { nota: notas[id] ?? '' })
    setSalvando(s => { const n = new Set(s); n.delete(id); return n })
    if (!r.ok) { avisar({ titulo: 'Não consegui registrar o contato', detalhe: r.erro, tom: 'loss' }); return }
    mexerAqui(baseNoClique, a => ({ ...a, contatos: new Map(a.contatos).set(id, (a.contatos.get(id) ?? 0) + 1) }))
    setNotas(n => { const resto = { ...n }; delete resto[id]; return resto })
    setNotaAberta(a => (a === id ? null : a))
    avisar({ titulo: `Contato registrado · ${l.nome}`, detalhe: `${fmtNum(l.contatos + 1)}º contato desta rodada.`, tom: 'gain' })
  }

  const abrirPerda = (l: LinhaParaChamar) => { setPerdendo(l); setMotivo(''); setErroPerda(null) }
  const perder = async () => {
    if (!perdendo) return
    const l = perdendo, baseNoClique = compacto
    setFechando(true); setErroPerda(null)
    const r = await marcarPerdido(corretora, l.cliente_id, motivo.trim() || null)
    setFechando(false)
    if (!r.ok) { setErroPerda(r.erro); return }
    mexerAqui(baseNoClique, a => ({ ...a, perdidos: new Set(a.perdidos).add(l.cliente_id) }))
    avisar({ titulo: `Marcado como perdido · ${l.nome}`, detalhe: 'Saiu da lista. Dá para desfazer na aba Perdidos.', tom: 'neutral' })
    setPerdendo(null); setMotivo('')
  }

  const abrirTroca = (l: LinhaParaChamar) => { setTrocando(l); setNovoNome(l.ativador ?? ''); setErroTroca(null) }
  const trocar = async () => {
    if (!trocando || !novoNome) return
    const l = trocando, baseNoClique = compacto
    setSalvandoTroca(true); setErroTroca(null)
    const r = await trocarResponsavelAtivacao(corretora, l.cliente_id, novoNome)
    setSalvandoTroca(false)
    // a recusa da trava da comissão aparece como veio ("… já tem ativação deste cliente …; trocar agora pode apagar essa comissão")
    if (!r.ok) { setErroTroca(r.erro); return }
    mexerAqui(baseNoClique, a => ({ ...a, ativador: new Map(a.ativador).set(l.cliente_id, r.dados.ativador) }))
    // nenhuma conta gravada = no banco já era essa pessoa (a tela estava atrasada): não dizer que trocou
    if (r.dados.contas === 0) avisar({ titulo: `Já era ${r.dados.ativador} · ${l.nome}`, detalhe: 'Nada mudou no responsável pela ativação.', tom: 'neutral' })
    else avisar({ titulo: `${l.ativador ? 'Responsável trocado' : 'Responsável atribuído'} · ${l.nome}`, detalhe: `Responsável pela ativação: ${r.dados.ativador}.`, tom: 'gain' })
    setTrocando(null)
  }
  // o seletor começa em quem está no campo hoje, mesmo que a pessoa já não esteja entre os atendentes
  const nomesDaTroca = trocando?.ativador && !atendentes.includes(trocando.ativador) ? [trocando.ativador, ...atendentes] : atendentes

  // a etiqueta do filtro no celular usa o nome da coluna em Clientes ("Ativação"), que é este mesmo campo
  const rotuloFiltro = filtro === FILTRO_SEM ? 'Sem responsável pela ativação' : `Ativação: ${filtro}`
  const ligados = (filtro !== FILTRO_TODOS ? 1 : 0) + (situacao ? 1 : 0)
  const tituloLista = filtradas.length === total ? `${clientes(total)} para chamar` : `${fmtNum(filtradas.length)} de ${fmtNum(total)} para chamar`

  return (
    <>
      <Resumo frase={resumo.frase} apoio={resumo.apoio} />

      <KpiRow cols={4}>
        <KpiCard label="Na lista hoje" value={fmtNum(total)} sub={quem}
          dica="Clientes com a conta migrada que nunca operaram ou pararam de operar (os cartões Nunca operaram e Inativos e a etiqueta Parou há X dias da tela Clientes), sem os marcados como perdidos." />
        <KpiCard label="Sem nenhum contato" value={fmtNum(semContato)} tone={semContato > 0 ? 'warn' : 'neutral'} sub={`de ${fmtNum(total)} na lista`} dica={DICA_CONTATOS} />
        {/* o Funil › Calendário tem um cartão com este mesmo nome e outra regra: o "i" avisa que os números não batem */}
        <KpiCard label={`Ativados em ${mesCurto(mes)}`} value={ativadosNoMes}
          sub={<Link href={hrefAtivacao(base, { aba: 'ativados', ativacao: ativacaoNoEndereco })} className="link relative after:absolute after:-inset-3">ver na aba Ativados</Link>}
          dica={DICA_ATIVADOS_NO_MES} />
        <KpiCard label={`Perdidos em ${mesCurto(mes)}`} value={fmtNum(perdidosDoMes)}
          sub={<Link href={hrefAtivacao(base, { aba: 'perdidos', ativacao: ativacaoNoEndereco, mes })} className="link relative after:absolute after:-inset-3">ver na aba Perdidos</Link>}
          dica="Clientes marcados como perdidos no mês e que continuam assim: ninguém precisa mais chamar. Se o cliente operar, a marca cai sozinha." />
      </KpiRow>

      <Panel title={<span className="inline-flex items-center gap-1.5">{tituloLista}<Dica texto={DICA_LISTA} /></span>}>
        {/* Uma barra só. No computador os campos ficam em linha; no celular, a busca e o botão "Filtros" numa
            linha e os outros campos, os mesmos, sobem na folha */}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex w-full items-center gap-2 md:contents">
            <label className="relative w-full sm:w-auto max-md:min-w-0 max-md:flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
              <input className="field-sm w-full pl-8 md:w-56" placeholder="Nome ou telefone" value={busca} onChange={e => escolherBusca(e.target.value)} aria-label="Buscar" />
            </label>
            <FolhaCelular ativos={ligados} concluir={`Ver ${clientes(filtradas.length)}`} className="md:contents" botaoClassName="min-h-[44px]!">
              {/* o responsável vem do servidor (o padrão é quem está logado) e troca pelo endereço */}
              <SelectParam param="ativacao" valor={filtro} opcoes={opcoes} label="Responsável pela ativação" todos={null} className="max-md:[&>select]:max-w-none" />
              <label className="flex flex-wrap items-center gap-2">
                <span className="label whitespace-nowrap">Situação</span>
                <select className="field-sm" value={situacao} onChange={e => escolherSituacao(situacaoAtivacao(e.target.value))}>
                  <option value="">Todas</option>
                  <option value="nunca">{ROTULO_SITUACAO.nunca} · {fmtNum(nunca)}</option>
                  <option value="parou">{ROTULO_SITUACAO.parou} · {fmtNum(total - nunca)}</option>
                </select>
              </label>
            </FolhaCelular>
          </div>
          {/* só no celular: filtro ligado aparece fora da folha, como etiqueta que se tira com um toque */}
          {filtro !== FILTRO_TODOS && (
            <button type="button" className="chip max-w-full whitespace-normal text-left md:hidden" data-active="true" aria-label={`Tirar o filtro ${rotuloFiltro}`} onClick={verTodos}>
              {rotuloFiltro}<X className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </button>
          )}
          {situacao && (
            <button type="button" className="chip md:hidden" data-active="true" aria-label={`Tirar o filtro ${ROTULO_SITUACAO[situacao]}`} onClick={() => escolherSituacao('')}>
              {ROTULO_SITUACAO[situacao]}<X className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </button>
          )}
          {(situacao || busca) && <button type="button" className="link text-label max-md:inline-flex max-md:min-h-11 max-md:items-center max-md:px-1" onClick={limpar}>limpar</button>}
        </div>

        <div className="tbl-wrap max-h-[70vh]">
          <table className="tbl tbl-dense tbl-lista">
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Situação</th>
                {/* abaixo de 1280 px a coluna leva o nome curto que ela tem em Clientes ("Ativação"), para a tabela caber */}
                <th><span className="inline-flex items-center gap-1"><span className="xl:hidden">Ativação</span><span className="max-xl:hidden">Responsável pela ativação</span><Dica texto={DICA_RESPONSAVEL} /></span></th>
                <th><span className="inline-flex items-center gap-1">Contatos<Dica texto={DICA_CONTATOS} /></span></th>
                <th className="text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.length === 0 && (
                <LinhaVazia colunas={5}>
                  {total > 0
                    ? <>Nenhum cliente com essa busca ou situação. <button type="button" className={LINK_NO_VAZIO} onClick={limpar}>Limpar</button> para ver os {fmtNum(total)} da lista.</>
                    : filtro === FILTRO_TODOS
                      ? 'Ninguém para chamar agora. Quem migrar sem operar ou parar de operar aparece aqui sozinho.'
                      : <>{filtro === FILTRO_SEM ? `Nenhum cliente ${SEM_RESPONSAVEL_PELA_ATIVACAO} para chamar.` : `${filtro} não tem ninguém para chamar.`} <button type="button" className={LINK_NO_VAZIO} onClick={verTodos}>Ver a lista inteira</button>.</>}
                </LinhaVazia>
              )}
              {visiveis.map(l => {
                const wa = linkTelefone(l.telefone)
                const gravando = salvando.has(l.cliente_id)
                // celular: o campo da nota só aparece na linha em que foi aberto ou em que já se escreveu (mesmo que a
                // pessoa apague tudo: o campo não some debaixo do dedo; só sai quando o contato é registrado)
                const notaAVista = notaAberta === l.cliente_id || l.cliente_id in notas
                return (
                  <tr key={l.cliente_id} data-linha={l.cliente_id}>
                    {/* o nome abre a ficha; o WhatsApp é um alvo próprio (no celular, um botão ao lado do nome) */}
                    {/* em tablet em pé (768 a 1023 px) a coluna do nome fica mais curta, para as cinco caberem */}
                    <td className="cel-titulo md:max-lg:max-w-[176px] lg:max-w-[240px]">
                      <div className="max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center max-md:gap-x-3">
                        <Link href={`${base}/clientes/${l.cliente_id}`} className="link font-medium md:block md:truncate max-md:flex max-md:min-h-11 max-md:items-center">{l.nome}</Link>
                        <div className="flex items-center gap-1.5 md:mt-0.5">
                          {/* o número só de 1024 px em diante: em tablet em pé a coluna é curta e fica só o atalho */}
                          <span className="whitespace-nowrap text-micro tabular-nums text-fg-muted max-lg:hidden">{telefoneCurto(l.telefone) ?? 'sem telefone'}</span>
                          {wa
                            ? <a href={wa} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp de ${l.nome}`}
                                className={buttonClasses('ghost', 'xs', 'md:h-6 md:gap-1 md:px-1.5 md:text-micro max-md:h-11 max-md:gap-1.5 max-md:border-line-strong max-md:px-3 max-md:text-dense! max-md:text-fg')}>
                                <MessageCircle className="h-3.5 w-3.5 max-md:h-4 max-md:w-4" aria-hidden /><span>WhatsApp</span>
                              </a>
                            : <span className="text-label font-normal text-fg-muted max-lg:whitespace-nowrap lg:hidden">sem telefone</span>}
                        </div>
                      </div>
                    </td>
                    <CelulaSituacao linha={l} hoje={hoje} />
                    {/* celular: "ativação Milena", o nome que este campo tem em Clientes ("resp." é o rótulo do
                        Responsável do cliente, que é outro campo: "Não confundir"). Computador abaixo de 1280 px: o
                        "trocar" desce para baixo do nome, para a coluna ficar da largura do nome */}
                    <td className="cel-sub whitespace-nowrap" data-rotulo={l.ativador ? 'ativação' : undefined}>
                      <span className={l.ativador ? 'font-medium' : 'text-fg-muted'}>{textoResponsavel(l.ativador)}</span>
                      <button type="button" className="link ml-2 text-label after:absolute after:-inset-x-2 after:-inset-y-3 md:after:hidden md:max-xl:ml-0 md:max-xl:block" onClick={() => abrirTroca(l)}
                        aria-label={`${l.ativador ? 'Trocar' : 'Atribuir'} o responsável pela ativação de ${l.nome}`}>{l.ativador ? 'trocar' : 'atribuir'}</button>
                    </td>
                    <td className={cn('cel-sub whitespace-nowrap', !l.contatos && 'text-fg-muted')}>
                      <span className={cn('max-md:hidden', temContatoHoje(l, hoje) && 'font-medium')}>{textoContatos(l, hoje)}</span>
                      <span className="md:hidden">{contatosPorExtenso(l, hoje)}</span>
                      {/* só no celular: abre o campo da nota desta linha (no computador ele está sempre à vista) */}
                      {!notaAVista && (
                        <button type="button" className="link ml-2 text-label after:absolute after:-inset-x-2 after:-inset-y-3 md:hidden" onClick={() => setNotaAberta(l.cliente_id)}
                          aria-label={`Escrever uma nota para o contato com ${l.nome}`}>+ nota</button>
                      )}
                    </td>
                    {/* cel-bloco: no celular a nota (quando aberta) e os dois botões ficam embaixo da linha, os botões com
                        meia largura cada (como na Fila). No computador, até 1279 px, a nota fica em cima e os dois botões
                        embaixo, sem os ícones: com tudo numa linha só a tabela passava da largura da janela e os botões
                        iam parar atrás da rolagem. De 1280 px em diante, a nota e os botões na mesma linha.
                        Nessa faixa do meio a largura sai dos botões, que não encolhem: a nota não pede largura própria e
                        ocupa a deles; em tablet em pé, onde os dois não cabem lado a lado, o "Perdido" desce para baixo
                        do "Registrar contato" em vez de ir para trás da rolagem. De 1280 px em diante a coluna tem só a
                        largura do conteúdo (xl:w-px). Os botões ficam num grupo só do computador (no celular o grupo
                        não existe: display contents). */}
                    <td className="cel-bloco xl:w-px">
                      <div className="grid grid-cols-2 gap-2 md:flex md:flex-col md:items-stretch md:gap-1.5 md:max-xl:ml-auto md:max-xl:w-fit xl:flex-row xl:items-center xl:justify-end">
                        <input ref={el => { if (el) camposDeNota.current.set(l.cliente_id, el); else camposDeNota.current.delete(l.cliente_id) }}
                          className={cn('field-sm col-span-2 w-full min-w-0 max-md:h-11 md:max-xl:w-0 md:max-xl:min-w-full xl:w-28 xl:shrink-0 2xl:w-40', !notaAVista && 'max-md:hidden')}
                          aria-label="Nota" placeholder="nota (opcional)" value={notas[l.cliente_id] ?? ''}
                          onChange={e => setNotas(n => ({ ...n, [l.cliente_id]: e.target.value }))}
                          onKeyDown={e => { if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); void registrar(l) } }} />
                        <div className="contents md:flex md:flex-wrap md:justify-end md:gap-1.5 xl:shrink-0 xl:flex-nowrap">
                          <Button variant="secondary" size="xs" className={cn('max-md:h-11 max-md:text-dense!', semPerdido && 'max-md:col-span-2')} loading={gravando} onClick={() => registrar(l)}>
                            {!gravando && <PhoneCall className="h-3.5 w-3.5 md:max-xl:hidden" aria-hidden />}Registrar contato
                          </Button>
                          {!semPerdido && (
                            <Button variant="ghost" size="xs" className="hover:text-loss max-md:h-11 max-md:border-line max-md:text-dense! max-md:text-fg" onClick={() => abrirPerda(l)}>
                              <XCircle className="h-3.5 w-3.5 md:max-xl:hidden" aria-hidden />Perdido
                            </Button>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <BotaoMostrarMais restantes={filtradas.length - visiveis.length} onClick={() => setLimiteDe({ filtro, n: limite + PASSO })} />
      </Panel>

      {/* "Já tem contato de hoje. Registrar outro?": a pergunta do segundo contato do dia, numa janela da casa
          (o diálogo do navegador travaria a rotina automática que usa o botão "Registrar contato"). A nota
          escrita na linha vai junto. Só o botão da linha se chama "Registrar contato"; aqui é "Registrar outro". */}
      <Modal open={!!repetindo} onClose={() => setRepetindo(null)} title="Já tem contato de hoje" subtitle={repetindo?.nome} size="sm"
        footer={<>
          <Button variant="secondary" onClick={() => setRepetindo(null)}>Cancelar</Button>
          <Button autoFocus onClick={() => { if (repetindo) void registrar(repetindo, true) }}>Registrar outro</Button>
        </>}>
        <p className="text-dense text-fg">Este cliente já tem contato registrado hoje. Registrar outro?</p>
        {repetindo && notas[repetindo.cliente_id]?.trim() && <p className="mt-2 text-label text-fg-muted">Nota: {notas[repetindo.cliente_id].trim()}</p>}
      </Modal>

      {/* o mesmo desenho do "Marcar como perdido" de Leads, com os motivos de cliente */}
      {/* enquanto grava a janela não fecha: se o servidor recusar, a mensagem tem de ter onde aparecer */}
      <Modal open={!!perdendo} onClose={() => { if (!fechando) setPerdendo(null) }} title="Marcar como perdido" subtitle={perdendo?.nome}
        footer={<><Button variant="secondary" disabled={fechando} onClick={() => setPerdendo(null)}>Cancelar</Button><Button variant="danger" onClick={perder} loading={fechando}>Marcar perdido</Button></>}>
        {erroPerda && <Alert tone="danger" className="mb-3">{erroPerda}</Alert>}
        {perdendo && <MotivoPerda key={perdendo.cliente_id} valor={motivo} onChange={setMotivo} motivos={MOTIVOS_PERDIDO_CLIENTE} label="Motivo" autoFocus
          hint="Tira o cliente da lista e da Fila: ninguém precisa mais chamar. A conta, a receita e a comissão não mudam. Dá para desfazer na aba Perdidos." />}
      </Modal>

      {/* atribuir ou trocar o responsável pela ativação: a atribuição que já existe, um cliente por vez e sem a opção de tirar */}
      <Modal open={!!trocando} onClose={() => { if (!salvandoTroca) setTrocando(null) }} title="Responsável pela ativação" subtitle={trocando?.nome} size="sm"
        footer={<>
          <Button variant="secondary" disabled={salvandoTroca} onClick={() => setTrocando(null)}>Cancelar</Button>
          <Button onClick={trocar} loading={salvandoTroca} disabled={!novoNome || novoNome === (trocando?.ativador ?? '')}>{trocando?.ativador ? 'Trocar' : 'Atribuir'}</Button>
        </>}>
        {erroTroca && <Alert tone="danger" className="mb-3">{erroTroca}</Alert>}
        {/* o campo tem o nome do título da janela (um nome só para a mesma coisa), sem repetir o rótulo à vista;
            o cursor já entra nele, como no motivo do Perdido */}
        <Select aria-label="Responsável pela ativação" autoFocus value={novoNome} onChange={e => setNovoNome(e.target.value)}
          hint="Quem chama o cliente. A comissão da ativação é de quem estiver neste campo quando ele operar.">
          {!trocando?.ativador && <option value="" disabled>Escolha a pessoa</option>}
          {nomesDaTroca.map(a => <option key={a} value={a}>{a}</option>)}
        </Select>
        {atendentes.length === 0 && <p className="mt-2 text-label text-warn">Nenhum responsável que atende clientes em Parâmetros › Responsáveis: cadastre a pessoa antes.</p>}
      </Modal>
    </>
  )
}
