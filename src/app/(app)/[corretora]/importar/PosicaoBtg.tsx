'use client'

// Posição e saldo do BTG na tela Importar (S68). Lucas, 27/11/2026: "vamos procurar oportunidades para quem está
// com o saldo na corretora, e queremos ver essa evolução diaria se o saldo está aumentando ou diminuindo da nossa
// base." Sobe o Saldo em CC (D0) de cada dia e, quando tiver, a Base BTG (patrimônio por classe; o PL Total é o
// mesmo PL da Base e fica de fora quando as duas vêm juntas). O navegador lê as planilhas e manda só a conta e os
// valores: o nome do cliente não vai para o banco. Cada envio é a foto do dia escolhido; subir o mesmo dia de novo
// troca a foto daquele dia. O Desfazer fica no Histórico, como o dos lotes.
import { useState, type CSSProperties } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, FileSpreadsheet } from 'lucide-react'
import { Panel } from '@/components/ui/Panel'
import { Button } from '@/components/ui/Button'
import { Alert } from '@/components/ui/Alert'
import { Dica } from '@/components/ui/Dica'
import { useToast } from '@/components/ui/Toast'
import { TRACO, n0, r0 } from '@/components/gestao/Celulas'
import { lerArquivo } from '@/lib/gestao/lerArquivo'
import { lerPosicaoBtg, type LeituraPosicao } from '@/lib/gestao/planilhas'
import { ROTULO_ARQUIVO, ROTULO_CLASSE, arquivosDoDia, diaMes, type ValorCarteira } from '@/lib/gestao/carteira'
import { importarPosicao, prepararPosicao, type PreparoPosicao } from '@/lib/gestao/acoesPosicao'
import type { ContaSemCliente } from '@/lib/gestao/consultasCarteira'
import { COOKIE_VISAO_CLIENTES } from '@/lib/gestao/listaClientes'
import { CONSULTA_CELULAR } from '@/lib/useCelular'
import { fmtBRL, fmtNum } from '@/lib/format'
import type { Corretora } from '@/lib/corretoras'
import { cn } from '@/lib/utils'

const AJUDA = 'Suba o Saldo em CC (D0) de cada dia e, quando tiver, a Base BTG (o patrimônio por classe). Pode escolher as duas juntas. Cada envio vira a foto do dia escolhido; subir o mesmo dia de novo troca a foto daquele dia. Só a conta e os valores vão para o sistema: o nome que vem nas planilhas fica de fora.'

type Lido = { nome: string; leitura: LeituraPosicao }
type Ok = { nome: string; leitura: Extract<LeituraPosicao, { ok: true }> }
type Estado =
  | { fase: 'vazio' }
  | { fase: 'lendo' }
  | { fase: 'lido' | 'gravando'; lidos: Lido[]; preparo: PreparoPosicao | null; erro?: string }
  | { fase: 'gravado'; data: string; texto: string }

const ehOk = (l: Lido): l is Ok => l.leitura.ok
const contasCom = (n: number) => `${fmtNum(n)} ${n === 1 ? 'conta' : 'contas'}`
// os arquivos que vão ser gravados: os reconhecidos, sem o PL Total quando a Base vem junto
function usadosDe(lidos: Lido[]) {
  const validos = lidos.filter(ehOk)
  const escolha = arquivosDoDia(validos.map(l => ({ nome: l.nome, tipo: l.leitura.tipo })))
  return { validos, escolha, usados: validos.filter(l => escolha.usar.some(u => u.nome === l.nome && u.tipo === l.leitura.tipo)) }
}

