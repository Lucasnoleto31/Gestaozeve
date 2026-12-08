'use client'

// Ativação › Fila do dia (S73). Pedido de 07/12/2026, resumo aprovado em 08/12 ("Pode aplicar"): "A fila do
// dia tem sempre 10 clientes, nem mais nem menos (se não tiver 10 elegíveis, mostra os que tiver). A lista do
// dia fica fixa depois de montada: não muda ao longo do dia nem quando ela marca um resultado."
// A fila chega montada do servidor (dadosDaFila: montar_fila_do_dia guarda os 10 no banco na primeira vez que
// alguém abre a aba no dia); esta tela desenha os cartões na ordem gravada e registra os cliques. Nenhum cartão
// muda de lugar nem some: quem recebeu a tentativa fica com "✓ não respondeu às 10:32 · próximo contato: qui
// 17/12"; quem operou ou foi marcado como perdido fica com a marca.
// Cada cartão: a posição, o nome (abre a ficha), o WhatsApp, a situação e a linha da tentativa ("Tentativa 3 ·
// última: qui 03/12 às 10:14, não respondeu · próximo contato: hoje"); embaixo, os botões "Chamou e não
// respondeu", "Respondeu" e "Sem interesse / número errado" (este pergunta qual dos dois e marca o Perdido).
// Depois do "Respondeu" aparecem o detalhe opcional (vai operar, dúvida, sem margem, prejuízo) e o retorno
// combinado (amanhã, em 3 dias, em 1 semana: os atalhos da janela do resultado de Para chamar). Uma tentativa
// por dia: "trocar o resultado" reabre os botões e troca o resultado da tentativa de hoje (registrarLigacao).
// O cartão muda na hora do clique (aposContatoNaLista) e a página que volta com a ação confirma. Nada aqui abre
// diálogo do navegador, e nenhum botão repete o nome dos de Para chamar ("Registrar contato", "Perdido"), que a
// rotina automática procura pelo texto.
// Celular (DESIGN.md §8): o nome com o WhatsApp ao lado, a situação embaixo, a linha da tentativa e os botões
// na largura toda, um embaixo do outro, com 44 px; a nota fica atrás do "+ nota".
import Link from 'next/link'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, MessageCircle } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Alert } from '@/components/ui/Alert'
import { useToast } from '@/components/ui/Toast'
import { buttonClasses } from '@/components/ui/buttonStyles'
import { Resumo } from '@/components/gestao/Resumo'
import { agendarContato } from '@/lib/gestao/acoesFila'
import { registrarLigacao, type BotaoDaLigacao } from '@/lib/gestao/acoesAtivacao'
import { nomeNoFiltro, situacaoDaLinha, type LinhaParaChamar } from '@/lib/gestao/ativacao'
import { aposContatoNaLista, aposResultadoNaLista, atalhosDeRetorno, quandoChamar } from '@/lib/gestao/chamarHoje'
import { TAMANHO_DA_FILA, estadoNaFila, textoDaTentativa, textoDeQuemSaiu, textoDoFeito, textoDoPerdido, type EstadoNaFila } from '@/lib/gestao/filaDoDia'
import type { DadosDaFila, ItemDaFilaNaTela } from '@/lib/gestao/consultasAtivacao'
import { diaComSemana } from '@/lib/gestao/contatos'
import { linkTelefone } from '@/lib/gestao/fila'
import { telefoneCurto } from '@/lib/gestao/listaClientes'
import { horaBrasil } from '@/lib/gestao/mensagens'
import type { ResultadoDoContato } from '@/lib/gestao/origens'
import type { Corretora } from '@/lib/corretoras'
import { fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'
import { marcarWhatsAberto, useWhatsAbertos } from './whatsAberto'

type Ok = Extract<DadosDaFila, { estado: 'ok' }>
type ItemNaTela = ItemDaFilaNaTela & { estado: EstadoNaFila }
// As duas ações que os cartões usam. Para ver a tela com dados de exemplo, sem gravar no banco, quem a desenha
// pode passar outras com a mesma forma; a página passa as de sempre.
export type AcoesDaFila = { registrarLigacao: typeof registrarLigacao; agendarContato: typeof agendarContato }
const ACOES_DO_BANCO: AcoesDaFila = { registrarLigacao, agendarContato }
type Props = {
  dados: DadosDaFila
  corretora: Corretora
  base: string
  hoje: string
  filtro: string            // a pessoa da fila (o valor do seletor)
  usuario: string           // quem está logado: o nome que a marca de Perdido leva até o servidor confirmar
  hrefChamarHoje: string    // Para chamar, em Chamar hoje, com o mesmo responsável
  hrefRetornos: string
  acoes?: AcoesDaFila
}

const BOTOES: readonly { botao: BotaoDaLigacao; rotulo: string }[] = [
  { botao: 'nao_respondeu', rotulo: 'Chamou e não respondeu' },
  { botao: 'respondeu', rotulo: 'Respondeu' },
]
const ROTULO_SEM_INTERESSE = 'Sem interesse / número errado'
// o detalhe do "Respondeu" (opcional): os resultados de quem respondeu, com o nome curto de sempre
const DETALHES: readonly { botao: BotaoDaLigacao; resultado: ResultadoDoContato; rotulo: string }[] = [
  { botao: 'vai_operar', resultado: 'vai_operar', rotulo: 'vai operar' },
  { botao: 'duvida', resultado: 'duvida', rotulo: 'dúvida ou problema' },
  { botao: 'sem_margem', resultado: 'sem_margem', rotulo: 'sem margem agora' },
  { botao: 'prejuizo', resultado: 'prejuizo', rotulo: 'parou por prejuízo' },
]
const DA_RESPOSTA: ReadonlySet<ResultadoDoContato> = new Set(['respondeu', 'vai_operar', 'duvida', 'sem_margem', 'prejuizo'])
const MOTIVO_DO_BOTAO: Partial<Record<BotaoDaLigacao, string>> = { sem_interesse: 'Sem interesse', numero_errado: 'Número incorreto' }
const SEM_RESPOSTA_DO_SERVIDOR = 'Sem resposta do servidor. Recarregue a página e confira o cartão antes de tentar de novo.'
const clientes = (n: number) => `${fmtNum(n)} ${n === 1 ? 'cliente' : 'clientes'}`

// O botão que corresponde ao resultado da tentativa de hoje (o que fica marcado ao trocar o resultado)
function botaoDoResultado(r: ResultadoDoContato): BotaoDaLigacao | null {
  if (r === 'sem_resposta') return 'nao_respondeu'
  if (r === 'nao_quer' || r === 'numero_incorreto') return 'sem_interesse'
  return DA_RESPOSTA.has(r) ? 'respondeu' : null
}

// O que foi feito nesta tela desde que o servidor mandou a fila (`base` = os itens que ele mandou): a linha de
// cada cliente depois do clique e quem foi marcado como perdido (com o motivo). A página seguinte já traz isso.
type Aqui = { base: unknown; linhas: Map<string, LinhaParaChamar>; perdidos: Map<string, string | null> }
const nadaAqui = (base: unknown): Aqui => ({ base, linhas: new Map(), perdidos: new Map() })

export function FilaDoDia(props: Props) {
  const { dados } = props
  if (dados.estado === 'ok') return <ListaDaFila {...props} dados={dados} />
  return <FilaSemCartoes dados={dados} />
}

function FilaSemCartoes({ dados }: { dados: Exclude<DadosDaFila, Ok> }) {
  const router = useRouter()
  if (dados.estado === 'sem_pessoa') {
    return (
      <Alert title="A fila do dia é de uma pessoa">
        Escolha um nome em “Responsável pela ativação”: cada pessoa tem a sua fila de hoje, com até {fmtNum(TAMANHO_DA_FILA)} clientes.
      </Alert>
    )
  }
  if (dados.estado === 'sem_s73') return <Alert tone="warn" title="A fila do dia ainda não está no banco">Rode a S73 no Supabase.</Alert>
  return (
    <Alert tone="danger" title="Não consegui montar a fila de hoje">
      <p>{dados.erro}</p>
      <button type="button" className="link mt-1 max-md:min-h-11" onClick={() => router.refresh()}>Tentar de novo</button>
    </Alert>
  )
}

function ListaDaFila({ dados, corretora, base, hoje, filtro, usuario, hrefChamarHoje, hrefRetornos, acoes = ACOES_DO_BANCO }: Props & { dados: Ok }) {
  const { avisar } = useToast()
  const whatsAbertos = useWhatsAbertos(corretora, hoje)
  const [aquiDe, setAquiDe] = useState<Aqui>(() => nadaAqui(dados.itens))
  const aqui = aquiDe.base === dados.itens ? aquiDe : null
  const mexerAqui = (baseNoClique: unknown, fn: (a: Aqui) => Aqui) => setAquiDe(a => fn(a.base === baseNoClique ? a : nadaAqui(baseNoClique)))

  const itens = useMemo<ItemNaTela[]>(() => dados.itens.map(i => {
    const linha = i.linha ? aqui?.linhas.get(i.cliente_id) ?? i.linha : null
    const motivo = aqui?.perdidos.get(i.cliente_id)
    const perdido = i.perdido ?? (motivo !== undefined ? { motivo, marcado_em: hoje, marcado_por_nome: usuario || null } : null)
    return { ...i, linha, perdido, estado: estadoNaFila(linha, perdido != null, hoje) }
  }), [dados.itens, aqui, hoje, usuario])

  // Um clique num dos botões: registra (ou troca) a tentativa de hoje e, em "sem interesse" e "número errado",
  // marca o Perdido. Devolve o erro para o cartão mostrar, ou null.
  const registrar = async (i: ItemNaTela, botao: BotaoDaLigacao, nota: string | null): Promise<string | null> => {
    const baseNoClique = dados.itens
    try {
      const r = await acoes.registrarLigacao(corretora, i.cliente_id, botao, nota)
      if (!r.ok) return r.erro
      const { resultado, novo, em, perdido, erroPerdido } = r.dados
      const l = i.linha
      mexerAqui(baseNoClique, a => ({
        ...a,
        linhas: l ? new Map(a.linhas).set(i.cliente_id, novo ? aposContatoNaLista(l, hoje, resultado, em) : aposResultadoNaLista(l, resultado, hoje)) : a.linhas,
        perdidos: perdido ? new Map(a.perdidos).set(i.cliente_id, MOTIVO_DO_BOTAO[botao] ?? null) : a.perdidos,
      }))
      // o contato entrou e a marca não: o cartão fica com o resultado e em Para decidir, e o aviso diz o que faltou
      if (erroPerdido) avisar({ titulo: `Contato registrado, mas o Perdido não foi marcado · ${i.nome}`, detalhe: erroPerdido, tom: 'loss' })
      return null
    } catch {
      return SEM_RESPOSTA_DO_SERVIDOR
    }
  }
  // "Chamar de novo" depois do "Respondeu": grava (ou tira, com null) o retorno combinado, o mesmo da ficha
  const combinar = async (i: ItemNaTela, dia: string | null): Promise<string | null> => {
    const baseNoClique = dados.itens
    try {
      const r = await acoes.agendarContato({ tipo: 'cliente', id: i.cliente_id, corretora }, dia)
      if (!r.ok) return r.erro
      const l = i.linha, marcado = r.dados.proximo
      if (l) mexerAqui(baseNoClique, a => ({ ...a, linhas: new Map(a.linhas).set(i.cliente_id, { ...l, proximo: marcado }) }))
      return null
    } catch {
      return SEM_RESPOSTA_DO_SERVIDOR
    }
  }

  const n = itens.length
  const faltam = itens.reduce((x, i) => (i.estado === 'chamar' ? x + 1 : x), 0)
  const retornos = itens.filter(i => i.motivo === 'retorno')
  const novos = itens.filter(i => i.motivo !== 'retorno')
  const frase = n === 0 ? `${filtro} não tem ninguém na fila de hoje.`
    : `${filtro} tem ${clientes(n)} na fila de hoje: ${faltam === 0 ? 'nenhum falta' : faltam === 1 ? 'falta 1' : `faltam ${fmtNum(faltam)}`}.`
  const montada = dados.montadaEm ? `Montada às ${horaBrasil(new Date(dados.montadaEm))}${dados.montadaPorNome ? ` por ${dados.montadaPorNome}` : ''}; não muda ao longo do dia.` : ''
  const apoio = n === 0 ? 'Ninguém da lista está em Chamar hoje.' : [
    `${[retornos.length ? `${fmtNum(retornos.length)} ${retornos.length === 1 ? 'retorno' : 'retornos'}` : '', novos.length ? `${fmtNum(novos.length)} na primeira tentativa` : ''].filter(Boolean).join(' e ')}.`,
    n < TAMANHO_DA_FILA ? `Não havia ${fmtNum(TAMANHO_DA_FILA)} para chamar hoje.` : '',
    montada,
  ].filter(Boolean).join(' ')
  const grupos = [
    { chave: 'retorno', rotulo: 'Retornos', itens: retornos },
    { chave: 'novo', rotulo: 'Primeira tentativa', itens: novos },
  ].filter(g => g.itens.length > 0)

  return (
    <div className="space-y-6 max-md:space-y-5">
      <Resumo frase={frase} apoio={apoio} />
      {n === 0 ? (
        <p className="text-dense text-fg-muted">Quem volta nos próximos dias está em <Link href={hrefRetornos} className="link">Retornos agendados</Link>.</p>
      ) : (
        <div className="max-w-4xl space-y-6 max-md:space-y-5">
          {grupos.map(g => (
            <section key={g.chave} aria-label={`${g.rotulo}: ${clientes(g.itens.length)}`}>
              <h2 className="label mb-2">{g.rotulo} · {fmtNum(g.itens.length)}</h2>
              <ol className="space-y-3" start={g.itens[0].posicao}>
                {g.itens.map(i => (
                  <CartaoDaFila key={i.cliente_id} item={i} dia={dados.dia} hoje={hoje} filtro={filtro} corretora={corretora} base={base}
                    whatsAbertoAs={whatsAbertos[i.cliente_id]} registrar={registrar} combinar={combinar} />
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
      {dados.foraDaFila > 0 && (
        <p className="max-w-4xl text-dense text-fg-muted">
          Mais {clientes(dados.foraDaFila)} em Chamar hoje {dados.foraDaFila === 1 ? 'ficou' : 'ficaram'} fora da fila e {dados.foraDaFila === 1 ? 'continua' : 'continuam'} em <Link href={hrefChamarHoje} className="link">Para chamar</Link>.
        </p>
      )}
    </div>
  )
}

// Os chips do detalhe e do retorno: em fileira no computador; no celular, em duas colunas (o texto quebra e o alvo
// continua com 44 px), para o cartão de quem respondeu não virar uma coluna de sete linhas
function Opcoes({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 max-md:grid max-md:grid-cols-2">
      <span className="label max-md:col-span-2">{rotulo}</span>
      {children}
    </div>
  )
}
const CHIP_NA_GRADE = 'max-md:w-full max-md:whitespace-normal max-md:text-left max-md:leading-tight'

function CartaoDaFila({ item, dia, hoje, filtro, corretora, base, whatsAbertoAs, registrar, combinar }: {
  item: ItemNaTela
  dia: string                 // o dia da fila
  hoje: string
  filtro: string
  corretora: Corretora
  base: string
  whatsAbertoAs: string | undefined
  registrar: (i: ItemNaTela, botao: BotaoDaLigacao, nota: string | null) => Promise<string | null>
  combinar: (i: ItemNaTela, dia: string | null) => Promise<string | null>
}) {
  const [nota, setNota] = useState('')
  const [notaAberta, setNotaAberta] = useState(false)   // celular: o campo da nota fica recolhido atrás do "+ nota"
  const [escolhendo, setEscolhendo] = useState(false)   // "Sem interesse / número errado": qual dos dois
  const [trocando, setTrocando] = useState(false)       // depois da tentativa: os botões de volta, para trocar o resultado
  const [gravando, setGravando] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const campoDaNota = useRef<HTMLInputElement>(null)
  const ocupado = gravando != null

  const { linha: l, estado } = item
  const q = l ? quandoChamar(l, hoje) : null
  const t = l?.ultimaTentativa?.dia === hoje ? l.ultimaTentativa : null
  const marcado = t ? botaoDoResultado(t.resultado) : null
  const saiu = estado === 'operou' || estado === 'perdido'
  const comBotoes = !saiu && (estado === 'chamar' || trocando)
  const wa = linkTelefone(item.telefone)
  const situacao = item.situacao ? situacaoDaLinha(item.situacao, hoje) : null
  const telefone = telefoneCurto(item.telefone)
  // o cliente passou para outra pessoa depois de a fila ser montada (a fila não muda); a conta nova sem ninguém no campo
  const deOutro = l?.ativador && !nomeNoFiltro(l.ativador, filtro) ? l.ativador : null
  const apoio = [
    situacao ? (situacao.apoio ? `${situacao.texto}, ${situacao.apoio}` : situacao.texto) : null,
    deOutro ? `agora na lista de ${deOutro}` : l && !l.ativador ? 'sem responsável pela ativação' : null,
  ].filter(Boolean).join(' · ')

  const texto = estado === 'perdido' && item.perdido ? textoDoPerdido(item.perdido, hoje)
    : estado === 'operou' || !l ? textoDeQuemSaiu(item.ultimoGiro, dia)
    : estado === 'feito' ? textoDoFeito(l, hoje, false)
    : textoDaTentativa(l, q?.chamarEm ?? item.chamarEm, hoje, q?.retorno != null)
  const tom = estado === 'feito' || estado === 'operou' ? 'font-medium text-gain' : 'text-fg'

  const clicar = async (botao: BotaoDaLigacao) => {
    if (ocupado) return
    setGravando(botao); setErro(null)
    const e = await registrar(item, botao, estado === 'chamar' && nota.trim() ? nota.trim() : null)
    setGravando(null)
    if (e) { setErro(e); return }
    setNota(''); setNotaAberta(false); setEscolhendo(false); setTrocando(false)
  }
  const retornar = async (d: string | null) => {
    if (ocupado) return
    setGravando(`retorno:${d ?? ''}`); setErro(null)
    const e = await combinar(item, d)
    setGravando(null)
    if (e) setErro(e)
  }
  const abrirNota = () => { setNotaAberta(true); requestAnimationFrame(() => campoDaNota.current?.focus()) }
  const girando = (chave: string) => (gravando === chave ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null)

  return (
    <li className="panel p-4 md:p-5" data-fila={item.cliente_id} data-estado={estado}>
      <div className="flex items-start gap-3 md:gap-4">
        <span className="mt-0.5 w-5 shrink-0 text-right text-dense font-semibold tabular-nums text-fg-subtle max-md:mt-3" aria-hidden>{item.posicao}</span>
        <div className="min-w-0 flex-1">
          {/* o nome abre a ficha; o WhatsApp é um alvo próprio, ao lado (quem saiu da lista fica sem ele) */}
          <div className="flex items-center justify-between gap-3 md:justify-start">
            <Link href={`${base}/clientes/${item.cliente_id}`} className="link min-w-0 text-body font-semibold max-md:flex max-md:min-h-11 max-md:items-center">{item.nome}</Link>
            {wa && !saiu && (
              <a href={wa} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp de ${item.nome}`} onClick={() => marcarWhatsAberto(corretora, hoje, item.cliente_id)}
                className={buttonClasses('ghost', 'xs', 'md:h-7 md:gap-1 md:px-2 max-md:h-11 max-md:gap-1.5 max-md:border-line-strong max-md:px-3 max-md:text-dense! max-md:text-fg')}>
                <MessageCircle className="h-3.5 w-3.5 max-md:h-4 max-md:w-4" aria-hidden /><span>WhatsApp</span>
              </a>
            )}
            {!wa && !saiu && <span className="shrink-0 text-label text-fg-muted">sem telefone</span>}
          </div>
          {(apoio || telefone) && (
            <p className="mt-0.5 text-label text-fg-muted">
              {apoio}{telefone && <span className="tabular-nums max-lg:hidden">{apoio ? ' · ' : ''}{telefone}</span>}
            </p>
          )}

          {/* a linha da tentativa: antes, a tentativa que vem; depois, o resultado e o próximo contato */}
          <p className={cn('mt-2 text-dense', tom)} aria-live="polite">{texto}</p>
          {estado === 'chamar' && whatsAbertoAs && <p className="mt-0.5 text-label font-medium text-warn">WhatsApp aberto às {whatsAbertoAs} · falta marcar o resultado</p>}

          {comBotoes && !escolhendo && (
            <div className="mt-3 flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
              {estado === 'chamar' && !notaAberta && (
                <button type="button" className="link self-start text-label md:hidden" onClick={abrirNota}>+ nota</button>
              )}
              {estado === 'chamar' && (
                <input ref={campoDaNota} className={cn('field-sm w-full min-w-0 max-md:h-11 md:w-52 md:flex-none', !notaAberta && 'max-md:hidden')}
                  aria-label="Nota da ligação" placeholder="nota (opcional)" maxLength={500} value={nota} disabled={ocupado}
                  onChange={e => setNota(e.target.value)} />
              )}
              {BOTOES.map(b => (
                <Button key={b.botao} variant={trocando && marcado === b.botao ? 'primary' : 'secondary'} size="sm" className="max-md:h-11 max-md:w-full"
                  aria-pressed={trocando ? marcado === b.botao : undefined} loading={gravando === b.botao} disabled={ocupado} onClick={() => void clicar(b.botao)}>
                  {b.rotulo}
                </Button>
              ))}
              <Button variant={trocando && marcado === 'sem_interesse' ? 'primary' : 'secondary'} size="sm" className="max-md:h-11 max-md:w-full"
                aria-pressed={trocando ? marcado === 'sem_interesse' : undefined} disabled={ocupado} onClick={() => setEscolhendo(true)}>
                {ROTULO_SEM_INTERESSE}
              </Button>
              {trocando && <button type="button" className="link self-start text-label max-md:min-h-11 md:self-auto" disabled={ocupado} onClick={() => setTrocando(false)}>cancelar</button>}
            </div>
          )}
          {comBotoes && escolhendo && (
            <div className="mt-3">
              <p className="text-label text-fg-muted">Qual dos dois? O cliente vai para Perdidos, onde dá para desfazer.</p>
              <div className="mt-2 flex flex-col gap-2 md:flex-row md:items-center">
                <Button variant="secondary" size="sm" className="max-md:h-11 max-md:w-full" loading={gravando === 'sem_interesse'} disabled={ocupado} onClick={() => void clicar('sem_interesse')}>Sem interesse</Button>
                <Button variant="secondary" size="sm" className="max-md:h-11 max-md:w-full" loading={gravando === 'numero_errado'} disabled={ocupado} onClick={() => void clicar('numero_errado')}>Número errado</Button>
                <button type="button" className="link self-start text-label max-md:min-h-11 md:self-auto" disabled={ocupado} onClick={() => setEscolhendo(false)}>voltar</button>
              </div>
            </div>
          )}

          {/* depois da tentativa: o detalhe e o retorno de quem respondeu, e o "trocar o resultado" */}
          {estado === 'feito' && !trocando && l && t && (
            <>
              {DA_RESPOSTA.has(t.resultado) && (
                <div className="mt-3 space-y-2">
                  <Opcoes rotulo="Detalhe (opcional)">
                    {DETALHES.map(d => {
                      const ativo = t.resultado === d.resultado
                      return (
                        <button key={d.botao} type="button" className={cn('chip', CHIP_NA_GRADE)} data-active={ativo} aria-pressed={ativo} disabled={ocupado}
                          onClick={() => void clicar(ativo ? 'respondeu' : d.botao)}>
                          {girando(d.botao) ?? (ativo && girando('respondeu'))}{d.rotulo}
                        </button>
                      )
                    })}
                  </Opcoes>
                  <Opcoes rotulo="Chamar de novo">
                    {atalhosDeRetorno(hoje).map(a => {
                      const ativo = l.proximo === a.dia
                      return (
                        <button key={a.rotulo} type="button" className={cn('chip', CHIP_NA_GRADE, 'max-md:flex-col max-md:items-start max-md:justify-center max-md:gap-0')}
                          data-active={ativo} aria-pressed={ativo} disabled={ocupado}
                          onClick={() => void retornar(ativo ? null : a.dia)}>
                          {girando(`retorno:${ativo ? '' : a.dia}`)}{a.rotulo}<span className="font-normal tabular-nums text-fg-muted">{diaComSemana(a.dia)}</span>
                        </button>
                      )
                    })}
                  </Opcoes>
                </div>
              )}
              <button type="button" className="link mt-2 text-label max-md:min-h-11" disabled={ocupado} onClick={() => { setTrocando(true); setErro(null) }}>trocar o resultado</button>
            </>
          )}
          {erro && <p role="alert" className="mt-2 text-label font-medium text-loss">{erro}</p>}
        </div>
      </div>
    </li>
  )
}
