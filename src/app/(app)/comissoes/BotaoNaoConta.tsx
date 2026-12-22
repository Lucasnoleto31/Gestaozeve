'use client'

import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { CircleSlash, Undo2 } from 'lucide-react'
import { Button, IconButton } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { Alert } from '@/components/ui/Alert'
import { useToast } from '@/components/ui/Toast'
import { naoContarNaComissao, voltarAContarNaComissao } from '@/lib/gestao/acoesRemuneracao'

// O botão da linha no Extrato de quem está na remuneração por níveis (S75). Só aparece para o admin e nunca na
// página da própria pessoa (a ação confere de novo). "Não conta" pede o motivo; "Volta a contar" só confirma.
// A janela vai para o body: dentro da célula da tabela ela herdaria o alinhamento à direita e o estilo da linha.
export function BotaoNaoConta({ clienteId, cliente, pessoa, marcado, instalado }: { clienteId: string; cliente: string; pessoa: string; marcado: boolean; instalado: boolean }) {
  const router = useRouter()
  const { avisar } = useToast()
  const [aberto, setAberto] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  const tirar = async () => {
    setSalvando(true); setErro(null)
    const r = await naoContarNaComissao(clienteId, pessoa, motivo)
    setSalvando(false)
    if (!r.ok) { setErro(r.erro); return }
    setAberto(false); setMotivo('')
    avisar({ titulo: 'Conta tirada da comissão', detalhe: `${cliente} não conta mais para ${pessoa}`, tom: 'neutral' })
    router.refresh()
  }
  const devolver = async () => {
    if (!confirm(`${cliente} volta a contar na comissão de ${pessoa}, em todos os meses do modelo de níveis?`)) return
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
      <IconButton title="Não conta na comissão" aria-label={`Não conta na comissão de ${pessoa}`} onClick={() => { setErro(null); setAberto(true) }}>
        <CircleSlash className="h-4 w-4" aria-hidden />
      </IconButton>
      {aberto && createPortal(<Modal open={aberto} onClose={() => setAberto(false)} size="sm" title={`Tirar da comissão de ${pessoa}`} subtitle={cliente}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAberto(false)}>Cancelar</Button>
            <Button loading={salvando} disabled={!instalado} onClick={tirar}>Tirar da comissão</Button>
          </>
        }>
        {!instalado && <Alert tone="warn" className="mb-4">A lista ainda não existe no banco: rode a S75 (supabase-s75-comissao-nao-conta.sql) no Supabase.</Alert>}
        <p className="text-dense text-fg">
          A conta sai da comissão de {pessoa} nos meses do modelo de níveis e nas duas corretoras: abertura, ativação, reativação, pontos e base ativa (bônus). Antes do modelo fica a comissão por conta que foi paga.
        </p>
        <p className="mt-1 text-label text-fg-muted">As contas novas e os ativados do escritório continuam contando. Outra pessoa da equipe com movimento nesta conta continua recebendo.</p>
        <div className="mt-4">
          <Input id={`motivo-${clienteId}`} label="Motivo (só o admin vê)" value={motivo} maxLength={300} onChange={e => setMotivo(e.target.value)} />
        </div>
        {erro && <Alert tone="loss" className="mt-4">{erro}</Alert>}
      </Modal>, document.body)}
    </>
  )
}