export function PosicaoBtg({ corretora, base, hoje, ultimoSaldo, ultimaBase, semCliente }: {
  corretora: Corretora; base: string; hoje: string
  ultimoSaldo: string | null; ultimaBase: string | null   // os últimos dias já gravados (para a linha de apoio)
  semCliente: ContaSemCliente[]                           // contas das planilhas sem cliente no cadastro
}) {
  const router = useRouter()
  const { avisar } = useToast()
  const [data, setData] = useState(hoje)
  const [estado, setEstado] = useState<Estado>({ fase: 'vazio' })
  const ocupado = estado.fase === 'lendo' || estado.fase === 'gravando'

  const lidos = estado.fase === 'lido' || estado.fase === 'gravando' ? estado.lidos : []
  const preparo = estado.fase === 'lido' || estado.fase === 'gravando' ? estado.preparo : null
  const { validos, escolha, usados } = usadosDe(lidos)
  // o dia: vazio ou depois de hoje não confere nada no banco (o aviso é daqui)
  const diaOk = !!data && data <= hoje
  const podeGravar = estado.fase === 'lido' && diaOk && !escolha.erro && usados.length > 0 && !!preparo?.disponivel
  // conferindo no banco o que já existe no dia: o botão espera
  const conferindo = estado.fase === 'lido' && diaOk && usados.length > 0 && !preparo && !estado.erro
  // o que já existe no dia, nas classes que estas planilhas trazem (saldo e PL dizem o bastante)
  const classesDoEnvio = new Set(usados.flatMap(l => l.leitura.classes))
  const jaGravado = diaOk ? (preparo?.existentes ?? []).filter(e => classesDoEnvio.has(e.classe) && (e.classe === 'saldo' || e.classe === 'pl')) : []
  // contas sem cliente: quanto elas têm em conta (ou de patrimônio, quando não veio o saldo)
  const semClienteAgora = new Set(preparo?.semCliente ?? [])
  const principal = usados.find(l => l.leitura.tipo === 'saldo') ?? usados[0]
  const classePrincipal = principal?.leitura.tipo === 'saldo' ? 'saldo' : 'pl'
  const valorSemCliente = principal ? principal.leitura.linhas.filter(x => x.classe === classePrincipal && semClienteAgora.has(x.conta)).reduce((s, x) => s + x.valor, 0) : 0
  const contasDoEnvio = new Set(usados.flatMap(l => l.leitura.linhas.map(x => x.conta))).size
  const ultima = [ultimoSaldo ? `último saldo gravado: ${diaMes(ultimoSaldo)}` : null, ultimaBase ? `última Base: ${diaMes(ultimaBase)}` : null].filter(Boolean).join(' · ')
  // as contas sem cliente vêm do último dia de saldo e do último dia de PL
  const diaSaldoSem = semCliente.find(c => c.dataSaldo)?.dataSaldo ?? null
  const diaPlSem = semCliente.find(c => c.dataPl)?.dataPl ?? null

  // confere no banco o que já existe no dia e quais contas não têm cliente
  const preparar = async (ls: Lido[], dia: string) => {
    const contas = [...new Set(usadosDe(ls).usados.flatMap(l => l.leitura.linhas.map(x => x.conta)))]
    if (!contas.length) return
    const r = await prepararPosicao(corretora, dia, contas)
    setEstado(e => (e.fase === 'lido' && e.lidos === ls ? { ...e, preparo: r.ok ? r.dados : null, erro: r.ok ? undefined : r.erro } : e))
  }

  const escolher = async (files: FileList | null) => {
    if (!files?.length) return
    setEstado({ fase: 'lendo' })
    const ls: Lido[] = []
    for (const f of Array.from(files)) {
      try {
        const { dados } = await lerArquivo(f)
        ls.push({ nome: f.name, leitura: lerPosicaoBtg(dados, f.name) })
      } catch (e) {
        ls.push({ nome: f.name, leitura: { ok: false, erro: e instanceof Error ? e.message : 'Não consegui ler o arquivo' } })
      }
    }
    setEstado({ fase: 'lido', lidos: ls, preparo: null })
    if (data && data <= hoje) await preparar(ls, data)
  }

  // trocar o dia refaz a conferência do que já existe naquele dia (dia vazio ou depois de hoje: só o aviso daqui)
  const trocarDia = (v: string) => {
    setData(v)
    if (estado.fase === 'lido') {
      setEstado({ ...estado, preparo: null, erro: undefined })
      if (v && v <= hoje) preparar(estado.lidos, v)
    }
  }

  const gravar = async () => {
    if (estado.fase !== 'lido' || !podeGravar) return
    const { lidos: ls, preparo: p } = estado
    setEstado({ fase: 'gravando', lidos: ls, preparo: p })
    const linhas: ValorCarteira[] = usados.flatMap(l => l.leitura.linhas)
    const r = await importarPosicao(corretora, data, usados.map(l => ({ nome: l.nome, tipo: l.leitura.tipo, contas: l.leitura.contas, total: l.leitura.total })), linhas)
    if (!r.ok) { setEstado({ fase: 'lido', lidos: ls, preparo: p, erro: r.erro }); return }
    const partes = usados.map(l => `${l.leitura.tipo === 'saldo' ? 'saldo em conta' : 'patrimônio'} de ${contasCom(l.leitura.contas)} (${fmtBRL(l.leitura.total)})`)
    const texto = `${partes.join(' e ')}${r.dados.semCliente ? `; ${contasCom(r.dados.semCliente)} sem cliente no sistema` : ''}${r.dados.substituidos ? '. Trocou o que estava gravado para esse dia' : ''}.`
    setEstado({ fase: 'gravado', data, texto })
    avisar({ titulo: `Posição de ${diaMes(data)} gravada`, detalhe: partes.join(' e '), tom: 'gain' })
    router.refresh()
  }

  // abre Clientes pelo saldo (o endereço leva a ordem, e com ela a lista já abre na Carteira): no computador a visão
  // Carteira também fica guardada (a escolha de colunas fica num cookie). No celular, onde não há visão, o cookie não é
  // gravado: com a visão guardada, nas próximas vezes que Clientes abrisse sem ordem no endereço (menu, seta da ficha),
  // o servidor, que não sabe a largura da tela, mandaria a lista pelo saldo e o celular trocaria pela ordem do grupo
  const abrirCarteira = () => {
    try {
      if (window.matchMedia(CONSULTA_CELULAR).matches) return
      document.cookie = `${COOKIE_VISAO_CLIENTES}=carteira; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`
    } catch { /* sem cookie: abre na visão de antes */ }
  }

  return (
    <Panel variant="card" title="Posição e saldo do BTG" subtitle={<>
      <span className="max-md:hidden">{AJUDA}</span>
      <span className="md:hidden">O saldo em conta de cada dia e o patrimônio por classe. <Dica texto={AJUDA} /></span>
    </>}>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 max-md:w-full">
          <span className="label">Dia da posição</span>
          <input type="date" className="field-sm max-md:w-full" value={data} max={hoje} disabled={ocupado} onChange={e => trocarDia(e.target.value)} />
        </label>
        <label className={cn('inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border border-dashed border-line-strong px-4 text-body text-fg-muted hover:bg-surface-2 hover:text-fg max-md:h-auto max-md:min-h-12 max-md:w-full max-md:justify-center max-md:py-2', ocupado && 'pointer-events-none opacity-50')}>
          <FileSpreadsheet className="h-4 w-4" aria-hidden />
          Escolher as planilhas…
          <input type="file" accept=".xlsx,.xls,.csv" multiple className="sr-only" disabled={ocupado} onChange={e => { escolher(e.target.files); e.target.value = '' }} />
        </label>
        {ultima && <span className="pb-2 text-label text-fg-subtle max-md:pb-0">{ultima.charAt(0).toUpperCase() + ultima.slice(1)}</span>}
      </div>

      {estado.fase === 'lendo' && <Alert tone="neutral">Lendo as planilhas…</Alert>}

      {(estado.fase === 'lido' || estado.fase === 'gravando') && (
        <div className="space-y-3">
          <div className="tbl-wrap">
            {/* no celular cada planilha vira um item: o nome em cima, o que é e as contas embaixo, o total à direita */}
            <table className="tbl tbl-dense tbl-lista" style={{ '--lista-direita': '9rem' } as CSSProperties}>
              <thead><tr><th>Planilha</th><th>O que é</th><th className="num">Contas</th><th className="num">Total</th></tr></thead>
              <tbody>
                {lidos.map(l => {
                  const fora = escolha.ignorados.some(i => i.nome === l.nome)
                  return (
                    <tr key={l.nome}>
                      <td className="max-w-[240px] truncate font-medium cel-titulo" title={l.nome}>{l.nome}</td>
                      <td className={cn('cel-sub', !l.leitura.ok && 'text-warn')}>
                        {l.leitura.ok ? ROTULO_ARQUIVO[l.leitura.tipo] : 'não reconhecida'}
                        {fora && <span className="text-fg-subtle md:block md:text-label"><span className="md:hidden"> · </span>fica de fora: o PL já vem na Base BTG</span>}
                      </td>
                      <td className={cn('num cel-sub', !l.leitura.ok && 'vazio')} data-sufixo="contas">{l.leitura.ok ? n0(l.leitura.contas) : TRACO}</td>
                      <td className={cn('num', l.leitura.ok ? 'cel-valor' : 'vazio')}>{l.leitura.ok ? r0(l.leitura.total) : TRACO}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {lidos.filter(l => !l.leitura.ok).map(l => <Alert key={l.nome} tone="warn">{l.nome}: {(l.leitura as { erro: string }).erro}</Alert>)}
          {validos.filter(l => l.leitura.repetidas > 0).map(l => <Alert key={l.nome} tone="neutral">{l.nome}: {contasCom(l.leitura.repetidas)} {l.leitura.repetidas === 1 ? 'aparece' : 'aparecem'} mais de uma vez; os valores somam.</Alert>)}
          {escolha.erro && <Alert tone="loss">{escolha.erro}</Alert>}
          {preparo && !preparo.disponivel && <Alert tone="warn" title="Ainda não dá para gravar">Falta rodar no banco a S68 (supabase-s68-posicao-saldo.sql), depois da S65.</Alert>}
          {preparo?.disponivel && usados.length > 0 && (
            <p className="text-dense text-fg-muted">
              {fmtNum(contasDoEnvio - semClienteAgora.size)} de {contasCom(contasDoEnvio)} estão ligadas a clientes do sistema
              {semClienteAgora.size > 0 ? `; ${fmtNum(semClienteAgora.size)} não estão (${fmtBRL(valorSemCliente)} ${classePrincipal === 'saldo' ? 'em conta' : 'de patrimônio'}) e entram na lista de contas sem cliente.` : '.'}
            </p>
          )}
          {jaGravado.length > 0 && (
            <Alert tone="neutral">
              {diaMes(data)} já tem {jaGravado.map(e => `${ROTULO_CLASSE[e.classe].toLowerCase()} de ${contasCom(e.valores)}`).join(' e ')} gravado. Gravar de novo troca o que estas planilhas trazem para esse dia.
            </Alert>
          )}
          {!data && <Alert tone="warn">Escolha o dia da posição.</Alert>}
          {data > hoje && <Alert tone="loss">O dia da posição não pode ser depois de hoje.</Alert>}
          {conferindo && <p className="text-label text-fg-subtle">Conferindo o que já existe nesse dia…</p>}
          {estado.fase === 'lido' && estado.erro && <Alert tone="loss">{estado.erro}</Alert>}
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={gravar} loading={estado.fase === 'gravando'} disabled={!podeGravar && estado.fase !== 'gravando'}>Gravar a posição de {data ? diaMes(data) : TRACO}</Button>
            <Button variant="ghost" onClick={() => setEstado({ fase: 'vazio' })} disabled={estado.fase === 'gravando'}>Cancelar</Button>
            <span className="text-label text-fg-subtle">Dá para desfazer depois, no Histórico.</span>
          </div>
        </div>
      )}

      {estado.fase === 'gravado' && (
        <Alert tone="gain" title={`Posição de ${diaMes(estado.data)} gravada`}>
          {estado.texto.charAt(0).toUpperCase() + estado.texto.slice(1)}{' '}
          <Link href={`${base}/clientes?ordem=saldo_conta%3Adesc`} onClick={abrirCarteira} className="link inline-flex items-center gap-1">Ver em Clientes › Carteira <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>
        </Alert>
      )}

      {semCliente.length > 0 && (
        <details className="mt-4 text-dense">
          <summary className="cursor-pointer text-fg-muted">{contasCom(semCliente.length)} das planilhas sem cliente no sistema</summary>
          <p className="mt-2 text-label text-fg-subtle">Cadastre a conta na ficha do cliente (Editar › Contas na BTG › Adicionar conta) e ela passa a aparecer na carteira dele, com os dias já importados.</p>
          <div className="tbl-wrap mt-2">
            {/* no celular: a conta em cima e, embaixo, o saldo e o patrimônio com o nome de cada um */}
            <table className="tbl tbl-dense tbl-lista">
              <thead><tr><th>Conta</th><th className="num">Saldo em conta{diaSaldoSem ? ` (${diaMes(diaSaldoSem)})` : ''}</th><th className="num">Patrimônio{diaPlSem ? ` (${diaMes(diaPlSem)})` : ''}</th></tr></thead>
              <tbody>
                {semCliente.map(c => (
                  <tr key={c.conta}>
                    <td className="num cel-titulo">{c.conta}</td>
                    <td className={cn('num cel-sub', !c.saldo && 'vazio')} data-rotulo="saldo">{r0(c.saldo)}</td>
                    <td className={cn('num cel-sub', !c.pl && 'vazio')} data-rotulo="patrimônio">{r0(c.pl)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </Panel>
  )
}
