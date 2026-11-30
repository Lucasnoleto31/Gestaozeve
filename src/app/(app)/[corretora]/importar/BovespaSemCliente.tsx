'use client'

// As contas do arquivo BOVESPA sem cliente no cadastro (bovespa_nao_cadastrados, S65): a lista de vincular do Bovespa,
// dentro do bloco "Bovespa (ações)". Lucas, 27/11/2026: "conta sem cliente vai pra lista de vincular". Vincular liga a
// conta a um cliente do cadastro, como o "Vincular" dos lotes, e os negócios dela passam a contar para ele.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useRouter } from 'next/navigation'
import { Link2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Alert } from '@/components/ui/Alert'
import { useToast } from '@/components/ui/Toast'
import { TRACO, dataPt, n0, r0 } from '@/components/gestao/Celulas'
import { buscarClientesAction } from '@/lib/gestao/acoes'
import { vincularContaBovespa } from '@/lib/gestao/acoesBovespa'
import type { ContaBovespaSemCliente } from '@/lib/gestao/consultasBovespaImportar'
import type { ClienteEncontrado } from '@/lib/gestao/tipos'
import type { Corretora } from '@/lib/corretoras'
import { fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'

const negociosCom = (n: number) => `${fmtNum(n)} ${n === 1 ? 'negócio' : 'negócios'}`

export function BovespaSemCliente({ corretora, base, contas }: { corretora: Corretora; base: string; contas: ContaBovespaSemCliente[] }) {
  const router = useRouter()
  const { avisar } = useToast()
  const [alvo, setAlvo] = useState<ContaBovespaSemCliente | null>(null)
  const [termo, setTermo] = useState('')
  const [achados, setAchados] = useState<ClienteEncontrado[]>([])
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current)
    if (!alvo || termo.trim().length < 2) return
    timer.current = setTimeout(async () => {
      const r = await buscarClientesAction(corretora, termo, 'cadastro')   // o cliente pode estar só em outra corretora
      if (r.ok) setAchados(r.dados)
    }, 250)
  }, [termo, corretora, alvo])

  const abrir = (c: ContaBovespaSemCliente) => { setAlvo(c); setTermo(c.nome ?? ''); setAchados([]); setErro(null) }
  const fechar = () => { setAlvo(null); setTermo(''); setAchados([]) }

  const vincular = async (clienteId: string, nome: string) => {
    if (!alvo) return
    setSalvando(clienteId); setErro(null)
    const r = await vincularContaBovespa(corretora, alvo.conta, clienteId)
    setSalvando(null)
    if (!r.ok) { setErro(r.erro); return }
    avisar({ titulo: `Conta ${alvo.conta} vinculada`, detalhe: nome, tom: 'gain' })
    fechar()
    router.refresh()
  }

  if (!contas.length) return null
  return (
    <div className="mt-6 space-y-2">
      <h3 className="text-dense font-semibold text-fg">{fmtNum(contas.length)} {contas.length === 1 ? 'conta do Bovespa' : 'contas do Bovespa'} sem cliente no sistema</h3>
      <p className="text-label text-fg-muted">Os negócios dessas contas não contam para nenhum cliente (giro, ficha e comissão) até a conta ser ligada. Vincule ao cliente do cadastro ou importe o cadastro atualizado da Genial.</p>
      <div className="tbl-wrap">
        {/* no celular cada conta vira um item: o nome do arquivo em cima, a conta embaixo dele e, na linha de apoio,
            negócios, volume e o último dia; "Vincular" à direita (como a lista de vincular dos lotes) */}
        <table className="tbl tbl-dense tbl-lista" style={{ '--lista-direita': '7rem' } as CSSProperties}>
          <thead><tr><th>Conta</th><th className="col-p2">Nome no arquivo</th><th className="num">Negócios</th><th className="num">Volume</th><th className="col-p2">Último dia</th><th><span className="sr-only">Ações</span></th></tr></thead>
          <tbody>
            {contas.map(c => (
              <tr key={c.conta}>
                <td className="num font-medium">{c.conta}</td>
                <td className="col-p2 cel-titulo">
                  {/* sem nome no arquivo, o título no celular é a conta (um traço sozinho não diz nada) */}
                  {c.nome
                    ? <>{c.nome}<span className="block text-label font-normal text-fg-muted md:hidden">conta {c.conta}</span></>
                    : <><span className="max-md:hidden">{TRACO}</span><span className="md:hidden">Conta {c.conta}</span></>}
                </td>
                <td className="num cel-sub" data-sufixo={c.negocios === 1 ? 'negócio' : 'negócios'}>{n0(c.negocios)}</td>
                <td className={cn('num cel-sub', !c.volume && 'vazio')}>{r0(c.volume)}</td>
                <td className={cn('num col-p2 cel-sub', !c.ultimo && 'vazio')} data-rotulo="último">{dataPt(c.ultimo)}</td>
                <td className="text-right cel-acoes">
                  {c.vinculavel
                    ? <Button variant="ghost" size="xs" onClick={() => abrir(c)}><Link2 className="h-3.5 w-3.5" aria-hidden />Vincular</Button>
                    : <span className="text-label text-fg-subtle">sem número de conta</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Modal open={!!alvo} onClose={fechar} title={`Vincular a conta ${alvo?.conta ?? ''}`}
        subtitle={`${alvo?.nome ? `"${alvo.nome}" · ` : ''}${negociosCom(alvo?.negocios ?? 0)} no Bovespa. Escolha o cliente do cadastro; a conta passa a existir nele.`}>
        <div className="space-y-3">
          {erro && <Alert tone="loss">{erro}</Alert>}
          <input className="w-full" placeholder="Buscar cliente por nome, CPF ou conta" value={termo} onChange={e => setTermo(e.target.value)} autoFocus aria-label="Buscar cliente" />
          <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-md border border-line">
            {achados.length === 0 && <li className="px-3 py-3 text-dense text-fg-subtle">Digite para buscar…</li>}
            {achados.map(it => (
              <li key={it.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-dense font-medium">{it.nome}</p>
                  <p className="text-micro text-fg-subtle">{it.documento ?? 'sem CPF'}{it.conta ? ` · conta ${it.conta}` : ''} · <a className="link" href={`${base}/clientes/${it.id}`} target="_blank" rel="noreferrer">ver ficha</a></p>
                </div>
                <Button size="xs" loading={salvando === it.id} disabled={!!salvando && salvando !== it.id} onClick={() => vincular(it.id, it.nome)}>Vincular</Button>
              </li>
            ))}
          </ul>
        </div>
      </Modal>
    </div>
  )
}
