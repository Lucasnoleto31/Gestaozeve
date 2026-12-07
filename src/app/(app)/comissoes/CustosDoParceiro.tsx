'use client'

// Custos de um parceiro da Genial (S72), na aba Pagamentos e regras: os percentuais que saem da parte dele na
// receita (os mesmos para todos os parceiros, com vigência), a plataforma de cada mês (lançada aqui pelo admin,
// porque muda todo mês) e os meses fechados no valor pago. A conta do mês fica na aba Resumo.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Trash2 } from 'lucide-react'
import { Panel } from '@/components/ui/Panel'
import { Button, IconButton } from '@/components/ui/Button'
import { Alert } from '@/components/ui/Alert'
import { Input } from '@/components/ui/Input'
import { useToast } from '@/components/ui/Toast'
import { fmtBRL2 } from '@/lib/format'
import { mesCurto, mesInput } from '@/lib/gestao/meses'
import { salvarCustoDoMes } from '@/lib/gestao/acoesCustosParceiros'
import type { CustoMes, CustoPct, FechamentoParceiro } from '@/lib/gestao/custosParceiros'

const numero = (s: string) => {
  const t = String(s).trim().replace(/\s/g, '').replace(/^R\$/, '')
  if (t.includes(',')) return Number(t.replace(/\./g, '').replace(',', '.'))
  if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, ''))
  return Number(t)
}

export function CustosDoParceiro({ parceiro, pcts, vigencia, doMes, fechados, admin, instalado, mesAtual }: {
  parceiro: string; pcts: CustoPct[]; vigencia: string | null; doMes: CustoMes[]; fechados: FechamentoParceiro[]; admin: boolean; instalado: boolean; mesAtual: string
}) {
  const router = useRouter()
  const { avisar } = useToast()
  const [mes, setMes] = useState(mesInput(mesAtual))
  const [valor, setValor] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const somaPct = pcts.reduce((s, p) => s + p.pct, 0)

  const gravar = async (mesIn: string, v: number | null) => {
    setSalvando(true); setErro(null)
    const r = await salvarCustoDoMes(parceiro, mesIn, 'Plataforma', v)
    setSalvando(false)
    if (!r.ok) { setErro(r.erro); return }
    avisar({ titulo: v ? `Plataforma de ${mesCurto(`${mesIn.slice(0, 7)}-01`)} salva` : 'Custo apagado', tom: v ? 'gain' : 'neutral' })
    setValor('')
    router.refresh()
  }
  const salvar = () => {
    const v = numero(valor)
    if (!Number.isFinite(v) || v < 0) { setErro('Use um valor em reais, por exemplo 725,71.'); return }
    gravar(mes, v)
  }

  return (
    <Panel title="Custos do mês" subtitle={`O que sai da parte de ${parceiro} na corretagem e na zeragem da Genial antes do repasse. O incentivo não paga custo.`}>
      {!instalado && <Alert tone="warn" className="mb-3" title="Os custos ainda não estão no banco">Rode a S72 (supabase-s72-custos-parceiros.sql) no Supabase.</Alert>}
      {erro && <Alert tone="loss" className="mb-3">{erro}</Alert>}
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="mb-1 text-label font-medium text-fg-muted">Em percentual{vigencia ? `, desde ${mesCurto(vigencia)}` : ''}</h3>
          {pcts.length ? (
            <ul className="divide-y divide-line">
              {pcts.map(p => (
                <li key={p.item} className="flex items-baseline justify-between gap-3 py-1.5 text-dense">
                  <span className="text-fg">{p.item}</span><span className="num text-fg-muted">{p.pct.toLocaleString('pt-BR', { maximumFractionDigits: 4 })} %</span>
                </li>
              ))}
              <li className="flex items-baseline justify-between gap-3 py-1.5 text-dense font-medium">
                <span>Total</span><span className="num">{somaPct.toLocaleString('pt-BR', { maximumFractionDigits: 4 })} %</span>
              </li>
            </ul>
          ) : <p className="text-dense text-fg-muted">Nenhum percentual cadastrado.</p>}
          {fechados.length > 0 && (
            <p className="mt-3 text-label text-fg-subtle">Fechados no valor pago: {fechados.map(f => `${mesCurto(f.mes)} ${fmtBRL2(f.valor)}`).join(' · ')}.</p>
          )}
        </div>
        <div>
          <h3 className="mb-1 text-label font-medium text-fg-muted">Plataforma, por mês</h3>
          {doMes.length ? (
            <ul className="divide-y divide-line">
              {doMes.map(c => (
                <li key={`${c.mes}:${c.item}`} className="flex items-center justify-between gap-3 py-1.5 text-dense">
                  <span className="text-fg">{mesCurto(c.mes)} · {c.item}</span>
                  <span className="flex items-center gap-2">
                    <span className="num">{fmtBRL2(c.valor)}</span>
                    {admin && <IconButton tone="danger" aria-label={`Apagar a plataforma de ${mesCurto(c.mes)}`} onClick={() => { if (confirm(`Apagar a plataforma de ${mesCurto(c.mes)}?`)) gravar(c.mes, null) }}><Trash2 className="h-4 w-4" aria-hidden /></IconButton>}
                  </span>
                </li>
              ))}
            </ul>
          ) : <p className="text-dense text-fg-muted">Nenhum mês lançado.</p>}
          {admin && instalado && (
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <Input label="Mês" type="month" value={mes} onChange={e => setMes(e.target.value)} className="w-44" />
              <Input label="Plataforma (R$)" inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} placeholder="725,71" className="w-36" />
              <Button size="sm" onClick={salvar} loading={salvando}>Salvar</Button>
            </div>
          )}
          <p className="mt-2 text-label text-fg-subtle">Sai da parte dele na mesma proporção da regra (50 %). Salvar de novo no mesmo mês troca o valor.</p>
        </div>
      </div>
    </Panel>
  )
}
