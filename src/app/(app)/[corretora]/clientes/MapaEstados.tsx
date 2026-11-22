'use client'

// Clientes › Mapa: o Brasil em 3D, um bloco por estado, com a altura e o tom pelo número de clientes; ao
// lado, a mesma conta em tabela. Girar é arrastar para os lados (ou os dois botões); tocar num estado
// mostra os números dele e o caminho para a lista só com os clientes de lá.
// A cena (three.js e o contorno dos estados) só é baixada aqui, no navegador, quando a aba abre.
import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Compass, RotateCcw, RotateCw } from 'lucide-react'
import { IconButton } from '@/components/ui/Button'
import { Panel } from '@/components/ui/Panel'
import { BarraCelula, TRACO, n0, rCurto } from '@/components/gestao/Celulas'
import { SEM_UF, resumoDoEstado, type LinhaEstado, type Soma, type Uf } from '@/lib/gestao/estados'
import { fmtNum, fmtPct } from '@/lib/format'
import { rgbDe, useTokens } from '@/lib/tokens'
import { cn } from '@/lib/utils'
import type { Cena, CoresMapa } from './cenaMapa'

type Medida = 'clientes' | 'operaram'

// O rótulo "SP 485" em cima do bloco: uma plaquinha neutra, legível nos dois temas sobre qualquer tom
const ROTULO = 'absolute left-0 top-0 whitespace-nowrap rounded-sm border border-line bg-popover px-1.5 py-0.5 text-micro font-medium leading-tight text-fg-muted tabular-nums [&>b]:font-semibold [&>b]:text-fg'
// Espaço que não quebra: na lista do celular cada fato da linha de apoio fica inteiro ("47 operaram", "29,1% da base")
const NBSP = '\u00A0'
// Na lista do celular a barra da célula sai: fica só o número, à direita
const SEM_BARRA = 'max-md:[&>span:first-child]:hidden'
// Enquanto os tokens do tema não chegam (primeiro desenho): cinzas neutros
const CORES_PADRAO: CoresMapa = { fundo: [128, 128, 128], tinta: [200, 200, 200], apagado: [110, 110, 110] }

