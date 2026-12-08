'use client'

// Ativação › Para chamar: a lista de hoje. Lucas, 23/11/2026: "É a lista única de quem precisa ser chamado.
// Quando o cliente gira, ele sai da lista sozinho." e, em 29/11: "a Milena disse que tem dificuldades e não
// entende, e muitas vezes acaba chamando o mesmo lead. Melhore ela pensando no dia-dia do atendimento".
// A lista continua uma só, agora em grupos (as regras estão em chamarHoje.ts): Chamar hoje, Já chamados,
// Para decidir e, quando existe, a base antiga sem contato. Sem escolher nada, os grupos vêm todos, um
// embaixo do outro: nenhuma linha some sem alguém pedir. Os três cartões são atalhos (?grupo=).
// O que não muda (a rotina automática usa): os botões se chamam exatamente "Registrar contato" e "Perdido",
// com o texto à vista e sem aria-label por linha; quem diz de qual cliente é o botão é o link do nome, na
// mesma linha (data-linha; data-grupo diz o grupo em que a linha está desenhada e data-feita, que ela já foi
// chamada); os campos "Nota" e "Buscar"; "atribuir" e "trocar". Nada aqui abre diálogo do navegador
// (confirm, alert): ele trava a rotina, que não tem como responder. A pergunta do segundo contato do dia é
// uma janela da própria página.
// Enquanto a pessoa trabalha, nenhuma linha muda de lugar nem some sozinha. Quem recebe contato fica onde
// estava, apagado, com "✓ chamado hoje". A tela relê os dados depois de cada clique e ao voltar do
// WhatsApp, mas só troca os textos: uma linha que subisse um segundo depois da volta levaria o "Registrar
// contato" para o cliente errado, e esta página não desfaz contato. Quem reorganiza é o "Atualizar a lista".
// Celular (DESIGN.md §8): o nome com o WhatsApp ao lado, uma linha de apoio (situação · contatos), o aviso da
// linha e os dois botões, meia largura cada; os grupos viram etiquetas e os filtros sobem na folha.
// O resultado do contato (S69, 29/11/2026: "um campo opcional 'Resultado' com lista fechada [...] o registro
// com um clique continua funcionando"). Tudo o que é dele só existe com `comResultado`; sem a S69 a linha é
// a de antes, com as mesmas classes. Com ela: o seletor "Resultado" (aria-label; depois da Nota no Tab; Enter
// nele não registra) vai junto no "Registrar contato" e é limpo depois, como a nota; e a linha que tem contato
// nesta rodada ganha, no fim dos avisos, o botão do resultado do último contato ("informar resultado", ou o
// resultado que ele já tem), que abre a janela "Resultado do contato". Nenhum desses textos repete o de um
// botão que a rotina procura, e um clique em "Registrar contato" continua registrando sem pergunta nova.
// A coluna das ações não alarga: até 1535 px os dois campos ficam em cima dos botões (a largura sai dos
// botões); só de 1536 px em diante vai tudo numa linha.
// As etapas de entrada (S70, 29/11/2026: "Coluna 'Etapa' em Para chamar só para quem nunca operou"). Tudo o que
// é delas só existe com `etapas`; sem a S70 a tabela é a de antes, com as mesmas colunas e classes. Com ela: a
// coluna Etapa de 1280 px em diante (entre Situação e Ativação; quem parou leva um traço), uma linha a mais na
// célula Situação de 768 a 1279 px e um item na linha de apoio do celular; a etapa é um botão em forma de link
// que abre a janela "Etapas de entrada" (as ações dela entram nos três mecanismos, como as outras); e o filtro
// por etapa (?etapa=, com o seletor "Etapa" na barra). A etapa não muda o grupo nem a ordem de ninguém.
import Link from 'next/link'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition, type ReactNode, type RefObject } from 'react'
import { useRouter } from 'next/navigation'
import { MessageCircle, PhoneCall, RefreshCw, Search, X, XCircle } from 'lucide-react'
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
import { JanelaDoResultado, OpcoesDeResultado, TIRANDO_RESULTADO, TIRANDO_RETORNO } from '@/components/gestao/ResultadoContato'
import { JanelaDasEtapas, gravandoEtapa as chaveDaGravacao, type AcaoDaEtapa } from '@/components/gestao/EtapasDeEntrada'
import { LinhaVazia, TRACO } from '@/components/gestao/Celulas'
import { agendarContato, definirResultadoContato, registrarContato } from '@/lib/gestao/acoesFila'
import { marcarPerdido, trocarResponsavelAtivacao } from '@/lib/gestao/acoesAtivacao'
import { desmarcarEtapa, marcarEtapa } from '@/lib/gestao/acoesEtapas'
import {
  ETAPA_GIRO, ETAPA_SEM, NOME_PRIMEIRO_GIRO, aposMarca, chaveDaEtapa, diasNaEtapa, etapaAtual, etapaDoFiltro, haDias, nomeDaEtapa, rotuloDoFiltroDeEtapa,
  type EtapaAtual, type EtapaDeEntrada, type MarcaDeEtapa,
} from '@/lib/gestao/etapas'
import {
  FILTRO_SEM, FILTRO_TODOS, SEM_RESPONSAVEL_PELA_ATIVACAO, abaAtivacao, grupoAtivacao, hrefAtivacao, nomeNoFiltro, situacaoAtivacao,
  temContatoHoje, textoContatos, textoResponsavel, type GrupoDaLista, type LinhaParaChamar, type TipoNaLista,
} from '@/lib/gestao/ativacao'
import {
  CONTATOS_PARA_DECIDIR, DIAS_PARA_DECIDIR, ESPERA_DO_RESULTADO, ROTULO_DO_GRUPO, apoioDoGrupo, aposContatoNaLista, aposResultadoNaLista, avisoDaAutomacao, ehPessoa,
  estadoDaLinha, fraseDaLista, linhasNaTela, naListaDe, numerosDaLista, planoDaLista, quandoChamar, textoChamarDeNovo, type ItemDoPlano, type LinhaNaTela, type TomDoAviso,
} from '@/lib/gestao/chamarHoje'
import { diaComSemana } from '@/lib/gestao/contatos'
import { MOTIVOS_PERDIDO_CLIENTE, motivoDoResultado, resultadoValido, rotuloDoResultado, type ResultadoDoContato } from '@/lib/gestao/origens'
import { linkTelefone } from '@/lib/gestao/fila'
import { telefoneCurto } from '@/lib/gestao/listaClientes'
import { mesCurto, type MesRef } from '@/lib/gestao/meses'
import type { Corretora } from '@/lib/corretoras'
import { casaBusca, indexarBusca, lerBusca } from '@/lib/busca'
import { expandir, type Compacto } from '@/lib/compacto'
import { fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'
import { BotaoMostrarMais, CartaoDoGrupo, CelulaSituacao, NAO_E_O_FUNIL, PASSO, contatosPorExtenso } from './partes'
import { marcarWhatsAberto, useWhatsAbertos } from './whatsAberto'

const DICA_LISTA = 'Como a lista se divide. Chamar hoje: quem ainda não teve contato, quem tem retorno combinado vencido e quem já passou do dia de chamar de novo (3 dias úteis depois de cada contato até o terceiro; 5 do quarto em diante), com a conta mais nova em cima. Já chamados: cada linha diz o dia de chamar de novo. Para decidir: 5 contatos ou mais e mais de 30 dias sem operar. Com a tela aberta, ninguém muda de lugar: quem recebe contato fica marcado onde estava, e quem opera aparece como "saiu da lista", até você atualizar a lista.'
const DICA_RESPONSAVEL = 'É o campo Campanha de ativação da ficha (a coluna Ativação em Clientes): quem chama o cliente e de quem é a comissão da ativação quando ele operar. Não é o Assessor nem o Responsável do cliente.'
// a regra dos contatos da rodada (contatosDaRodada): quem nunca operou está na primeira rodada e leva todos
const DICA_CONTATOS = 'Os contatos da rodada atual: para quem nunca operou, todos os já feitos com o cliente nesta corretora; para quem parou, só os de depois do último giro; para quem está em queda, os do mês. Embaixo, o dia de chamar de novo. O total de contatos do cliente continua na ficha.'
const DICA_ATIVADOS_NO_MES = `Clientes que operaram pela primeira vez ou voltaram a operar depois de parados, no mês, contados por quem era o responsável pela ativação no dia do giro. ${NAO_E_O_FUNIL}`
const ROTULO_SITUACAO: Record<TipoNaLista, string> = { nunca: 'Nunca operaram', parou: 'Pararam de operar', queda: 'Em queda' }
// a segunda linha de cada cartão e a regra que aparece ao passar o mouse
const NOTA_DO_CARTAO: Record<'chamados' | 'decidir', string> = { chamados: 'têm dia de chamar de novo', decidir: 'encerrar ou combinar retorno' }
const DICA_DO_CARTAO: Record<'hoje' | 'chamados' | 'decidir', string> = {
  hoje: 'Quem ainda não teve contato, quem tem retorno combinado vencido e quem já passou do dia de chamar de novo. Um toque mostra só este grupo; outro toque volta a lista inteira.',
  chamados: 'Quem já teve contato e ainda está na espera: 3 dias úteis depois de cada contato até o terceiro, 5 do quarto em diante, ou até o retorno combinado na ficha.',
  decidir: '5 contatos ou mais nesta rodada e mais de 30 dias sem operar. Saem de Chamar hoje até alguém decidir: marcar como perdido ou combinar um retorno na ficha.',
}
// S69: o que os textos de cima ganham com o resultado do contato no banco (sem ela, valem como estão): a
// segunda entrada de Para decidir e a espera que depende do resultado
const ESPERAS_DO_RESULTADO = `${ESPERA_DO_RESULTADO.vai_operar} dias úteis para quem respondeu que vai operar, ${ESPERA_DO_RESULTADO.duvida} para dúvida ou problema e ${ESPERA_DO_RESULTADO.sem_margem} para sem margem ou prejuízo, contados do dia em que o resultado foi informado`
const DICA_LISTA_COM_RESULTADO = `${DICA_LISTA} Com o resultado do contato: quem disse que não quer operar, ou está com o número incorreto, também vai para Para decidir; e a espera muda para ${ESPERAS_DO_RESULTADO}.`
const DICA_CONTATOS_COM_RESULTADO = `${DICA_CONTATOS} O último item é o resultado do último contato: um toque informa ou muda.`
const DICA_DO_CARTAO_COM_RESULTADO: typeof DICA_DO_CARTAO = {
  hoje: DICA_DO_CARTAO.hoje,
  chamados: `${DICA_DO_CARTAO.chamados} O resultado do contato muda a espera: ${ESPERAS_DO_RESULTADO}.`,
  decidir: `${CONTATOS_PARA_DECIDIR} contatos ou mais nesta rodada e mais de ${DIAS_PARA_DECIDIR} dias sem operar, ou o cliente disse que não quer operar, ou o número está incorreto. Saem de Chamar hoje até alguém decidir: marcar como perdido ou combinar um retorno, pelo resultado do contato ou na ficha.`,
}
// S70: a coluna Etapa (e a linha dela na célula Situação, abaixo de 1280 px)
const DICA_ETAPA = 'A etapa de entrada de quem nunca operou: a primeira etapa manual que falta, na ordem de Parâmetros; com todas feitas, Primeiro giro. Embaixo, há quantos dias o cliente está nela, contados da migração ou da última etapa cumprida. Sem nenhuma etapa marcada, “etapa não informada”. Um toque abre as etapas do cliente.'
const COR_DO_AVISO: Record<TomDoAviso, string> = { feito: 'font-medium text-gain', alerta: 'font-medium text-warn', neutro: 'text-fg-muted' }
const SEM_RESPOSTA_DO_SERVIDOR = 'Sem resposta do servidor. Atualize a lista e confira antes de tentar de novo.'
const clientes = (n: number) => `${fmtNum(n)} ${n === 1 ? 'cliente' : 'clientes'}`
// link dentro da frase da lista vazia: no celular o toque pega uma área maior que a palavra
const LINK_NO_VAZIO = 'link after:absolute after:-inset-3 md:after:hidden'
// A tela relê os dados ao voltar para a aba quando a última leitura tem mais que isto. Ela leva de 60 a 80
// segundos em cada cliente: reler a cada volta atrasaria o clique seguinte sem trazer nada de novo.
const RELER_DEPOIS_DE = 3 * 60_000

// O que foi feito nesta tela desde que o servidor mandou a lista (`base` = a lista que ele mandou): contatos
// registrados e quem trocou de responsável. Vale só enquanto a lista é a mesma: a seguinte já traz a mudança.
// `contatos` guarda o resultado que foi junto em cada contato registrado aqui (null = sem resultado; o
// tamanho da lista é quantos foram). `resultado` e `retorno` são o que a janela do resultado gravou (S69): o
// resultado do último contato da linha do servidor e o retorno combinado (null = tirado). `etapas` são as
// marcas do cliente nas etapas de entrada depois do que a janela "Etapas de entrada" gravou (S70; a lista inteira).
type Aqui = {
  base: unknown; contatos: Map<string, (ResultadoDoContato | null)[]>; ativador: Map<string, string>
  resultado: Map<string, ResultadoDoContato | null>; retorno: Map<string, string | null>; etapas: Map<string, MarcaDeEtapa[]>
}
const nadaAqui = (base: unknown): Aqui => ({ base, contatos: new Map(), ativador: new Map(), resultado: new Map(), retorno: new Map(), etapas: new Map() })
// A ordem e o grupo de cada linha, guardados no primeiro clique (ou na primeira releitura) com as linhas
// daquele momento. null = a ordem de agora.
type Fixo = { itens: ItemDoPlano[]; linhas: Map<string, LinhaParaChamar> }

// `etapa` (S70) = o nome curto da etapa, ETAPA_GIRO ou ETAPA_SEM ('' = todas; sem a S70, sempre '')
type FiltrosDaLista = { situacao: TipoNaLista | ''; busca: string; grupo: GrupoDaLista | ''; etapa: string }

// Situação, busca, grupo e etapa como estão no endereço, lidos no navegador: no botão voltar o Next reaproveita a
// página com as propriedades antigas, mas o endereço é o restaurado. Só vale quando o endereço já é o desta
// aba (ao chegar por um link, ele ainda é o da tela anterior e vale o que o servidor mandou).
function filtrosDoEndereco(base: string, etapas: readonly EtapaDeEntrada[] | null): FiltrosDaLista | null {
  if (typeof window === 'undefined') return null
  try {
    if (window.location.pathname !== `${base}/ativacao`) return null
    const p = new URLSearchParams(window.location.search)
    if (abaAtivacao(p.get('aba')) !== 'chamar') return null
    return { situacao: situacaoAtivacao(p.get('situacao')), busca: p.get('busca') ?? '', grupo: grupoAtivacao(p.get('grupo')), etapa: etapaDoFiltro(p.get('etapa'), etapas) }
  } catch {
    return null
  }
}

// "Guarde os filtros na URL, como nas outras telas": a situação, a busca e o grupo filtram no navegador e
// vão para o endereço sem navegar nem recarregar (um instante depois da última mudança e no começo de
// qualquer clique, antes de um link sair da tela). Os outros parâmetros do endereço ficam como estão.
// O router do Next precisa saber do endereço novo (replaceState sem o estado interno dele: é a forma que a
// documentação do Next dá). Sem isso ele continua com o endereço antigo: trocar o responsável tirava a
// situação e a busca do endereço com a tela ainda filtrada, e cada "Registrar contato" devolvia o endereço
// antigo e somava uma entrada no histórico (um "voltar" a mais por contato). Só no clique em um link que
// navega nesta aba o endereço é trocado por fora do router, como em Clientes e Leads, para a navegação que
// começa ali não ser cancelada (o WhatsApp abre em outra aba: não é saída da tela).
// O router só é avisado com a tela parada (`ocupado`): avisá-lo com uma ação ou uma releitura no ar faz o
// Next descartar a resposta que está chegando ou, pior, aproveitar uma lista lida antes da gravação.
// A etapa (S70) só é escrita com as etapas no banco (`comEtapas`): sem elas o parâmetro nem é tocado.
function useFiltrosNoEndereco({ situacao, busca, grupo, etapa }: FiltrosDaLista, ocupado: RefObject<boolean>, comEtapas: boolean) {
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
        if (grupo) url.searchParams.set('grupo', grupo); else url.searchParams.delete('grupo')
        if (comEtapas) { if (etapa) url.searchParams.set('etapa', etapa); else url.searchParams.delete('etapa') }
        const novo = `${url.pathname}${url.search}${url.hash}`
        if (novo === `${window.location.pathname}${window.location.search}${window.location.hash}`) return
        window.history.replaceState(peloRouter ? null : { ...(window.history.state ?? {}) }, '', novo)
      } catch { /* o endereço fica como está */ }
    }
    let t: ReturnType<typeof setTimeout>
    const quandoParar = () => { if (ocupado.current) t = setTimeout(quandoParar, 300); else gravar(true) }
    t = setTimeout(quandoParar, 500)
    const noClique = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest('a[href]:not([target="_blank"])')) gravar(false)
      else if (!ocupado.current) gravar(true)
    }
    document.addEventListener('click', noClique, true)
    return () => { clearTimeout(t); document.removeEventListener('click', noClique, true) }
  }, [situacao, busca, grupo, etapa, ocupado, comEtapas])
}

