'use client'

import { useState, type CSSProperties } from 'react'
import { useRouter } from 'next/navigation'
import { Undo2 } from 'lucide-react'
import { Panel } from '@/components/ui/Panel'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Alert } from '@/components/ui/Alert'
import { Dica } from '@/components/ui/Dica'
import { Modal } from '@/components/ui/Modal'
import { alemDe, MostrarMais } from '@/components/ui/MostrarMais'
import { useToast } from '@/components/ui/Toast'
import { desfazerImportacao } from '@/lib/gestao/acoes'
import { dataPt, LinhaVazia, n0, TRACO } from '@/components/gestao/Celulas'
import type { Corretora } from '@/lib/corretoras'
import type { Importacao } from '@/lib/gestao/tipos'
import { temPosicao } from '@/lib/gestao/carteira'
import { temImportacaoBovespa } from '@/lib/gestao/bovespaArquivo'
import { fmtBRL2, fmtDataHoraPt, fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ehRegistroDoFechamento } from './registros'

const AJUDA = 'Importações de lotes podem ser desfeitas (apaga só os lotes daquela importação); cadastro e leads são atualizações.'
// onde a posição entra por arquivo (BTG), ela também pode ser desfeita
const AJUDA_COM_POSICAO = 'Importações de lotes e de posição podem ser desfeitas (apaga só o que aquela importação gravou); cadastro e leads são atualizações.'
// onde o arquivo de Bovespa entra (Genial), cada dia dele também pode ser desfeito
const AJUDA_COM_BOVESPA = 'Importações de lotes e de Bovespa podem ser desfeitas (apaga só o que aquela importação gravou; no Bovespa, um dia de cada vez); cadastro e leads são atualizações.'
// no celular o Histórico mostra as últimas importações e o resto atrás de "mostrar mais"
const NO_CELULAR = 8
const alem = alemDe(NO_CELULAR)
// o nome do tipo no selo: a importação de posição e saldo (S68) é gravada como 'carteira'; a de ações, como 'bovespa'
const rotuloTipo = (t: Importacao['tipo']) => (t === 'carteira' ? 'posição' : t === 'bovespa' ? 'Bovespa' : t)
const podeDesfazer = (t: Importacao['tipo']) => t === 'lotes' || t === 'carteira' || t === 'bovespa'
// importação de um dia só (posição e Bovespa): o período é o dia, sem "a"
const deUmDia = (t: Importacao['tipo']) => t === 'carteira' || t === 'bovespa'
// "R$ 45.678,90 · 5 contas · 1 sem cliente" (um dia de Bovespa); o dia sem negócio diz isso
function detalhesDoBovespa(i: Importacao): string {
  const d = i.detalhes ?? {}
  if (!i.linhas_novas && d.status !== 'em andamento') return 'sem negócio'
  const contas = Number(d.contas ?? 0), sem = Number(d.sem_cliente ?? 0)
  return [fmtBRL2(Number(d.volume ?? 0)), `${n0(contas)} ${contas === 1 ? 'conta' : 'contas'}`, sem > 0 ? `${n0(sem)} sem cliente` : null].filter(Boolean).join(' · ')
}
// "saldo de 125 contas · Base de 211 contas" (os arquivos de uma importação de posição)
function arquivosDaPosicao(v: unknown): string | null {
  if (!Array.isArray(v) || !v.length) return null
  return v.map(a => {
    const x = (a ?? {}) as { tipo?: string; contas?: number }
    return `${x.tipo === 'saldo' ? 'saldo' : x.tipo === 'base' ? 'Base' : 'PL'} de ${n0(Number(x.contas ?? 0))} contas`
  }).join(' · ')
}