export function MapaEstados({ estados, total, semEstado, base, mes, mesParam, parceiro }: {
  estados: LinhaEstado[]     // os 27, quem tem mais clientes primeiro
  total: Soma                // a base inteira da corretora
  semEstado: Soma            // quem está sem estado no cadastro
  base: string               // '/genial'
  mes: string                // 'nov/26'
  mesParam: string | null    // '2026-10' quando o mês foi escolhido na tela
  parceiro: string | null    // o parceiro escolhido no filtro: a conta é só dos clientes dele (null = a base inteira)
}) {
  const [medida, setMedida] = useState<Medida>('clientes')
  const [escolhido, setEscolhido] = useState<Uf | null>(null)   // toque ou clique: fica até tocar de novo
  const [passando, setPassando] = useState<Uf | null>(null)     // mouse em cima (do mapa ou da linha da tabela)
  const [situacao, setSituacao] = useState<'carregando' | 'pronta' | 'falhou'>('carregando')
  const alvo = useRef<HTMLDivElement>(null)
  const camada = useRef<HTMLDivElement>(null)
  const cena = useRef<Cena | null>(null)

  const t = useTokens()
  const cores = useMemo<CoresMapa>(() => {
    const fundo = rgbDe(t.surface), tinta = rgbDe(t.fg), apagado = rgbDe(t.surface3)
    return fundo && tinta && apagado ? { fundo, tinta, apagado } : CORES_PADRAO
  }, [t])
  const valores = useMemo(() => Object.fromEntries(estados.map(e => [e.uf, e[medida]])), [estados, medida])
  const destaque = passando ?? escolhido

  // o que a cena precisa ao nascer (ela é criada depois que o módulo chega) fica à mão aqui
  const atual = useRef({ valores, cores, destaque })
  useEffect(() => { atual.current = { valores, cores, destaque } })

  useEffect(() => {
    let vivo = true
    let criada: Cena | null = null
    import('./cenaMapa').then(({ criarCena }) => {
      if (!vivo || !alvo.current || !camada.current) return
      criada = criarCena({
        alvo: alvo.current, camadaRotulos: camada.current, classeRotulo: ROTULO,
        cores: atual.current.cores, valores: atual.current.valores,
        semMovimento: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        aoEscolher: uf => setEscolhido(a => (uf == null || uf === a ? null : (uf as Uf))),
        aoPassar: uf => setPassando(uf as Uf | null),
      })
      criada.destacar(atual.current.destaque)
      cena.current = criada
      setSituacao('pronta')
    }).catch(() => {
      // sem WebGL ou sem o módulo: os números continuam na tabela. Tira o que a cena tiver deixado pela metade.
      if (!vivo) return
      alvo.current?.replaceChildren()
      camada.current?.replaceChildren()
      setSituacao('falhou')
    })
    return () => { vivo = false; criada?.destruir(); cena.current = null }
  }, [])
  useEffect(() => { cena.current?.mudarValores(valores) }, [valores])
  useEffect(() => { cena.current?.mudarCores(cores) }, [cores])
  useEffect(() => { cena.current?.destacar(destaque) }, [destaque])

  const comCliente = estados.filter(e => e.clientes > 0)
  const semCliente = estados.filter(e => e.clientes === 0)
  const ativo = destaque ? estados.find(e => e.uf === destaque) ?? null : null
  // a lista de clientes do estado (e do parceiro, quando há um escolhido)
  const hrefLista = (uf: string) => `${base}/clientes?uf=${uf}${parceiro ? `&parceiro=${encodeURIComponent(parceiro)}` : ''}${mesParam ? `&mes=${mesParam}` : ''}`
  // de que total é a parte de cada estado
  const deQue = parceiro ? 'do parceiro' : 'da base'
  const parte = (n: number, sufixo?: string) => (total.clientes ? <>{fmtPct((n / total.clientes) * 100)}{sufixo && <span className="md:hidden">{NBSP}{sufixo.replace(/ /g, NBSP)}</span>}</> : TRACO)
  const oQueMede = medida === 'clientes' ? 'o número de clientes' : `quantos clientes operaram em ${mes}`

  return (
    <div className="grid gap-6 md:gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <section className="min-w-0 lg:sticky lg:top-[4.5rem] lg:self-start" aria-label="Mapa de clientes por estado">
        <div className="seg mb-3" role="group" aria-label="O que a altura dos estados mostra">
          <button type="button" data-active={medida === 'clientes'} aria-pressed={medida === 'clientes'} onClick={() => setMedida('clientes')}>Todos os clientes</button>
          <button type="button" data-active={medida === 'operaram'} aria-pressed={medida === 'operaram'} onClick={() => setMedida('operaram')}>Operaram em {mes}</button>
        </div>

        {/* no computador o cartão ocupa a altura que sobra na janela (o mapa fica parado ao lado da tabela) */}
        <div className="panel relative h-[340px] select-none overflow-hidden md:h-[480px] lg:h-[clamp(420px,calc(100vh-26.5rem),720px)]">
          <div className="absolute inset-0" role="img" aria-label={`Mapa do Brasil em 3D: a altura de cada estado é ${oQueMede}. Os números estão na tabela.`}>
            <div ref={alvo} className="absolute inset-0" />
            <div ref={camada} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden />
          </div>
          {situacao === 'carregando' && <div className="absolute inset-0 animate-pulse bg-surface-2" aria-hidden />}
          {situacao === 'falhou' && (
            <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-dense text-fg-muted">
              Este aparelho não conseguiu desenhar o mapa em 3D. Os números por estado estão na tabela.
            </p>
          )}
          {/* girar sem arrastar (teclado, ou quem não descobriu o gesto): no canto do cartão, por cima do mapa */}
          {situacao === 'pronta' && (
            <div className="absolute right-1.5 top-1.5 flex items-center gap-0.5">
              <IconButton aria-label="Girar o mapa para a esquerda" title="Girar para a esquerda" onClick={() => cena.current?.girar(-30)}><RotateCcw className="h-4 w-4" aria-hidden /></IconButton>
              <IconButton aria-label="Voltar o mapa para a posição inicial, com o norte para cima" title="Voltar para a posição inicial" onClick={() => cena.current?.centralizar()}><Compass className="h-4 w-4" aria-hidden /></IconButton>
              <IconButton aria-label="Girar o mapa para a direita" title="Girar para a direita" onClick={() => cena.current?.girar(30)}><RotateCw className="h-4 w-4" aria-hidden /></IconButton>
            </div>
          )}
        </div>

        {/* o estado em destaque (toque, clique ou mouse); sem nenhum, como mexer no mapa. Altura guardada
            para a tabela de baixo (no celular) não pular quando a linha aparece */}
        <div className="mt-3 min-h-[3.25rem] text-dense md:min-h-[2.75rem]" aria-live="polite">
          {ativo ? (
            <p className="text-fg-muted">
              <strong className="font-semibold text-fg">{ativo.nome}</strong>
              {' · '}{resumoDoEstado(ativo, total, mes, deQue)}
              {ativo.clientes > 0 && <>{' · '}<Link href={hrefLista(ativo.uf)} className="link whitespace-nowrap max-md:underline">ver os clientes</Link></>}
            </p>
          ) : situacao === 'falhou' ? null : (
            <p className="text-fg-subtle">
              A altura e o tom de cada estado mostram {oQueMede}. Arraste para os lados para girar; <span className="md:hidden">toque</span><span className="max-md:hidden">clique</span> num estado para ver os números.
            </p>
          )}
        </div>
      </section>

      <Panel title={parceiro ? `Por estado · ${parceiro}` : 'Por estado'} subtitle={<>Quem tem mais clientes primeiro<span className="max-md:hidden">; o nome abre a lista dos clientes {parceiro ? 'do parceiro no' : 'do'} estado</span>.</>}>
        <div className="tbl-wrap">
          <table className="tbl tbl-dense tbl-lista lista-abre" style={{ '--lista-direita': '4.75rem' } as CSSProperties}>
            <thead>
              <tr>
                <th>Estado</th><th className="num">Clientes</th><th className="num">% {deQue}</th>
                <th className="num">Operaram {mes}</th><th className="num col-p2">Receita {mes}</th>
              </tr>
            </thead>
            <tbody>
              {comCliente.map(e => (
                <tr key={e.uf} className={cn(destaque === e.uf && '[&>td]:bg-accent-soft')}
                  onMouseEnter={() => setPassando(e.uf)} onMouseLeave={() => setPassando(a => (a === e.uf ? null : a))}>
                  <td className="cel-titulo"><Link href={hrefLista(e.uf)} className="link">{e.nome}</Link></td>
                  <td className="num cel-valor" data-rotulo={e.clientes === 1 ? 'cliente' : 'clientes'}><BarraCelula valor={e.clientes} max={comCliente[0]?.clientes ?? 0} largura={56} className={SEM_BARRA} /></td>
                  <td className="num cel-sub">{parte(e.clientes, deQue)}</td>
                  <td className={cn('num cel-sub', !e.operaram && 'subtle vazio')}>{n0(e.operaram)}<span className="md:hidden">{NBSP}{e.operaram === 1 ? 'operou' : 'operaram'}</span></td>
                  {/* a receita não entra na linha do celular (não cabe sem quebrar): lá ela aparece ao tocar no estado, no mapa */}
                  <td className={cn('num col-p2', !e.receita && 'subtle')}>{rCurto(e.receita)}</td>
                </tr>
              ))}
              {semEstado.clientes > 0 && (
                <tr>
                  <td className="cel-titulo"><Link href={hrefLista(SEM_UF)} className="link">Sem estado no cadastro</Link></td>
                  <td className="num cel-valor" data-rotulo={semEstado.clientes === 1 ? 'cliente' : 'clientes'}>{fmtNum(semEstado.clientes)}</td>
                  <td className="num cel-sub">{parte(semEstado.clientes, deQue)}</td>
                  <td className={cn('num cel-sub', !semEstado.operaram && 'subtle vazio')}>{n0(semEstado.operaram)}<span className="md:hidden">{NBSP}{semEstado.operaram === 1 ? 'operou' : 'operaram'}</span></td>
                  <td className={cn('num col-p2', !semEstado.receita && 'subtle')}>{rCurto(semEstado.receita)}</td>
                </tr>
              )}
              <tr className="total sem-seta">
                <td className="cel-titulo">Todos</td>
                <td className="num cel-valor" data-rotulo="clientes">{fmtNum(total.clientes)}</td>
                <td className="num">100,0%</td>
                <td className={cn('num cel-sub', !total.operaram && 'vazio')}>{n0(total.operaram)}<span className="md:hidden">{NBSP}{total.operaram === 1 ? 'operou' : 'operaram'}</span></td>
                <td className="num col-p2">{rCurto(total.receita)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {semCliente.length > 0 && (
          <p className="mt-3 text-label text-fg-subtle">
            {semCliente.length === 1 ? 'Sem cliente: ' : `Sem cliente (${semCliente.length}): `}{semCliente.map(e => e.nome).join(', ')}.
          </p>
        )}
      </Panel>
    </div>
  )
}