// A página remonta este componente quando o responsável do filtro ou o dia mudam (key): tudo o que é daqui
// (ordem guardada, notas, o que foi feito) começa de novo com a lista nova.
export function ParaChamar({ linhas: compacto, ativadosNoMes, corretora, base, hoje, mes, filtro, opcoes, ativacaoNoEndereco, atendentes, situacaoInicial, buscaInicial, grupoInicial, semPerdido, automacaoAte, lidaAs, semApoio, comResultado, comRespondeu = false, etapas = null, etapaInicial = '' }: {
  linhas: Compacto<LinhaParaChamar>   // a lista de hoje de quem está no filtro (listaDe), em qualquer ordem
  ativadosNoMes: ReactNode            // o número do cartão "Ativados em <mês>": vem pronto do servidor e chega depois da lista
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
  grupoInicial: GrupoDaLista | ''
  semPerdido: boolean                 // a S63 ainda não rodou: sem o botão "Perdido"
  automacaoAte: { dia: string; hora: string } | null   // o registro mais recente feito em nome de outra pessoa (dia e hora de Brasília)
  lidaAs: string                      // a hora de Brasília em que o servidor leu esta lista
  semApoio: boolean                   // os retornos combinados ou os contatos pelo lead não puderam ser lidos agora
  comResultado: boolean               // o resultado do contato (S69) está no banco; sem ele a linha fica como sempre foi
  comRespondeu?: boolean              // o resultado "Respondeu" (S73) está no banco: entra no seletor e na janela do resultado
  etapas?: EtapaDeEntrada[] | null    // S70: as etapas manuais que valem na corretora, na ordem; null = sem a coluna, o filtro e a janela
  etapaInicial?: string               // o que veio em ?etapa=, já casado com as etapas (etapaDoFiltro)
}) {
  const router = useRouter()
  const { avisar } = useToast()
  const doServidor = useMemo(() => expandir(compacto), [compacto])
  const comEtapas = etapas != null

  const [inicio] = useState<FiltrosDaLista>(() => filtrosDoEndereco(base, etapas) ?? { situacao: situacaoInicial, busca: buscaInicial, grupo: grupoInicial, etapa: etapaInicial })
  const [situacao, setSituacao] = useState(inicio.situacao)
  const [busca, setBusca] = useState(inicio.busca)
  const [grupo, setGrupo] = useState(inicio.grupo)
  const [etapa, setEtapa] = useState(inicio.etapa)
  // quantas linhas aparecem: volta para o primeiro passo quando muda um filtro daqui
  const [limite, setLimite] = useState(PASSO)

  const [aquiDe, setAquiDe] = useState<Aqui>(() => nadaAqui(compacto))
  const aqui = aquiDe.base === compacto ? aquiDe : null
  const mexerAqui = (baseNoClique: unknown, fn: (a: Aqui) => Aqui) => setAquiDe(a => fn(a.base === baseNoClique ? a : nadaAqui(baseNoClique)))
  // quem a própria pessoa tirou da lista (marcou como perdido ou passou para outro responsável): sai na
  // hora e não volta desenhado como "saiu da lista" quando o servidor mandar a lista sem ele. O "Atualizar a
  // lista" esquece isso: se alguém desfez a marca ou devolveu o cliente, ele reaparece.
  const [tiradas, setTiradas] = useState<Set<string>>(() => new Set())
  const [fixo, setFixo] = useState<Fixo | null>(null)
  const whatsAbertos = useWhatsAbertos(corretora, hoje)

  const [salvando, setSalvando] = useState<Set<string>>(() => new Set())
  const [notas, setNotas] = useState<Record<string, string>>({})
  // "com nota opcional" vale também no celular. Ali o campo fica recolhido para a linha não crescer: "+ nota",
  // ao lado dos contatos, abre o campo da linha em cima dos dois botões, já com o cursor nele.
  const [notaAberta, setNotaAberta] = useState<string | null>(null)
  const camposDeNota = useRef(new Map<string, HTMLInputElement>())
  useEffect(() => { if (notaAberta) camposDeNota.current.get(notaAberta)?.focus() }, [notaAberta])
  // S69: o resultado escolhido em cada linha, ao lado da nota (vai junto no registro e é limpo depois, como ela)
  const [resultados, setResultados] = useState<Record<string, string>>({})
  // o cliente com a janela "Resultado do contato" aberta, e o que ela está gravando (o botão gira, os outros esperam)
  const [informando, setInformando] = useState<LinhaParaChamar | null>(null)
  const [gravandoResultado, setGravandoResultado] = useState<string | null>(null)
  const [erroResultado, setErroResultado] = useState<string | null>(null)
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
  // S70: o cliente com a janela "Etapas de entrada" aberta, com a cópia das marcas em que ela trabalha, e o que
  // ela está gravando (o botão gira, os outros esperam)
  const [etapando, setEtapando] = useState<{ linha: LinhaParaChamar; marcas: MarcaDeEtapa[] } | null>(null)
  const [gravandoNaEtapa, setGravandoNaEtapa] = useState<string | null>(null)
  const [erroEtapa, setErroEtapa] = useState<string | null>(null)
  // as duas idas ao servidor que não são ação: o botão "Atualizar a lista" e a releitura ao voltar para a aba
  const [atualizando, iniciarAtualizacao] = useTransition()
  const [relendo, iniciarReleitura] = useTransition()

  // Com ação, janela ou releitura no ar a tela não começa outra ida ao servidor nem avisa o router do
  // endereço novo: duas releituras juntas, com um filtro recém-escrito no endereço, fazem o Next recarregar a
  // página inteira (perde a ordem guardada e as notas digitadas).
  const ocupado = salvando.size > 0 || fechando || salvandoTroca || !!gravandoResultado || atualizando || relendo || !!repetindo || !!perdendo || !!trocando || !!informando
    || !!gravandoNaEtapa || !!etapando
  const ocupadoAgora = useRef(false)
  useEffect(() => { ocupadoAgora.current = ocupado }, [ocupado])
  useFiltrosNoEndereco({ situacao, busca, grupo, etapa }, ocupadoAgora, comEtapas)

  // A lista nova do servidor não pode levar a página para o topo. Acontece quando um filtro foi para o
  // endereço e a ida seguinte ao servidor (uma ação, uma releitura) volta com a página "nova" para o Next,
  // que então rola até o começo dela: 1 ou 2 segundos depois do clique ou da volta do WhatsApp, na hora de
  // clicar em "Registrar contato". A rolagem de antes é devolvida antes de a tela ser pintada. Na montagem
  // não: quem chega de outra tela começa no topo.
  const jaMontou = useRef(false)
  useLayoutEffect(() => {
    if (!jaMontou.current) { jaMontou.current = true; return }
    const y = window.scrollY
    queueMicrotask(() => { if (window.scrollY !== y) window.scrollTo({ top: y, behavior: 'instant' }) })
  }, [compacto])

  // a lista de agora: o que o servidor mandou mais o que foi feito aqui
  const atuais = useMemo(() => {
    const out: LinhaParaChamar[] = []
    for (const l of doServidor) {
      if (tiradas.has(l.cliente_id)) continue
      let x = l
      // o que a janela do resultado gravou vale sobre a linha do servidor (é do último contato dela); os
      // contatos registrados aqui vêm depois
      const informado = aqui?.resultado.get(l.cliente_id)
      if (informado !== undefined) x = aposResultadoNaLista(x, informado, hoje)
      const retorno = aqui?.retorno.get(l.cliente_id)
      if (retorno !== undefined) x = { ...x, proximo: retorno }
      // S70: as marcas nas etapas de entrada depois do que a janela gravou (não mexem em grupo nem em ordem)
      const marcadas = aqui?.etapas.get(l.cliente_id)
      if (marcadas !== undefined) x = { ...x, etapasMarcadas: marcadas }
      // a ação devolve o total histórico do cliente; na rodada, cada contato daqui soma um
      for (const resultado of aqui?.contatos.get(l.cliente_id) ?? []) x = aposContatoNaLista(x, hoje, resultado)
      const novo = aqui?.ativador.get(l.cliente_id)
      out.push(novo ? { ...x, ativador: novo } : x)
    }
    return out
  }, [doServidor, aqui, tiradas, hoje])
  const porId = useMemo(() => new Map(atuais.map(l => [l.cliente_id, l])), [atuais])
  // a ordem de agora, e o grupo em que cada cliente está agora (os números da tela saem sempre daqui)
  const planoDeAgora = useMemo(() => planoDaLista(atuais, hoje), [atuais, hoje])
  const grupoDeAgora = useMemo(() => new Map(planoDeAgora.map(i => [i.id, i.grupo])), [planoDeAgora])
  // o que está desenhado: a ordem guardada (se houver) com os dados de agora
  const naTela = useMemo(() => linhasNaTela({ plano: fixo?.itens ?? planoDeAgora, atuais: porId, guardadas: fixo?.linhas, tiradas }),
    [fixo, planoDeAgora, porId, tiradas])

  // S70: a etapa de cada cliente que nunca operou, pelo valor do filtro (?etapa=). Com a ordem guardada vale a
  // etapa da linha de quando a ordem foi guardada: a linha marcada na janela continua na lista filtrada (com a
  // etapa nova escrita) até a lista ser atualizada, como a linha que muda de grupo. Sem a S70, vazio.
  const etapaNoFiltro = useMemo(() => {
    const m = new Map<string, string>()
    if (!etapas) return m
    const guardar = (id: string, l: LinhaParaChamar) => { if (l.tipo === 'nunca') m.set(id, chaveDaEtapa(etapaAtual(etapas, l.etapasMarcadas, l.data_migracao))) }
    for (const l of atuais) guardar(l.cliente_id, fixo?.linhas.get(l.cliente_id) ?? l)
    fixo?.linhas.forEach((l, id) => { if (!m.has(id)) guardar(id, l) })
    return m
  }, [atuais, fixo, etapas])
  // quantos há em cada etapa (as opções do seletor), na lista de agora
  const porEtapa = useMemo(() => {
    const n = new Map<string, number>()
    for (const l of atuais) { const k = etapaNoFiltro.get(l.cliente_id); if (k) n.set(k, (n.get(k) ?? 0) + 1) }
    return n
  }, [atuais, etapaNoFiltro])

  // busca pelo nome ou pelo telefone, no navegador
  const indice = useMemo(() => {
    const m = new Map<string, ReturnType<typeof indexarBusca>>()
    const guardar = (l: LinhaParaChamar) => { if (!m.has(l.cliente_id)) m.set(l.cliente_id, indexarBusca({ textos: [l.nome], telefones: [l.telefone] })) }
    doServidor.forEach(guardar)
    fixo?.linhas.forEach(guardar)
    return m
  }, [doServidor, fixo])
  const passa = useMemo(() => {
    const termo = lerBusca(busca)
    return (l: LinhaParaChamar): boolean => {
      if (situacao && l.tipo !== situacao) return false
      if (etapa && etapaNoFiltro.get(l.cliente_id) !== etapa) return false
      if (!termo) return true
      const ix = indice.get(l.cliente_id)
      return !!ix && casaBusca(termo, ix)
    }
  }, [situacao, busca, indice, etapa, etapaNoFiltro])
  const filtradas = useMemo(() => naTela.filter(x => (!grupo || x.grupo === grupo) && passa(x.linha)), [naTela, grupo, passa])
  const visiveis = filtradas.slice(0, limite)
  // Quantos há em cada grupo AGORA, dentro da situação e da busca: é o número que abre cada grupo na lista
  // (sem filtro nenhum, o mesmo do cartão). Com a ordem guardada, a linha fica desenhada no grupo em que
  // estava: `movidas` conta, por grupo de agora, as que continuam desenhadas em Chamar hoje, para a linha que
  // abre cada grupo dizer onde elas estão.
  const { noGrupo, movidas, casamAgora } = useMemo(() => {
    const noGrupo: Record<GrupoDaLista, number> = { hoje: 0, chamados: 0, decidir: 0, antiga: 0 }
    const movidas: Record<GrupoDaLista, number> = { hoje: 0, chamados: 0, decidir: 0, antiga: 0 }
    let casamAgora = 0
    for (const l of atuais) {
      const g = grupoDeAgora.get(l.cliente_id)
      if (!g || !passa(l)) continue
      noGrupo[g]++
      if (!grupo || g === grupo) casamAgora++
    }
    for (const x of naTela) {
      if (x.saiu || x.grupo !== 'hoje' || !passa(x.linha)) continue
      const g = grupoDeAgora.get(x.linha.cliente_id)
      if (g && g !== 'hoje') movidas[g]++
    }
    return { noGrupo, movidas, casamAgora }
  }, [atuais, naTela, grupoDeAgora, passa, grupo])
  const feitasEmHoje = movidas.chamados + movidas.decidir + movidas.antiga

  // A frase e os cartões seguem o responsável do filtro, não a situação, a busca nem o grupo, e acompanham o que foi feito aqui
  const numeros = useMemo(() => numerosDaLista(atuais, filtro, hoje), [atuais, filtro, hoje])
  const total = numeros.total
  const porTipo = useMemo(() => {
    const n: Record<TipoNaLista, number> = { nunca: 0, parou: 0, queda: 0 }
    for (const l of atuais) n[l.tipo]++
    return n
  }, [atuais])
  const resumo = fraseDaLista({ numeros, filtro, corretora })
  // o que mudou na lista do servidor desde que a ordem foi guardada
  const entraram = fixo ? atuais.reduce((n, l) => (fixo.linhas.has(l.cliente_id) ? n : n + 1), 0) : 0
  const sairam = naTela.reduce((n, x) => (x.saiu ? n + 1 : n), 0)
  // WhatsApp aberto por esta tela hoje e ainda sem contato de hoje nesta corretora (a mesma regra do aviso da linha)
  const semRegistro = atuais.reduce((n, l) => (whatsAbertos[l.cliente_id] && !temContatoHoje(l, hoje) ? n + 1 : n), 0)
  const automacao = automacaoAte ? avisoDaAutomacao(automacaoAte, hoje) : null

  const escolherSituacao = (v: TipoNaLista | '') => { setSituacao(v); setLimite(PASSO) }
  const escolherBusca = (v: string) => { setBusca(v); setLimite(PASSO) }
  const escolherGrupo = (v: GrupoDaLista | '') => { setGrupo(v); setLimite(PASSO) }
  const escolherEtapa = (v: string) => { setEtapa(v); setLimite(PASSO) }
  // o "limpar" da barra tira a situação, a busca e a etapa e deixa o grupo escolhido (como em Clientes); o da lista vazia tira todos
  const limpar = () => { setSituacao(''); setBusca(''); setEtapa(''); setLimite(PASSO) }
  const limparTudo = () => { setSituacao(''); setBusca(''); setGrupo(''); setEtapa(''); setLimite(PASSO) }
  // "com opção de ver todos": todos vai escrito no endereço, porque sem o parâmetro a tela abre em quem está logado
  const verTodos = () => router.push(hrefAtivacao(base, { ativacao: FILTRO_TODOS, situacao, busca, grupo, etapa: comEtapas ? etapa : null }))

  // Guarda a ordem e o grupo de cada linha como estão DESENHADOS, se ainda não estavam guardados. Vem antes
  // de tudo o que faz o servidor mandar uma lista nova (os três botões e a releitura ao voltar para a aba).
  // (`fixo ??`: com um "Atualizar a lista" ainda no ar, a ordem que vale é a que está na tela, não a de agora.)
  const guardarOrdem = () => setFixo(f => f ?? fixo ?? { itens: planoDeAgora, linhas: new Map(atuais.map(l => [l.cliente_id, l])) })
  // "Atualizar a lista": relê o servidor e, quando a lista nova chega, solta a ordem guardada (quem foi
  // chamado desce para Já chamados, quem entrou aparece, quem saiu some). Tudo de uma vez só: a ordem não
  // muda no clique para mudar de novo um segundo depois.
  const atualizar = () => { if (!ocupado) iniciarAtualizacao(() => { setFixo(null); setTiradas(new Set()); router.refresh() }) }

  // Ao voltar para a aba (do WhatsApp, de outra janela), relê os dados se a última leitura já tem alguns
  // minutos: é quando os registros da automação e os de outra pessoa aparecem. A ordem é guardada antes, e
  // nada é relido com ação, janela ou outra releitura no ar, nem sem rede (o Next trocaria a releitura que
  // falha por uma recarga da página).
  const ultimaLeitura = useRef(0)
  useEffect(() => { ultimaLeitura.current = Date.now() }, [compacto])
  useEffect(() => {
    const reler = () => {
      if (document.visibilityState !== 'visible' || ocupado || navigator.onLine === false) return
      if (Date.now() - ultimaLeitura.current < RELER_DEPOIS_DE) return
      ultimaLeitura.current = Date.now()
      setFixo(f => f ?? { itens: planoDeAgora, linhas: new Map(atuais.map(l => [l.cliente_id, l])) })
      iniciarReleitura(() => router.refresh())
    }
    document.addEventListener('visibilitychange', reler)
    window.addEventListener('focus', reler)
    window.addEventListener('online', reler)
    return () => { document.removeEventListener('visibilitychange', reler); window.removeEventListener('focus', reler); window.removeEventListener('online', reler) }
  }, [ocupado, planoDeAgora, atuais, router])

  // S69: o resultado escolhido no seletor da linha (null = não informado; sem a S69 o seletor não existe)
  const resultadoDaLinha = (id: string): ResultadoDoContato | null => (comResultado ? resultadoValido(resultados[id]) : null)
  // O fim do aviso de um registro: o dia de chamar de novo ou, quando o resultado leva o cliente para lá
  // (S69), que ele agora está em Para decidir
  const oQueVemDepois = (depois: LinhaParaChamar): string => {
    const q = quandoChamar(depois, hoje)
    return q.grupo === 'decidir' && q.porResultado ? 'Agora em Para decidir.' : textoChamarDeNovo(depois, hoje)
  }

  // `outroHoje` = a pessoa já respondeu "Registrar outro" na janela do segundo contato do dia
  const registrar = async (l: LinhaParaChamar, outroHoje = false) => {
    const id = l.cliente_id
    if (salvando.has(id)) return
    // "Já tem contato de hoje. Registrar outro?": a pergunta abre na página, não no diálogo do navegador
    if (!outroHoje && temContatoHoje(l, hoje)) { setRepetindo(l); return }
    setRepetindo(null)
    const baseNoClique = compacto
    // S69: o resultado escolhido na linha vai junto; sem a S69 o campo não existe e nada vai
    const resultado = resultadoDaLinha(id)
    guardarOrdem()
    setSalvando(s => new Set(s).add(id))
    try {
      // o mesmo registro do botão "Registrar contato" da ficha: a data de hoje, no nome de quem está logado
      const r = await registrarContato({ tipo: 'cliente', id, corretora }, resultado ? { nota: notas[id] ?? '', resultado } : { nota: notas[id] ?? '' })
      if (!r.ok) { avisar({ titulo: 'Não consegui registrar o contato', detalhe: r.erro, tom: 'loss' }); return }
      mexerAqui(baseNoClique, a => ({ ...a, contatos: new Map(a.contatos).set(id, [...(a.contatos.get(id) ?? []), resultado]) }))
      setNotas(n => { const resto = { ...n }; delete resto[id]; return resto })
      setResultados(x => { const resto = { ...x }; delete resto[id]; return resto })
      setNotaAberta(a => (a === id ? null : a))
      avisar({
        titulo: `Contato registrado · ${l.nome}`, tom: 'gain',
        detalhe: [
          `${fmtNum(l.contatos + 1)}º contato desta rodada.`, resultado ? `${rotuloDoResultado(resultado)}.` : '', oQueVemDepois(aposContatoNaLista(l, hoje, resultado)),
          // a conta nova que aparece na lista de uma pessoa sem ser dela: sem alguém no campo, ela sai da lista em 14 dias e a ativação não conta para ninguém
          ehPessoa(filtro) && !l.ativador ? 'Sem responsável pela ativação: atribua para a conta continuar na sua lista e o resultado contar.' : '',
        ].filter(Boolean).join(' '),
      })
    } catch {
      // a chamada não voltou (rede, servidor fora, versão nova no ar): o contato pode ou não ter entrado
      avisar({ titulo: 'Não consegui registrar o contato', detalhe: SEM_RESPOSTA_DO_SERVIDOR, tom: 'loss' })
    } finally {
      setSalvando(s => { const n = new Set(s); n.delete(id); return n })
    }
  }

  // S69: quando o resultado que vale é "número incorreto" ou "não quer operar", o motivo já abre escolhido (dá
  // para mudar); sem resultado, ou com outro, abre vazio como sempre
  const abrirPerda = (l: LinhaParaChamar) => { setPerdendo(l); setMotivo(motivoDoResultado(l.resultado)); setErroPerda(null) }
  const perder = async () => {
    if (!perdendo) return
    const l = perdendo
    guardarOrdem()
    setFechando(true); setErroPerda(null)
    try {
      const r = await marcarPerdido(corretora, l.cliente_id, motivo.trim() || null)
      if (!r.ok) { setErroPerda(r.erro); return }
      setTiradas(s => new Set(s).add(l.cliente_id))
      avisar({ titulo: `Marcado como perdido · ${l.nome}`, detalhe: 'Saiu da lista. Dá para desfazer na aba Perdidos.', tom: 'neutral' })
      setPerdendo(null); setMotivo('')
    } catch {
      setErroPerda(SEM_RESPOSTA_DO_SERVIDOR)
    } finally {
      setFechando(false)
    }
  }

  const abrirTroca = (l: LinhaParaChamar) => { setTrocando(l); setNovoNome(l.ativador ?? ''); setErroTroca(null) }
  const trocar = async () => {
    if (!trocando || !novoNome) return
    const l = trocando, baseNoClique = compacto
    guardarOrdem()
    setSalvandoTroca(true); setErroTroca(null)
    try {
      const r = await trocarResponsavelAtivacao(corretora, l.cliente_id, novoNome)
      // a recusa da trava da comissão aparece como veio ("… já tem ativação deste cliente …; trocar agora pode apagar essa comissão")
      if (!r.ok) { setErroTroca(r.erro); return }
      mexerAqui(baseNoClique, a => ({ ...a, ativador: new Map(a.ativador).set(l.cliente_id, r.dados.ativador) }))
      // quem acabou de passar para outra pessoa sai da lista de quem está no filtro
      if (!naListaDe({ ...l, ativador: r.dados.ativador }, filtro, hoje)) setTiradas(s => new Set(s).add(l.cliente_id))
      // nenhuma conta gravada = no banco já era essa pessoa (a tela estava atrasada): não dizer que trocou
      if (r.dados.contas === 0) avisar({ titulo: `Já era ${r.dados.ativador} · ${l.nome}`, detalhe: 'Nada mudou no responsável pela ativação.', tom: 'neutral' })
      else avisar({ titulo: `${l.ativador ? 'Responsável trocado' : 'Responsável atribuído'} · ${l.nome}`, detalhe: `Responsável pela ativação: ${r.dados.ativador}.`, tom: 'gain' })
      setTrocando(null)
    } catch {
      setErroTroca(SEM_RESPOSTA_DO_SERVIDOR)
    } finally {
      setSalvandoTroca(false)
    }
  }
  // o seletor começa em quem está no campo hoje, mesmo que a pessoa já não esteja entre os atendentes
  const nomesDaTroca = trocando?.ativador && !atendentes.includes(trocando.ativador) ? [trocando.ativador, ...atendentes] : atendentes

  // S69, "informar depois, com um toque": a janela "Resultado do contato". Entra nos três mecanismos como as
  // outras ações: a ordem é guardada antes, o que foi gravado vale na hora (aqui) e a tela fica ocupada até a
  // resposta. O resultado vai para o último contato da rodada que a linha tinha quando a janela abriu.
  const abrirResultado = (l: LinhaParaChamar) => { setInformando(l); setErroResultado(null) }
  const informar = async (resultado: ResultadoDoContato | null) => {
    if (!informando?.ultimoId || gravandoResultado) return
    const l = informando, contato = informando.ultimoId, baseNoClique = compacto
    const antes = porId.get(l.cliente_id) ?? l
    guardarOrdem()
    setGravandoResultado(resultado ?? TIRANDO_RESULTADO); setErroResultado(null)
    try {
      const r = await definirResultadoContato(corretora, l.cliente_id, contato, resultado)
      if (!r.ok) { setErroResultado(r.erro); return }
      const gravado = r.dados.resultado
      mexerAqui(baseNoClique, a => ({ ...a, resultado: new Map(a.resultado).set(l.cliente_id, gravado) }))
      if (gravado) avisar({ titulo: `Resultado informado · ${l.nome}`, detalhe: [`${rotuloDoResultado(gravado)}.`, oQueVemDepois(aposResultadoNaLista(antes, gravado, hoje))].filter(Boolean).join(' '), tom: 'gain' })
      else avisar({ titulo: `Resultado tirado · ${l.nome}`, detalhe: 'O contato voltou a não informado.', tom: 'neutral' })
      setInformando(null)
    } catch {
      setErroResultado(SEM_RESPOSTA_DO_SERVIDOR)
    } finally {
      setGravandoResultado(null)
    }
  }
  // "Chamar de novo": grava (ou tira, com null) o retorno combinado, o mesmo da ficha
  const combinarRetorno = async (dia: string | null) => {
    if (!informando || gravandoResultado) return
    const l = informando, baseNoClique = compacto
    guardarOrdem()
    setGravandoResultado(dia ?? TIRANDO_RETORNO); setErroResultado(null)
    try {
      const r = await agendarContato({ tipo: 'cliente', id: l.cliente_id, corretora }, dia)
      if (!r.ok) { setErroResultado(r.erro); return }
      const marcado = r.dados.proximo
      mexerAqui(baseNoClique, a => ({ ...a, retorno: new Map(a.retorno).set(l.cliente_id, marcado) }))
      if (marcado) avisar({ titulo: `Retorno combinado · ${l.nome}`, detalhe: `Chamar de novo ${diaComSemana(marcado)}.`, tom: 'gain' })
      else avisar({ titulo: `Retorno tirado · ${l.nome}`, tom: 'neutral' })
      setInformando(null)
    } catch {
      setErroResultado(SEM_RESPOSTA_DO_SERVIDOR)
    } finally {
      setGravandoResultado(null)
    }
  }
  // a janela mostra a linha como está agora (com o que já foi feito aqui), não como estava quando abriu
  const linhaDaJanela = informando ? porId.get(informando.cliente_id) ?? informando : null

  // S70, a janela "Etapas de entrada". Entra nos três mecanismos como as outras ações: a ordem é guardada antes de
  // gravar, o que foi gravado vale na hora (aqui) e a tela fica ocupada enquanto a janela está aberta. A janela
  // trabalha numa cópia das marcas do cliente (as da linha de agora quando abriu, com o que foi gravado nela) e fica
  // aberta para marcar mais de uma etapa; a linha atualiza a cada gravação e não muda de lugar.
  const abrirEtapas = (l: LinhaParaChamar) => { setEtapando({ linha: l, marcas: [...(porId.get(l.cliente_id) ?? l).etapasMarcadas] }); setErroEtapa(null) }
  const gravarEtapa = async (etapaId: string, acao: AcaoDaEtapa, data: string | null) => {
    if (!etapando || gravandoNaEtapa) return
    const l = etapando.linha, copia = etapando.marcas, baseNoClique = compacto
    guardarOrdem()
    setGravandoNaEtapa(chaveDaGravacao(etapaId, acao)); setErroEtapa(null)
    try {
      let marca: MarcaDeEtapa | null = null
      if (acao === 'desmarcar') {
        const r = await desmarcarEtapa(corretora, l.cliente_id, etapaId)
        if (!r.ok) { setErroEtapa(r.erro); return }
      } else {
        const r = await marcarEtapa(corretora, l.cliente_id, etapaId, acao, data)
        if (!r.ok) { setErroEtapa(r.erro); return }
        marca = r.dados
      }
      const novas = aposMarca(copia, etapaId, marca)
      setEtapando(e => (e && e.linha.cliente_id === l.cliente_id ? { ...e, marcas: novas } : e))
      mexerAqui(baseNoClique, a => ({ ...a, etapas: new Map(a.etapas).set(l.cliente_id, novas) }))
    } catch {
      setErroEtapa(SEM_RESPOSTA_DO_SERVIDOR)
    } finally {
      setGravandoNaEtapa(null)
    }
  }

  // a etiqueta do filtro no celular usa o nome da coluna em Clientes ("Ativação"), que é este mesmo campo
  const rotuloFiltro = filtro === FILTRO_SEM ? 'Sem responsável pela ativação' : `Ativação: ${filtro}`
  const ligados = (filtro !== FILTRO_TODOS ? 1 : 0) + (situacao ? 1 : 0) + (etapa ? 1 : 0)
  // o total é o da frase e dos cartões (a lista de agora); com filtro, quantas linhas estão desenhadas
  const tituloLista = !grupo && !situacao && !busca && !etapa ? `${clientes(total)} na lista` : `${fmtNum(filtradas.length)} de ${fmtNum(total)} na lista`
  // com as etapas (S70) a tabela tem uma coluna a mais de 1280 px em diante
  const colunas = comEtapas ? 6 : 5
  const mudou = [
    entraram > 0 ? `${entraram === 1 ? '1 cliente entrou' : `${fmtNum(entraram)} clientes entraram`} (${entraram === 1 ? 'aparece' : 'aparecem'} ao atualizar)` : '',
    sairam > 0 ? `${sairam === 1 ? '1 saiu' : `${fmtNum(sairam)} saíram`}` : '',
  ].filter(Boolean).join(' e ')
  const botaoAtualizar = (
    <button type="button" className="link inline-flex items-center gap-1 disabled:opacity-60 max-md:min-h-11" onClick={atualizar} disabled={ocupado}>
      <RefreshCw className={cn('h-3.5 w-3.5', (atualizando || relendo) && 'animate-spin')} aria-hidden />Atualizar a lista
    </button>
  )

  // A linha que abre cada grupo dentro da lista: o nome, quantos são agora e o que o grupo quer dizer. Com a
  // ordem guardada, diz também onde estão as linhas que o número conta e que não estão embaixo dela.
  const aberturaDoGrupo = (g: GrupoDaLista) => {
    const sobra = g === 'hoje'
      ? (feitasEmHoje > 0 ? `${feitasEmHoje === 1 ? '1 já chamado continua aqui' : `${fmtNum(feitasEmHoje)} já chamados continuam aqui`} até a lista ser atualizada` : '')
      : (movidas[g] > 0 ? `${movidas[g] === 1 ? '1 continua marcado' : `${fmtNum(movidas[g])} continuam marcados`} em Chamar hoje até a lista ser atualizada` : '')
    return (
      <tr key={`abertura:${g}`} data-abertura={g}>
        <td colSpan={colunas} className="bg-surface-2 py-2 max-md:bg-transparent max-md:pb-0 max-md:pt-1">
          <span className="text-dense font-semibold text-fg">{ROTULO_DO_GRUPO[g]} · {fmtNum(noGrupo[g])}</span>
          <span className="text-label font-normal text-fg-muted max-md:block"><span className="max-md:hidden"> · </span>{apoioDoGrupo(g, comResultado)}{sobra && `; ${sobra}`}</span>
        </td>
      </tr>
    )
  }

  const linhaDoCliente = ({ linha: l, grupo: g, saiu }: LinhaNaTela) => {
    const wa = linkTelefone(l.telefone)
    const gravando = salvando.has(l.cliente_id)
    // celular, lista de uma pessoa: "ativação Milena" em todas as linhas não diz nada; fica só em quem é de outro ou de ninguém
    const responsavelDoFiltro = ehPessoa(filtro) && nomeNoFiltro(l.ativador, filtro)
    const estado = estadoDaLinha(l, hoje, { grupoNaTela: g, whatsAbertoAs: whatsAbertos[l.cliente_id], saiu, porContaNova: ehPessoa(filtro) && !l.ativador })
    // celular: o campo da nota só aparece na linha em que foi aberto ou em que já se escreveu (mesmo que a
    // pessoa apague tudo: o campo não some debaixo do dedo; só sai quando o contato é registrado). Com a S69
    // o seletor do resultado abre e fecha junto com ele.
    const notaAVista = notaAberta === l.cliente_id || l.cliente_id in notas || l.cliente_id in resultados
    // Apagado = não é para chamar agora: quem já foi chamado hoje (ou saiu) e quem está na espera, em Já
    // chamados. Só o nome, a situação, a etapa e o responsável; os contatos e os botões continuam com a tinta inteira.
    const apagada = estado.feita || estado.q.grupo === 'chamados' ? 'opacity-50' : undefined
    // S70: a etapa de quem nunca operou (sem a S70, ou para quem parou, nenhuma)
    const naEtapa: EtapaAtual | null = etapas && l.tipo === 'nunca' ? etapaAtual(etapas, l.etapasMarcadas, l.data_migracao) : null
    const diasEtapa = naEtapa ? diasNaEtapa(naEtapa, hoje) : null
    // o nome da etapa abre a janela; quem saiu da lista fica só com o texto (não há mais o que marcar aqui).
    // Não leva a altura mínima de toque (ela esticaria a linha de apoio): a área de toque vem da folga em volta.
    const etapaClicavel = (texto: string) => naEtapa && !saiu
      ? <button type="button" className={cn('link relative text-left min-h-0! after:absolute after:-inset-x-2 after:-inset-y-1.5 md:after:hidden', naEtapa.tipo === 'nao_informada' && 'font-normal text-fg-muted')}
          onClick={() => abrirEtapas(l)} aria-label={`Etapas de entrada de ${l.nome}: ${nomeDaEtapa(naEtapa)}${diasEtapa != null ? `, ${haDias(diasEtapa)}` : ''}`}>{texto}</button>
      : <span className={naEtapa?.tipo === 'nao_informada' ? undefined : 'font-medium text-fg'}>{texto}</span>
    return (
      <tr key={l.cliente_id} data-linha={l.cliente_id} data-grupo={g} data-feita={estado.feita || undefined}>
        {/* o nome abre a ficha; o WhatsApp é um alvo próprio (no celular, um botão ao lado do nome) */}
        {/* em tablet em pé (768 a 1023 px) a coluna do nome fica mais curta, para as cinco caberem */}
        <td className={cn('cel-titulo md:max-lg:max-w-[176px] lg:max-w-[240px]', apagada)}>
          <div className="max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center max-md:gap-x-3">
            <Link href={`${base}/clientes/${l.cliente_id}`} className="link font-medium md:block md:truncate max-md:flex max-md:min-h-11 max-md:items-center">{l.nome}</Link>
            <div className="flex items-center gap-1.5 md:mt-0.5">
              {/* o número só de 1024 px em diante: em tablet em pé a coluna é curta e fica só o atalho */}
              <span className="whitespace-nowrap text-micro tabular-nums text-fg-muted max-lg:hidden">{telefoneCurto(l.telefone) ?? 'sem telefone'}</span>
              {/* quem saiu da lista fica sem o atalho: não há onde registrar a mensagem que sairia por ele */}
              {wa && saiu ? null : wa
                ? <a href={wa} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp de ${l.nome}`} onClick={() => marcarWhatsAberto(corretora, hoje, l.cliente_id)}
                    className={buttonClasses('ghost', 'xs', 'md:h-6 md:gap-1 md:px-1.5 md:text-micro max-md:h-11 max-md:gap-1.5 max-md:border-line-strong max-md:px-3 max-md:text-dense! max-md:text-fg')}>
                    <MessageCircle className="h-3.5 w-3.5 max-md:h-4 max-md:w-4" aria-hidden /><span>WhatsApp</span>
                  </a>
                : <span className="text-label font-normal text-fg-muted max-lg:whitespace-nowrap lg:hidden">sem telefone</span>}
            </div>
          </div>
        </td>
        {/* S70, de 768 a 1279 px: a etapa numa linha a mais da Situação ("etapa Termo · há 3 dias"), sem alargar a coluna */}
        <CelulaSituacao linha={l} hoje={hoje} className={apagada} etapa={naEtapa ? (naEtapa.tipo === 'nao_informada'
          ? etapaClicavel(nomeDaEtapa(naEtapa))
          : <>etapa {etapaClicavel(nomeDaEtapa(naEtapa))}{diasEtapa != null && ` · ${haDias(diasEtapa)}`}</>) : undefined} />
        {/* S70, a coluna Etapa: de 1280 px em diante (col-p3), o nome curto e "há N dias" embaixo, ou "etapa não
            informada"; quem parou leva um traço. No celular a célula entra na linha de apoio ("etapa Termo, há 3
            dias"); quem parou não tem o que dizer ali (vazio). O texto quebra em vez de alargar a coluna. */}
        {comEtapas && (
          <td className={cn('col-p3 cel-sub', !naEtapa && 'vazio', apagada)} data-rotulo={naEtapa && naEtapa.tipo !== 'nao_informada' ? 'etapa' : undefined}>
            {naEtapa ? (
              <>
                <span className="block max-w-[7.5rem] max-md:inline max-md:max-w-none">{etapaClicavel(nomeDaEtapa(naEtapa))}</span>
                {diasEtapa != null && <span className="block whitespace-nowrap text-micro text-fg-muted max-md:inline max-md:text-label"><span className="md:hidden">, </span>{haDias(diasEtapa)}</span>}
              </>
            ) : <span className="text-fg-subtle">{TRACO}</span>}
          </td>
        )}
        {/* celular: "ativação Milena", o nome que este campo tem em Clientes ("resp." é o rótulo do
            Responsável do cliente, que é outro campo: "Não confundir"). Computador abaixo de 1280 px: o
            "trocar" desce para baixo do nome, para a coluna ficar da largura do nome */}
        <td className={cn('cel-sub whitespace-nowrap', responsavelDoFiltro && 'vazio', apagada)} data-rotulo={l.ativador ? 'ativação' : undefined}>
          <span className={l.ativador ? 'font-medium' : 'text-fg-muted'}>{textoResponsavel(l.ativador)}</span>
          {!saiu && (
            <button type="button" className="link ml-2 text-label after:absolute after:-inset-x-2 after:-inset-y-3 md:after:hidden md:max-xl:ml-0 md:max-xl:block" onClick={() => abrirTroca(l)}
              aria-label={`${l.ativador ? 'Trocar' : 'Atribuir'} o responsável pela ativação de ${l.nome}`}>{l.ativador ? 'trocar' : 'atribuir'}</button>
          )}
        </td>
        {/* A primeira linha é a de sempre ("3 · último 20/11"); embaixo, o aviso da linha: chamado hoje, quando
            chamar de novo, WhatsApp aberto sem registro. De 1280 px em diante os avisos correm em texto, um
            depois do outro; entre 768 e 1279 px, um embaixo do outro (ali quem dá a altura é a coluna das
            ações). No celular o aviso tem uma linha só dele. Em Chamar hoje o lugar do aviso existe mesmo vazio
            (uma linha no celular, duas de 1280 px em diante): a linha que recebe contato, ou um registro que
            chega, não muda de altura nem empurra as de baixo (medido em 390, 770, 1024, 1281 e 1366 px).
            Com o resultado do contato (S69) o último aviso é um botão em forma de link: "informar resultado",
            ou o resultado que o último contato já tem. No celular ele fica numa linha só dele, embaixo dos
            avisos, e o lugar reservado em Chamar hoje passa a ser de duas linhas: assim a linha que recebe
            contato continua sem mudar de altura quando o botão aparece. Ali o botão não leva a altura mínima
            de toque (ela esticaria a linha): a área de toque vem da folga em volta, como no "+ nota", com
            pouca folga para cima, para não pegar o toque de quem mira o "+ nota ou resultado" da linha de apoio. */}
        <td className={cn('cel-sub whitespace-nowrap', !l.contatos && 'text-fg-muted')}>
          <span className={cn('max-md:hidden', temContatoHoje(l, hoje) && 'font-medium')}>{textoContatos(l, hoje)}</span>
          <span className="md:hidden">{contatosPorExtenso(l, hoje)}</span>
          {/* só no celular: abre o campo da nota desta linha (no computador ele está sempre à vista) */}
          {!notaAVista && !saiu && (
            <button type="button" className="link ml-2 text-label after:absolute after:-inset-x-2 after:-inset-y-3 md:hidden" onClick={() => setNotaAberta(l.cliente_id)}
              aria-label={comResultado ? `Escrever uma nota ou escolher o resultado do contato com ${l.nome}` : `Escrever uma nota para o contato com ${l.nome}`}>{comResultado ? '+ nota ou resultado' : '+ nota'}</button>
          )}
          {(estado.avisos.length > 0 || g === 'hoje') && (
            <span className={cn('block whitespace-normal text-micro md:mt-0.5 md:max-xl:max-w-[184px] xl:max-w-[320px] max-md:mt-0.5 max-md:text-label', g === 'hoje' && (comResultado ? 'max-md:min-h-[2.7em] xl:min-h-[2.6em]' : 'max-md:min-h-[1.5em] xl:min-h-[2.6em]'), estado.avisos.length === 0 && 'md:max-xl:hidden')} data-aviso>
              {estado.avisos.map((a, i) => (
                <span key={a.texto} className={cn('md:max-xl:block', a.acao && 'max-md:block', COR_DO_AVISO[a.tom])}>{i > 0 && <span className={cn('text-fg-muted md:max-xl:hidden', a.acao && 'max-md:hidden')}> · </span>}{a.acao === 'resultado'
                  ? <button type="button" className="link after:absolute after:-inset-x-2 after:-top-1.5 after:-bottom-3 md:after:hidden max-md:min-h-0!" onClick={() => abrirResultado(l)}
                      aria-label={`Resultado do último contato com ${l.nome}: ${a.texto}`}>{a.texto}</button>
                  : a.texto}</span>
              ))}
            </span>
          )}
        </td>
        {/* cel-bloco: no celular a nota (quando aberta) e os dois botões ficam embaixo da linha, os botões com
            meia largura cada. No computador, até 1279 px, a nota fica em cima e os dois botões
            embaixo, sem os ícones: com tudo numa linha só a tabela passava da largura da janela e os botões
            iam parar atrás da rolagem. De 1280 px em diante, a nota e os botões na mesma linha.
            Nessa faixa do meio a largura sai dos botões, que não encolhem: a nota não pede largura própria e
            ocupa a deles; em tablet em pé, onde os dois não cabem lado a lado, o "Perdido" desce para baixo
            do "Registrar contato" em vez de ir para trás da rolagem. De 1280 px em diante a coluna tem só a
            largura do conteúdo (xl:w-px). Os botões ficam num grupo só do computador (no celular o grupo
            não existe: display contents).
            Quem saiu da lista com a tela aberta fica sem os botões: não há mais o que registrar aqui.
            Com o resultado do contato (S69) a coluna não alarga: a arrumação "campos em cima, botões embaixo,
            a largura sai dos botões" vai até 1535 px, e só de 1536 px em diante fica tudo numa linha (nota,
            resultado, botões). Em cima, a Nota e o Resultado ficam lado a lado de 1024 px em diante (o
            Resultado com um pouco mais de largura; se o bloco ficar estreito demais para os dois, ele desce
            para baixo da Nota); em tablet em pé, um embaixo do outro. No celular os dois abrem juntos no
            "+ nota ou resultado", cada um numa linha, com 44 px. O seletor é nativo e Enter nele não registra. */}
        <td className={cn('cel-bloco', comResultado ? '2xl:w-px' : 'xl:w-px')}>
          {!saiu && (
            <div className={cn('grid grid-cols-2 gap-2 md:flex md:flex-col md:items-stretch md:gap-1.5', comResultado ? 'md:max-2xl:ml-auto md:max-2xl:w-fit 2xl:flex-row 2xl:items-center 2xl:justify-end' : 'md:max-xl:ml-auto md:max-xl:w-fit xl:flex-row xl:items-center xl:justify-end')}>
              {comResultado ? (
                <div className={cn('col-span-2 flex flex-col gap-2 md:flex-row md:flex-wrap md:gap-1.5 md:max-2xl:w-0 md:max-2xl:min-w-full 2xl:contents', !notaAVista && 'max-md:hidden')}>
                  <input ref={el => { if (el) camposDeNota.current.set(l.cliente_id, el); else camposDeNota.current.delete(l.cliente_id) }}
                    className="field-sm w-full min-w-0 max-md:h-11 lg:max-2xl:min-w-16 lg:max-2xl:flex-1 2xl:w-28 2xl:shrink-0"
                    aria-label="Nota" placeholder="nota (opcional)" value={notas[l.cliente_id] ?? ''}
                    onChange={e => setNotas(n => ({ ...n, [l.cliente_id]: e.target.value }))}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); void registrar(l) } }} />
                  <select className="field-sm w-full min-w-0 max-md:h-11 lg:max-2xl:min-w-[6.5rem] lg:max-2xl:flex-[1.5] 2xl:w-40 2xl:shrink-0"
                    aria-label="Resultado" value={resultados[l.cliente_id] ?? ''}
                    onChange={e => setResultados(x => ({ ...x, [l.cliente_id]: e.target.value }))}>
                    <OpcoesDeResultado vazio="resultado (opcional)" comRespondeu={comRespondeu} />
                  </select>
                </div>
              ) : (
                <input ref={el => { if (el) camposDeNota.current.set(l.cliente_id, el); else camposDeNota.current.delete(l.cliente_id) }}
                  className={cn('field-sm col-span-2 w-full min-w-0 max-md:h-11 md:max-xl:w-0 md:max-xl:min-w-full xl:w-28 xl:shrink-0 2xl:w-40', !notaAVista && 'max-md:hidden')}
                  aria-label="Nota" placeholder="nota (opcional)" value={notas[l.cliente_id] ?? ''}
                  onChange={e => setNotas(n => ({ ...n, [l.cliente_id]: e.target.value }))}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); void registrar(l) } }} />
              )}
              {/* de 1280 px em diante os dois botões não quebram, também com os campos em cima deles (S69): a
                  coluna fica com a largura dos botões e não encolhe quando um aviso comprido aparece em outra linha */}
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
          )}
        </td>
      </tr>
    )
  }

  const dicaDoCartao = comResultado ? DICA_DO_CARTAO_COM_RESULTADO : DICA_DO_CARTAO
  // os grupos um embaixo do outro: cada um abre com a sua linha de título
  const corpo: ReactNode[] = []
  let grupoAnterior: GrupoDaLista | null = null
  for (const x of visiveis) {
    if (x.grupo !== grupoAnterior) { corpo.push(aberturaDoGrupo(x.grupo)); grupoAnterior = x.grupo }
    corpo.push(linhaDoCliente(x))
  }

  return (
    <>
      <Resumo frase={resumo.frase} apoio={resumo.apoio} />

      {/* Três grupos e o número do mês. Os grupos são atalhos: um toque mostra só aquele, outro toque volta a
          lista inteira. No celular a faixa vira uma fileira de etiquetas que rola de lado. */}
      <KpiRow cols={4} etiquetas>
        <CartaoDoGrupo rotulo={ROTULO_DO_GRUPO.hoje} n={numeros.hoje} nota={`de ${fmtNum(total)} na lista`} dica={dicaDoCartao.hoje} ativo={grupo === 'hoje'} onClick={() => escolherGrupo(grupo === 'hoje' ? '' : 'hoje')} />
        {(['chamados', 'decidir'] as const).map(g => (
          <CartaoDoGrupo key={g} rotulo={ROTULO_DO_GRUPO[g]} n={numeros[g]} nota={NOTA_DO_CARTAO[g]} dica={dicaDoCartao[g]} ativo={grupo === g} onClick={() => escolherGrupo(grupo === g ? '' : g)} />
        ))}
        {/* o Funil › Calendário tem um cartão com este mesmo nome e outra regra: o "i" avisa que os números não batem.
            No celular o cartão vira uma etiqueta que leva à aba Ativados (a explicação fica na aba). */}
        <KpiCard className="max-md:hidden!" label={`Ativados em ${mesCurto(mes)}`} value={ativadosNoMes}
          sub={<Link href={hrefAtivacao(base, { aba: 'ativados', ativacao: ativacaoNoEndereco })} className="link relative after:absolute after:-inset-3">ver na aba Ativados</Link>}
          dica={DICA_ATIVADOS_NO_MES} />
        <Link href={hrefAtivacao(base, { aba: 'ativados', ativacao: ativacaoNoEndereco })} className="kpi md:hidden">
          <span className="label block">Ativados em {mesCurto(mes)}</span>
          <span className="block tabular-nums text-fg">{ativadosNoMes}</span>
        </Link>
      </KpiRow>

      <Panel title={<span className="inline-flex items-center gap-1.5">{tituloLista}<Dica texto={comResultado ? DICA_LISTA_COM_RESULTADO : DICA_LISTA} /></span>}
        action={grupo
          ? <button type="button" className="chip" data-active="true" aria-label="Voltar a ver a lista inteira" onClick={() => escolherGrupo('')}>Só {ROTULO_DO_GRUPO[grupo]}<X className="h-3.5 w-3.5 shrink-0" aria-hidden /></button>
          : numeros.antiga > 0 ? <button type="button" className="link text-label max-md:inline-flex max-md:min-h-11 max-md:items-center" onClick={() => escolherGrupo('antiga')}>ver só a base antiga ({fmtNum(numeros.antiga)})</button> : undefined}>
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
                  <option value="nunca">{ROTULO_SITUACAO.nunca} · {fmtNum(porTipo.nunca)}</option>
                  <option value="parou">{ROTULO_SITUACAO.parou} · {fmtNum(porTipo.parou)}</option>
                  {/* S73: quem está em queda (sem a S73 não há nenhum) */}
                  {(porTipo.queda > 0 || situacao === 'queda') && <option value="queda">{ROTULO_SITUACAO.queda} · {fmtNum(porTipo.queda)}</option>}
                </select>
              </label>
              {/* S70: a etapa de quem nunca operou (as manuais na ordem, Primeiro giro e etapa não informada) */}
              {etapas && (
                <label className="flex flex-wrap items-center gap-2">
                  <span className="label whitespace-nowrap">Etapa</span>
                  <select className="field-sm max-w-[240px] max-md:max-w-none" value={etapa} onChange={e => escolherEtapa(etapaDoFiltro(e.target.value, etapas))}>
                    <option value="">Todas</option>
                    {etapas.map(e => <option key={e.id} value={e.nome_curto}>{e.nome_curto} · {fmtNum(porEtapa.get(e.nome_curto) ?? 0)}</option>)}
                    <option value={ETAPA_GIRO}>{NOME_PRIMEIRO_GIRO} · {fmtNum(porEtapa.get(ETAPA_GIRO) ?? 0)}</option>
                    <option value={ETAPA_SEM}>Etapa não informada · {fmtNum(porEtapa.get(ETAPA_SEM) ?? 0)}</option>
                  </select>
                </label>
              )}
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
          {etapa && (
            <button type="button" className="chip md:hidden" data-active="true" aria-label={`Tirar o filtro ${rotuloDoFiltroDeEtapa(etapa)}`} onClick={() => escolherEtapa('')}>
              {rotuloDoFiltroDeEtapa(etapa)}<X className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </button>
          )}
          {(situacao || busca || etapa) && <button type="button" className="link text-label max-md:inline-flex max-md:min-h-11 max-md:items-center max-md:px-1" onClick={limpar}>limpar</button>}
        </div>

        {/* Até onde a tela sabe: o que mudou desde que a ordem foi guardada, o que ficou sem registro, o último
            registro da automação (em alerta quando está atrasado) e a hora em que a lista foi lida. O botão
            relê o servidor e reorganiza a lista. */}
        <p className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-label text-fg-muted" data-situacao-da-lista>
          {mudou && <span className="font-medium text-warn">A lista mudou: {mudou}.</span>}
          {semRegistro > 0 && <span className="font-medium text-warn">{semRegistro === 1 ? '1 com WhatsApp aberto hoje e sem registro.' : `${fmtNum(semRegistro)} com WhatsApp aberto hoje e sem registro.`}</span>}
          {semApoio && <span className="font-medium text-warn">Não consegui ler agora os contatos feitos pelo lead nem os retornos combinados: a lista pode mandar chamar quem já foi chamado por lá.</span>}
          {automacao && <span className={cn(automacao.alerta && 'font-medium text-warn')}>{automacao.texto}</span>}
          <span>Lista lida às {lidaAs}.</span>
          {botaoAtualizar}
        </p>

        <div className="tbl-wrap max-h-[70vh]">
          <table className="tbl tbl-dense tbl-lista">
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Situação</th>
                {comEtapas && <th className="col-p3"><span className="inline-flex items-center gap-1">Etapa<Dica texto={DICA_ETAPA} /></span></th>}
                {/* abaixo de 1280 px a coluna leva o nome curto que ela tem em Clientes ("Ativação"), para a tabela caber */}
                <th><span className="inline-flex items-center gap-1"><span className="xl:hidden">Ativação</span><span className="max-xl:hidden">Responsável pela ativação</span><Dica texto={DICA_RESPONSAVEL} /></span></th>
                <th><span className="inline-flex items-center gap-1">Contatos<Dica texto={comResultado ? DICA_CONTATOS_COM_RESULTADO : DICA_CONTATOS} /></span></th>
                <th className="text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.length === 0 && (
                <LinhaVazia colunas={colunas}>
                  {casamAgora > 0
                    // há quem case com o filtro, mas a linha não está desenhada aqui: entrou depois de a ordem ser
                    // guardada, ou está marcada em Chamar hoje até a lista ser atualizada
                    ? <>{casamAgora === 1 ? '1 cliente com esse filtro aparece' : `${fmtNum(casamAgora)} clientes com esse filtro aparecem`} aqui quando a lista for atualizada. {botaoAtualizar}</>
                    : total > 0
                      ? <>{grupo && !situacao && !busca && !etapa ? `Ninguém em ${ROTULO_DO_GRUPO[grupo]} agora.` : etapa ? 'Nenhum cliente com essa busca, situação, etapa ou grupo.' : 'Nenhum cliente com essa busca, situação ou grupo.'} <button type="button" className={LINK_NO_VAZIO} onClick={limparTudo}>Limpar</button> para ver os {fmtNum(total)} da lista.</>
                      : filtro === FILTRO_TODOS
                        ? 'Ninguém para chamar agora. Quem migrar sem operar ou parar de operar aparece aqui sozinho.'
                        : <>{filtro === FILTRO_SEM ? `Nenhum cliente ${SEM_RESPONSAVEL_PELA_ATIVACAO} para chamar.` : `${filtro} não tem ninguém para chamar.`} <button type="button" className={LINK_NO_VAZIO} onClick={verTodos}>Ver a lista inteira</button>.</>}
                </LinhaVazia>
              )}
              {corpo}
            </tbody>
          </table>
        </div>
        <BotaoMostrarMais restantes={filtradas.length - visiveis.length} onClick={() => setLimite(limite + PASSO)} />
      </Panel>

      {/* "Já tem contato de hoje. Registrar outro?": a pergunta do segundo contato do dia, numa janela da casa
          (o diálogo do navegador travaria a rotina automática que usa o botão "Registrar contato"). A nota
          escrita na linha vai junto. Só o botão da linha se chama "Registrar contato"; aqui é "Registrar outro".
          O cursor entra em "Cancelar": com ele em "Registrar outro", um Enter repetido (ou o segundo toque de
          um clique duplo) gravava o contato dobrado sem ninguém ter lido a pergunta. */}
      <Modal open={!!repetindo} onClose={() => setRepetindo(null)} title="Já tem contato de hoje" subtitle={repetindo?.nome} size="sm"
        footer={<>
          <Button variant="secondary" autoFocus onClick={() => setRepetindo(null)}>Cancelar</Button>
          <Button onClick={() => { if (repetindo) void registrar(repetindo, true) }}>Registrar outro</Button>
        </>}>
        <p className="text-dense text-fg">Este cliente já tem contato registrado hoje. Registrar outro?</p>
        {repetindo && notas[repetindo.cliente_id]?.trim() && <p className="mt-2 text-label text-fg-muted">Nota: {notas[repetindo.cliente_id].trim()}</p>}
        {/* S69: o resultado escolhido na linha vai junto, como a nota */}
        {repetindo && resultadoDaLinha(repetindo.cliente_id) && <p className="mt-2 text-label text-fg-muted">Resultado: {rotuloDoResultado(resultadoDaLinha(repetindo.cliente_id)!)}</p>}
      </Modal>

      {/* o mesmo desenho do "Marcar como perdido" de Leads, com os motivos de cliente */}
      {/* enquanto grava a janela não fecha: se o servidor recusar, a mensagem tem de ter onde aparecer */}
      <Modal open={!!perdendo} onClose={() => { if (!fechando) setPerdendo(null) }} title="Marcar como perdido" subtitle={perdendo?.nome}
        footer={<><Button variant="secondary" disabled={fechando} onClick={() => setPerdendo(null)}>Cancelar</Button><Button variant="danger" onClick={perder} loading={fechando}>Marcar perdido</Button></>}>
        {erroPerda && <Alert tone="danger" className="mb-3">{erroPerda}</Alert>}
        {perdendo && <MotivoPerda key={perdendo.cliente_id} valor={motivo} onChange={setMotivo} motivos={MOTIVOS_PERDIDO_CLIENTE} label="Motivo" autoFocus
          hint="Tira o cliente da lista: ninguém precisa mais chamar. A conta, a receita e a comissão não mudam. Dá para desfazer na aba Perdidos." />}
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

      {/* S69, informar depois com um toque: o resultado do último contato da rodada e, embaixo, os atalhos de
          "Chamar de novo" (o retorno combinado que está valendo aparece ali, com o "tirar o retorno") */}
      <JanelaDoResultado aberta={!!informando} nome={informando?.nome} contato={informando?.ultimoContato} atual={linhaDaJanela?.ultimoResultado ?? null}
        gravando={gravandoResultado} erro={erroResultado} onEscolher={informar} onFechar={() => setInformando(null)} comRespondeu={comRespondeu}
        retorno={{ atual: linhaDaJanela ? quandoChamar(linhaDaJanela, hoje).retorno : null, hoje, onEscolher: combinarRetorno }} />

      {/* S70: as etapas de entrada do cliente. Quem está na lista para chamar já tem conta e vínculo (migrou e
          nunca operou): as duas automáticas aparecem feitas, com a data da migração no vínculo */}
      {etapas && (
        <JanelaDasEtapas aberta={!!etapando} nome={etapando?.linha.nome} erro={erroEtapa} onFechar={() => setEtapando(null)}
          etapas={etapas} marcas={etapando?.marcas ?? []} hoje={hoje} gravando={gravandoNaEtapa} onGravar={gravarEtapa}
          automaticas={{ contaAberta: true, migrado: true, migracao: etapando?.linha.data_migracao ?? null }} />
      )}
    </>
  )
}
