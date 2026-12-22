'use client'

import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { CircleSlash, Undo2 } from 'lucide-react'
import { Button, IconButton } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input, Select } from '@/components/ui/Input'
import { Alert } from '@/components/ui/Alert'
import { useToast } from '@/components/ui/Toast'
import { naoContarNaComissao, voltarAContarNaComissao } from '@/lib/gestao/acoesRemuneracao'
import { mesCurto, mesLongo } from '@/lib/gestao/meses'

// O botão da linha no Extrato de quem está na remuneração por níveis (S75). Só aparece para o admin e nunca na
// página da própria pessoa (a ação confere de novo). "Não conta" pede o mês a partir do qual vale e o motivo;
// "Volta a contar" só confirma. A janela vai para o body: dentro da célula da tabela ela herdaria o alinhamento à
// direita e o estilo da linha.
// meses = os que podem ser escolhidos, da entrada da pessoa no modelo ao mês atual (o último é o padrão: os meses
// de antes ficam como foram pagos); desde = o mês da marca que vale (no "Volta a contar").
export function BotaoNaoConta({ clienteId, cliente, pessoa, marcado, instalado, meses = [], desde }: { clienteId: string; cliente: string; pessoa: string; marcado: boolean; instalado: boolean; meses?: string[]; desde?: string }) {
  const router = useRouter()
  const { avisar } = useToast()
  const [aberto, setAberto] = useState(false)
  const [mes, setMes] = useState(meses.at(-1) ?? '')
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  const tirar = async () => {
    setSalvando(true); setErro(null)
    const r = await naoContarNaComissao(clienteId, pessoa, motivo, mes)
    setSalvando(false)
    if (!r.ok) { setErro(r.erro); return }
    setAberto(false); setMotivo('')
    avisar({ titulo: 'Conta tirada da comissão', detalhe: `${cliente} não conta mais para ${pessoa} desde ${mesCurto(mes)}`, tom: 'neutral' })
    router.refresh()
  }
  const devolver = async () => {
    if (!confirm(`${cliente} volta a contar na comissão de ${pessoa}${desde ? `, também de ${mesCurto(desde)} em diante` : ''}?`)) return
    const r = await voltarAContarNaComissao(clienteId, pessoa)
    if (!r.ok) { avisar({ titulo: 'A conta não voltou a contar', detalhe: r.erro, tom: 'loss' }); return }
    avisar({ titulo: 'A conta voltou a contar', detalhe: `${cliente} conta de novo para ${pessoa}`, tom: 'gain' })
    router.refresh()
  }

  if (marcado) {
    return (
      <IconButton title="Volta a contar" aria-label={`Volta a contar na comissão de ${pessoa}`} onClick={devolver}>
        <Undo2 className="h-4 w-4" aria-hidden />
      </IconButton>
    )
  }
  return (
    <>
      <IconButton title="Não conta na comissão" aria-label={`Não conta na comissão de ${pessoa}`} onClick={() => { setErro(null); setMes(meses.at(-1) ?? ''); setAberto(true) }}>
        <CircleSlash className="h-4 w-4" aria-hidden />
      </IconButton>
      {aberto && createPortal(<Modal open={aberto} onClose={() => setAberto(false)} size="sm" title={`Tirar da comissão de ${pessoa}`} subtitle={cliente}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAberto(false)}>Cancelar</Button>
            <Button loading={salvando} disabled={!instalado || !mes} onClick={tirar}>Tirar da comissão</Button>
          </>
        }>
        {!instalado && <Alert tone="warn" className="mb-4">A lista ainda não existe no banco: rode a S75 (supabase-s75-comissao-nao-conta.sql) no Supabase.</Alert>}
        <p className="text-dense text-fg">
          A conta sai da comissão de {pessoa} do mês escolhido em diante, nas duas corretoras: abertura, ativação, reativação, pontos e base ativa (bônus). Os meses de antes ficam como foram pagos.
        </p>
        <p className="mt-1 text-label text-fg-muted">As contas novas e os ativados do escritório continuam contando. Outra pessoa da equipe com movimento nesta conta continua recebendo.</p>
        <div className="mt-4 space-y-4">
          <Select id={`desde-${clienteId}`} label="Não conta a partir de" value={mes} onChange={e => setMes(e.target.value)}>
            {[...meses].reverse().map(m => <option key={m} value={m}>{mesLongo(m)}</option>)}
          </Select>
          <Input id={`motivo-${clienteId}`} label="Motivo (só o admin vê)" value={motivo} maxLength={300} onChange={e => setMotivo(e.target.value)} />
        </div>
        {erro && <Alert tone="loss" className="mt-4">{erro}</Alert>}
      </Modal>, document.body)}
    </>
  )
}