export function HistoricoImportacoes({ corretora, itens }: { corretora: Corretora; itens: Importacao[] }) {
  const router = useRouter()
  const { avisar } = useToast()
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  // o dia de Bovespa a desfazer: a pergunta vai na janela da casa (Modal)
  const [bovespa, setBovespa] = useState<Importacao | null>(null)

  const executar = async (imp: Importacao) => {
    setOcupado(imp.id); setErro(null)
    const r = await desfazerImportacao(corretora, imp.id)
    setOcupado(null)
    if (!r.ok) { setErro(r.erro); return false }
    avisar({ titulo: 'Importação desfeita', detalhe: imp.nome_arquivo, tom: 'neutral' })
    router.refresh()
    return true
  }

  const desfazer = async (imp: Importacao) => {
    if (imp.tipo === 'bovespa') { setErro(null); setBovespa(imp); return }
    const pergunta = imp.tipo === 'carteira'
      ? `Desfazer a posição de ${dataPt(imp.data_min)} ("${imp.nome_arquivo}")? O saldo e o patrimônio gravados por ela saem do sistema.`
      : `Desfazer a importação "${imp.nome_arquivo}"? Os ${imp.linhas_novas} lotes dela serão apagados.`
    if (!confirm(pergunta)) return
    await executar(imp)
  }

  const desfazerBovespa = async () => {
    if (!bovespa) return
    if (await executar(bovespa)) setBovespa(null)
  }

  const tabela = (
    <div className="tbl-wrap">
      {/* No celular (DESIGN.md §8.6) cada importação vira um item: o nome do arquivo inteiro em cima (a hora da
          parcial não é mais cortada) e, embaixo, quando, o tipo, as linhas, o período, quem subiu e os detalhes */}
      <table className="tbl tbl-dense tbl-lista" style={{ '--lista-direita': '7.5rem' } as CSSProperties}>
        <thead><tr><th>Quando</th><th>Tipo</th><th>Arquivo</th><th className="num">Linhas</th><th className="num col-p2">Novas</th><th className="col-p2">Período</th><th className="col-p3">Detalhes</th><th className="col-p3">Por</th><th><span className="sr-only">Ações</span></th></tr></thead>
        <tbody>
          {itens.length === 0 && <LinhaVazia colunas={9}>Nenhuma importação ainda.</LinhaVazia>}
          {itens.map((i, idx) => {
            const d = i.detalhes ?? {}
            const detalhes = [
              d.modo ? `modo: ${String(d.modo)}` : null,
              d.removidas ? `${n0(Number(d.removidas))} substituídas` : null,
              d.operados != null ? `${n0(Number(d.operados))} operados · ${n0(Number(d.zerados ?? 0))} zerados` : null,
              d.clientes_novos != null ? `${n0(Number(d.clientes_novos))} clientes novos · ${n0(Number(d.contas_atualizadas ?? 0))} contas atualizadas` : null,
              d.por_cpf != null ? `casados: ${n0(Number(d.por_cpf))} CPF · ${n0(Number(d.por_conta))} conta · ${n0(Number(d.por_telefone))} tel. · ${n0(Number(d.por_nome))} nome` : null,
              i.tipo === 'carteira' ? arquivosDaPosicao(d.arquivos) : null,
              i.tipo === 'carteira' && Number(d.sem_cliente) > 0 ? `${n0(Number(d.sem_cliente))} sem cliente` : null,
              i.tipo === 'bovespa' ? detalhesDoBovespa(i) : null,
              d.status === 'em andamento' ? 'incompleta' : null,
            ].filter(Boolean).join(' · ')
            // Fechamento, Banking e fora do giro também são gravados como "lotes". No celular o "Desfazer" daqui
            // não fica à mão nessas linhas (apagaria o registro sem devolver as corretagens ajustadas): a linha
            // diz que o lugar de desfazer é "Fechamento e Banking do mês". No computador fica como sempre.
            const doFechamento = ehRegistroDoFechamento(i)
            const acaoNoCelular = (i.tipo === 'lotes' && !doFechamento) || i.tipo === 'carteira' || i.tipo === 'bovespa'
            return (
              <tr key={i.id} className={alem(idx)}>
                <td className="num whitespace-nowrap">{fmtDataHoraPt(i.created_at)}</td>
                <td><Badge variant="neutral">{rotuloTipo(i.tipo)}</Badge></td>
                <td className="max-w-[260px] truncate cel-titulo" title={i.nome_arquivo}>
                  {i.nome_arquivo}
                  {/* no celular, quando e o tipo logo embaixo do nome (as duas colunas vêm antes do nome na linha) */}
                  <span className="block text-label font-normal text-fg-muted md:hidden">{fmtDataHoraPt(i.created_at)} · {rotuloTipo(i.tipo)}</span>
                </td>
                <td className="num cel-sub" data-sufixo="linhas">{n0(i.linhas)}</td>
                <td className={cn('num col-p2 cel-sub', !i.linhas_novas && 'vazio')} data-sufixo="novas">{n0(i.linhas_novas)}</td>
                {/* a posição e o Bovespa são de um dia só: o dia, sem "a" */}
                <td className={cn('num col-p2 cel-sub', !i.data_min && 'vazio')}>{i.data_min ? (deUmDia(i.tipo) ? dataPt(i.data_min) : `${dataPt(i.data_min)} a ${dataPt(i.data_max)}`) : TRACO}</td>
                <td className={cn('muted col-p3 text-label cel-sub', !detalhes && 'vazio')}>{detalhes || TRACO}</td>
                <td className={cn('muted col-p3 cel-sub', !i.criado_por_nome && 'vazio')} data-rotulo="por">{i.criado_por_nome ?? TRACO}</td>
                <td className={cn('text-right', acaoNoCelular ? 'cel-acoes' : doFechamento && 'cel-bloco')}>
                  {podeDesfazer(i.tipo) && (
                    <span className={cn(doFechamento && 'max-md:hidden')}>
                      <Button variant="ghost" size="xs" loading={ocupado === i.id} onClick={() => desfazer(i)}><Undo2 className="h-3.5 w-3.5" aria-hidden />Desfazer</Button>
                    </span>
                  )}
                  {/* o nome do botão de lá: o fechamento tem "Desfazer"; Banking e fora do giro têm "Tirar" */}
                  {doFechamento && <span className="text-label text-fg-subtle md:hidden">{i.detalhes?.fechamento != null ? 'Desfazer' : 'Tirar'} em Fechamento e Banking do mês.</span>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )

  const ajuda = temPosicao(corretora) ? AJUDA_COM_POSICAO : temImportacaoBovespa(corretora) ? AJUDA_COM_BOVESPA : AJUDA
  const negociosBovespa = bovespa?.linhas_novas ?? 0
  return (
    <Panel title={<>Histórico <Dica texto={ajuda} className="md:hidden" /></>} subtitle={<span className="max-md:hidden">{ajuda}</span>}>
      {erro && <Alert tone="loss" className="mb-3">{erro}</Alert>}
      {itens.length > NO_CELULAR
        ? <MostrarMais rotulo={`mostrar mais (${fmtNum(itens.length - NO_CELULAR)} ${itens.length - NO_CELULAR === 1 ? 'importação' : 'importações'})`}>{tabela}</MostrarMais>
        : tabela}
      <Modal open={!!bovespa} onClose={() => setBovespa(null)} title={`Desfazer o Bovespa de ${dataPt(bovespa?.data_min)}?`} subtitle={bovespa?.nome_arquivo}
        footer={<><Button variant="secondary" disabled={!!ocupado} onClick={() => setBovespa(null)}>Cancelar</Button><Button variant="danger" loading={!!bovespa && ocupado === bovespa.id} onClick={desfazerBovespa}>Desfazer</Button></>}>
        {erro && <Alert tone="loss" className="mb-3">{erro}</Alert>}
        <p className="text-dense text-fg-muted">
          {negociosBovespa > 0
            ? `Os ${fmtNum(negociosBovespa)} ${negociosBovespa === 1 ? 'negócio gravado' : 'negócios gravados'} nesse dia (${fmtBRL2(Number(bovespa?.detalhes?.volume ?? 0))}) saem do sistema, e o dia deixa de constar como lançado.`
            : 'O dia deixa de constar como lançado (o arquivo não tinha negócios).'}
          {' '}Para voltar, suba o arquivo de novo em &quot;Bovespa (ações)&quot;.
        </p>
      </Modal>
    </Panel>
  )
}
