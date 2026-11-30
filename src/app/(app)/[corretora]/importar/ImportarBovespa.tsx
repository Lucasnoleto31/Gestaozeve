'use client'

// Bovespa da Genial na tela Importar (S65). Lucas, 27/11/2026: "Ação é volume financeiro em R$, não é lote. Guarde em
// tabela própria e nunca some em lotes [...]" e "Mesmo comportamento das outras importações: entra no Histórico, dá pra
// desfazer, subir o mesmo arquivo de novo não duplica, e conta sem cliente vai pra lista de vincular."
// Aceita vários arquivos BOVESPA_AAAAMMDD.csv de uma vez (escolher ou arrastar), lê no navegador, mostra um dia por
// linha antes de gravar e grava em grupos de poucos dias (importarBovespa). Cada dia vira uma importação no Histórico,
// onde o Desfazer tira aquele dia; subir o mesmo dia de novo troca o que estava gravado nele.
import { useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { useRouter } from 'next/navigation'
import { FileSpreadsheet } from 'lucide-react'
import { Panel } from '@/components/ui/Panel'
import { Button } from '@/components/ui/Button'
import { Alert } from '@/components/ui/Alert'
import { Dica } from '@/components/ui/Dica'
import { useToast } from '@/components/ui/Toast'
import { TRACO, dataCurta, n0, r0 } from '@/components/gestao/Celulas'
import { lerArquivo } from '@/lib/gestao/lerArquivo'
import { COLUNAS_BOVESPA, contasDistintas, emGrupos, lerBovespa, montarEnvio, somaVolume, type ArquivoBovespa } from '@/lib/gestao/bovespaArquivo'
import { importarBovespa, type DiaBovespaGravado } from '@/lib/gestao/acoesBovespa'
import type { ContaBovespaSemCliente, DiaBovespaLancado } from '@/lib/gestao/consultasBovespaImportar'
import { diaMes } from '@/lib/gestao/carteira'
import { fmtBRL2, fmtNum } from '@/lib/format'
import type { Corretora } from '@/lib/corretoras'
import { cn } from '@/lib/utils'
import { BovespaSemCliente } from './BovespaSemCliente'

const AJUDA = 'Suba os arquivos BOVESPA_AAAAMMDD.csv da Genial, um por dia; pode escolher vários de uma vez. O valor é o financeiro negociado em R$: fica guardado à parte e nunca soma nos lotes. Subir o mesmo dia de novo troca o que estava gravado nesse dia, e o dia sem negócio também fica registrado.'
const SEM_S65 = 'A importação de Bovespa ainda não está ativada no banco: rode a S65 no Supabase.'

type Estado =
  | { fase: 'vazio' }
  | { fase: 'lendo' }
  | { fase: 'lido'; arquivos: ArquivoBovespa[]; erro?: string }
  | { fase: 'gravando'; arquivos: ArquivoBovespa[]; feitos: number; total: number }
  | { fase: 'gravado'; dias: DiaBovespaGravado[]; semCliente: number | null }

const plural = (n: number, um: string, varios: string) => `${fmtNum(n)} ${n === 1 ? um : varios}`
const comPonto = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`)
// "03/11, 04/11 e 05/11" · "03/11, 04/11, 05/11, 06/11, 07/11, 10/11 e mais 12"
function listaDias(datas: string[], max = 6): string {
  const ds = datas.map(diaMes)
  if (ds.length > max) return `${ds.slice(0, max).join(', ')} e mais ${ds.length - max}`
  return ds.length > 1 ? `${ds.slice(0, -1).join(', ')} e ${ds[ds.length - 1]}` : ds[0] ?? ''
}
const listaNomes = (nomes: string[], max = 4) => (nomes.length > max ? `${nomes.slice(0, max).join(', ')} e mais ${nomes.length - max}` : nomes.join(', '))

// O resultado da gravação em frases curtas
function resultado(dias: DiaBovespaGravado[], semCliente: number | null): string[] {
  const negocios = dias.reduce((s, d) => s + d.negocios, 0)
  const volume = dias.reduce((s, d) => s + Math.round(d.volume * 100), 0) / 100
  const ds = dias.map(d => d.data).sort()
  const periodo = ds.length > 1 ? `de ${diaMes(ds[0])} a ${diaMes(ds[ds.length - 1])}` : `em ${diaMes(ds[0])}`
  const vazios = dias.filter(d => !d.negocios).length
  const trocados = dias.filter(d => d.trocou).length
  return [
    negocios
      ? `${plural(negocios, 'negócio', 'negócios')} (${fmtBRL2(volume)}) ${periodo}.`
      : `Nenhum negócio ${periodo}; ${dias.length === 1 ? 'o dia ficou registrado como lançado' : 'os dias ficaram registrados como lançados'}.`,
    negocios && vazios ? `${plural(vazios, 'dia sem negócio ficou registrado como lançado', 'dias sem negócio ficaram registrados como lançados')}.` : null,
    trocados ? `${plural(trocados, 'dia trocou', 'dias trocaram')} o que estava gravado.` : null,
    semCliente == null ? null
      : semCliente === 0 ? 'Todas as contas do Bovespa estão ligadas a um cliente.'
        : `${plural(semCliente, 'conta do Bovespa está', 'contas do Bovespa estão')} sem cliente: vincule na lista abaixo.`,
  ].filter((x): x is string => !!x)
}

export function ImportarBovespa({ corretora, base, hoje, disponivel, dias, semCliente, erro }: {
  corretora: Corretora; base: string; hoje: string
  disponivel: boolean                   // false = a S65 ainda não rodou no banco
  dias: DiaBovespaLancado[]             // os dias já lançados (para avisar o que vai ser trocado)
  semCliente: ContaBovespaSemCliente[]  // contas do Bovespa sem cliente no cadastro
  erro: string | null                   // não deu para ler parte do que já foi lançado (a importação continua)
}) {
  const router = useRouter()
  const { avisar } = useToast()
  const [estado, setEstado] = useState<Estado>({ fase: 'vazio' })
  const [arrastando, setArrastando] = useState(false)
  // um clique duplo não pode gravar o mesmo dia duas vezes ao mesmo tempo (uma gravação apagaria a outra)
  const gravando = useRef(false)
  const ocupado = estado.fase === 'lendo' || estado.fase === 'gravando'

  const lancado = new Map(dias.map(d => [d.data, d]))
  const ultimo = dias.length ? dias[dias.length - 1].data : null
  const arquivos = estado.fase === 'lido' || estado.fase === 'gravando' ? estado.arquivos : []
  const envio = montarEnvio(arquivos, hoje)
  const linhasDoEnvio = envio.dias.flatMap(d => d.linhas)
  const nDias = envio.dias.length
  const trocam = envio.dias.filter(d => lancado.has(d.data)).map(d => d.data)
  const repetidos = new Set(envio.repetidos.map(r => r.data))
  const depoisDeHoje = new Set(envio.depoisDeHoje)
  const naoBovespa = arquivos.filter(a => !a.leitura.ok && a.leitura.naoEhBovespa)
  const naoLidos = arquivos.filter(a => !a.leitura.ok && !a.leitura.naoEhBovespa)
  // a tabela: um arquivo por linha, em ordem de dia; os que não são de Bovespa no fim
  const ordenados = [...arquivos].sort((a, b) =>
    (a.leitura.ok ? a.leitura.dia : '~').localeCompare(b.leitura.ok ? b.leitura.dia : '~') || a.nome.localeCompare(b.nome))

  const situacao = (a: ArquivoBovespa): { texto: string; atencao: boolean } => {
    if (!a.leitura.ok) return { texto: a.leitura.naoEhBovespa ? 'não é de Bovespa' : 'fica de fora: veja abaixo', atencao: true }
    if (depoisDeHoje.has(a)) return { texto: 'depois de hoje: fica de fora', atencao: true }
    if (repetidos.has(a.leitura.dia)) return { texto: 'dia repetido: fica de fora', atencao: true }
    const antes = lancado.get(a.leitura.dia)
    if (antes) return { texto: `troca o gravado (${antes.negocios ? plural(antes.negocios, 'negócio', 'negócios') : 'sem negócio'})`, atencao: false }
    return { texto: a.leitura.linhas.length ? 'novo' : 'sem negócio', atencao: false }
  }

  const escolher = async (files: FileList | null) => {
    const lista = files ? Array.from(files) : []   // copia antes de o campo de arquivo ser limpo
    if (!lista.length || ocupado) return
    setEstado({ fase: 'lendo' })
    const lidos: ArquivoBovespa[] = []
    for (const f of lista) {
      try {
        const { dados } = await lerArquivo(f)
        lidos.push({ nome: f.name, leitura: lerBovespa(dados, f.name) })
      } catch (e) {
        lidos.push({ nome: f.name, leitura: { ok: false, naoEhBovespa: false, erro: e instanceof Error ? e.message : 'não consegui ler o arquivo' } })
      }
    }
    setEstado({ fase: 'lido', arquivos: lidos })
  }

  const soltar = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault()
    setArrastando(false)
    escolher(e.dataTransfer.files)
  }

  // grava em grupos de poucos dias, um depois do outro; o último grupo atualiza as telas
  const gravar = async () => {
    if (estado.fase !== 'lido' || !disponivel || gravando.current) return
    const { arquivos: lidos } = estado
    const env = montarEnvio(lidos, hoje)
    if (!env.dias.length) return
    gravando.current = true
    try {
      const grupos = emGrupos(env.dias)
      const feitos: DiaBovespaGravado[] = []
      let semClienteAgora: number | null = null
      setEstado({ fase: 'gravando', arquivos: lidos, feitos: 0, total: env.dias.length })
      for (let i = 0; i < grupos.length; i++) {
        const r = await importarBovespa(corretora, grupos[i].map(d => ({ nome: d.nome, data: d.data, linhas: d.linhas, descartadas: d.descartadas })), i === grupos.length - 1)
        if (r.ok) feitos.push(...r.dados.dias)
        if (!r.ok || r.dados.falha) {
          const motivo = r.ok ? `${diaMes(r.dados.falha!.data)}: ${r.dados.falha!.erro}` : r.erro
          const texto = feitos.length
            ? `A gravação parou no meio. ${plural(feitos.length, 'dia ficou gravado', 'dias ficaram gravados')} (${listaDias(feitos.map(d => d.data))}); os outros, não. ${comPonto(motivo)} Pode importar de novo: os dias já gravados são trocados, sem duplicar.`
            : comPonto(motivo)
          setEstado({ fase: 'lido', arquivos: lidos, erro: texto })
          if (feitos.length) router.refresh()
          return
        }
        semClienteAgora = r.dados.semClienteNaCorretora ?? semClienteAgora
        setEstado({ fase: 'gravando', arquivos: lidos, feitos: feitos.length, total: env.dias.length })
      }
      const volume = feitos.reduce((s, d) => s + Math.round(d.volume * 100), 0) / 100
      setEstado({ fase: 'gravado', dias: feitos, semCliente: semClienteAgora })
      avisar({ titulo: 'Bovespa gravado', detalhe: `${plural(feitos.length, 'dia', 'dias')} · ${fmtBRL2(volume)}`, tom: 'gain' })
      router.refresh()
    } catch (e) {
      // a chamada ao servidor caiu (rede, tempo): o que já entrou está no Histórico; importar de novo troca sem duplicar
      setEstado({ fase: 'lido', arquivos: lidos, erro: `A gravação não terminou (${e instanceof Error ? e.message : 'sem resposta do servidor'}). Confira o Histórico e importe de novo: os dias já gravados são trocados, sem duplicar.` })
      router.refresh()
    } finally {
      gravando.current = false
    }
  }

  return (
    <Panel variant="card" title="Bovespa (ações)" subtitle={<>
      <span className="max-md:hidden">{AJUDA}</span>
      <span className="md:hidden">Os arquivos BOVESPA da Genial, um por dia. <Dica texto={AJUDA} /></span>
    </>}>
      {/* sem a S65 no banco o aviso fica no lugar dos botões: não há onde gravar */}
      {!disponivel ? <Alert tone="warn">{SEM_S65}</Alert> : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <label
              onDragOver={e => { e.preventDefault(); if (!ocupado) setArrastando(true) }}
              onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastando(false) }}
              onDrop={soltar}
              aria-disabled={ocupado || undefined}
              className={cn('inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border border-dashed border-line-strong px-4 text-body text-fg-muted hover:bg-surface-2 hover:text-fg max-md:h-auto max-md:min-h-12 max-md:w-full max-md:justify-center max-md:py-2',
                arrastando && 'border-fg bg-surface-2 text-fg', ocupado && 'cursor-default opacity-50')}>
              <FileSpreadsheet className="h-4 w-4" aria-hidden />
              <span>Escolher os arquivos…<span className="max-md:hidden"> ou soltar aqui</span></span>
              <input type="file" accept=".csv,.txt,.xlsx,.xls" multiple className="sr-only" disabled={ocupado} onChange={e => { escolher(e.target.files); e.target.value = '' }} />
            </label>
            {ultimo && <span className="text-label text-fg-subtle">Último dia lançado: {diaMes(ultimo)}</span>}
          </div>

          {estado.fase === 'lendo' && <Alert tone="neutral">Lendo os arquivos…</Alert>}

          {estado.fase === 'gravando' && (
            <div className="space-y-2" role="status" aria-live="polite">
              <p className="text-dense text-fg-muted">Gravando o Bovespa… {fmtNum(estado.feitos)} de {plural(estado.total, 'dia', 'dias')}</p>
              <div className="bar-track h-1.5"><div className="bar-fill" style={{ width: `${estado.total ? (estado.feitos / estado.total) * 100 : 0}%` }} /></div>
            </div>
          )}

          {estado.fase === 'lido' && (
            <div className="space-y-3">
              <div className="tbl-wrap">
                {/* no celular cada arquivo vira um item: o dia em cima, negócios, contas e a situação embaixo, o volume à direita */}
                <table className="tbl tbl-dense tbl-lista" style={{ '--lista-direita': '9rem' } as CSSProperties}>
                  <thead><tr><th>Dia</th><th className="col-p2">Arquivo</th><th className="num">Negócios</th><th className="num">Contas</th><th className="num">Volume</th><th>Situação</th></tr></thead>
                  <tbody>
                    {ordenados.map((a, i) => {
                      const s = situacao(a)
                      const l = a.leitura.ok ? a.leitura : null
                      return (
                        <tr key={`${i}-${a.nome}`}>
                          <td className="whitespace-nowrap tabular-nums cel-titulo">
                            {/* arquivo que não é de Bovespa não tem dia: no celular o título é o nome dele */}
                            {l ? dataCurta(l.dia) : <><span className="max-md:hidden">{TRACO}</span><span className="md:hidden">{a.nome}</span></>}
                          </td>
                          <td className="col-p2 max-w-[240px] truncate text-fg-muted" title={a.nome}>{a.nome}</td>
                          <td className={cn('num cel-sub', !l?.linhas.length && 'vazio')} data-sufixo={l?.linhas.length === 1 ? 'negócio' : 'negócios'}>{n0(l?.linhas.length)}</td>
                          <td className={cn('num cel-sub', !l?.contas && 'vazio')} data-sufixo={l?.contas === 1 ? 'conta' : 'contas'}>{n0(l?.contas)}</td>
                          <td className={cn('num', l?.volume ? 'cel-valor' : 'vazio')}>{r0(l?.volume)}</td>
                          <td className={cn('cel-sub', s.atencao && 'text-warn')}>{s.texto}</td>
                        </tr>
                      )
                    })}
                    <tr className="total">
                      <td className="cel-titulo">Total</td>
                      <td className="col-p2 text-fg-muted">{plural(arquivos.length, 'arquivo', 'arquivos')}</td>
                      <td className={cn('num cel-sub', !linhasDoEnvio.length && 'vazio')} data-sufixo={linhasDoEnvio.length === 1 ? 'negócio' : 'negócios'}>{n0(linhasDoEnvio.length)}</td>
                      <td className={cn('num cel-sub', !linhasDoEnvio.length && 'vazio')} data-sufixo={contasDistintas(linhasDoEnvio) === 1 ? 'conta' : 'contas'}>{n0(contasDistintas(linhasDoEnvio))}</td>
                      <td className={cn('num', linhasDoEnvio.length ? 'cel-valor' : 'vazio')}>{r0(somaVolume(linhasDoEnvio))}</td>
                      <td className="cel-sub">{plural(nDias, 'dia entra', 'dias entram')}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {naoBovespa.length > 0 && (
                <Alert tone="warn">
                  {naoBovespa.length === 1 ? `${naoBovespa[0].nome} não é um arquivo de Bovespa` : `${plural(naoBovespa.length, 'arquivo', 'arquivos')} não são de Bovespa (${listaNomes(naoBovespa.map(a => a.nome))})`}: faltam as colunas {COLUNAS_BOVESPA}. {naoBovespa.length === 1 ? 'Fica' : 'Ficam'} de fora.
                </Alert>
              )}
              {naoLidos.map((a, i) => <Alert key={`n${i}`} tone="warn">{a.nome}: {comPonto((a.leitura as { erro: string }).erro)} Fica de fora.</Alert>)}
              {envio.repetidos.map(r => (
                <Alert key={r.data} tone="warn">{plural(r.nomes.length, 'arquivo', 'arquivos')} do mesmo dia ({diaMes(r.data)}): {r.nomes.join(' e ')}. Nenhum deles entra; escolha só um.</Alert>
              ))}
              {envio.depoisDeHoje.map((a, i) => <Alert key={`f${i}`} tone="warn">{a.nome}: o dia {a.leitura.ok ? diaMes(a.leitura.dia) : TRACO} é depois de hoje. Fica de fora.</Alert>)}
              {arquivos.map((a, i) => a.leitura.ok && a.leitura.descartadas > 0 && (
                <Alert key={`d${i}`} tone="neutral">{a.nome}: {plural(a.leitura.descartadas, 'linha sem ativo ou sem data fica', 'linhas sem ativo ou sem data ficam')} de fora.</Alert>
              ))}
              {arquivos.map((a, i) => a.leitura.ok && a.leitura.aviso && <Alert key={`a${i}`} tone="neutral">{a.nome}: {comPonto(a.leitura.aviso)}</Alert>)}
              {trocam.length > 0 && (
                <Alert tone="neutral">{plural(trocam.length, 'dia já estava gravado e vai ser trocado', 'dias já estavam gravados e vão ser trocados')} por estes arquivos: {listaDias(trocam)}.</Alert>
              )}
              {estado.erro && <Alert tone="loss">{estado.erro}</Alert>}

              <div className="flex flex-wrap items-center gap-2 max-md:[&>button]:flex-1">
                <Button onClick={gravar} disabled={!nDias}>{nDias ? `Importar ${plural(nDias, 'dia', 'dias')}` : 'Nenhum dia para importar'}</Button>
                <Button variant="ghost" onClick={() => setEstado({ fase: 'vazio' })}>Cancelar</Button>
                <span className="text-label text-fg-subtle">Dá para desfazer depois, no Histórico, um dia de cada vez.</span>
              </div>
            </div>
          )}

          {estado.fase === 'gravado' && (
            <Alert tone="gain" title={`Bovespa gravado: ${plural(estado.dias.length, 'dia', 'dias')}`}>{resultado(estado.dias, estado.semCliente).join(' ')}</Alert>
          )}
        </>
      )}

      {erro && <Alert tone="neutral" className="mt-3">Não deu para ler agora tudo o que já foi lançado de Bovespa ({erro}). A importação funciona do mesmo jeito.</Alert>}
      <BovespaSemCliente corretora={corretora} base={base} contas={semCliente} />
    </Panel>
  )
}
