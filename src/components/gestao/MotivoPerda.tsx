'use client'

// Motivo da perda escolhido em lista (origens.ts): os motivos que mais aparecem e "Outro", que abre o
// texto. Usado na ficha do lead e no "Marcar como perdido" da linha. O valor continua sendo o texto gravado.
// A página Ativação usa o mesmo seletor com a lista de motivos do cliente (`motivos`) e o rótulo dela
// (`label`); sem essas duas propriedades fica exatamente como em Leads.
import { useId, useState } from 'react'
import { Field } from '@/components/ui/Input'
import { MOTIVOS_PERDA, OUTRO_MOTIVO, motivoEntre } from '@/lib/gestao/origens'

export function MotivoPerda({ valor, onChange, hint, autoFocus, className, motivos = MOTIVOS_PERDA, label = 'Motivo da perda' }: {
  valor: string
  onChange: (v: string) => void
  hint?: string
  autoFocus?: boolean
  className?: string
  motivos?: readonly string[]   // padrão: os motivos de perda de lead
  label?: string                // padrão: "Motivo da perda"
}) {
  const id = useId()
  const na = motivoEntre(valor, motivos)
  // "Outro" fica escolhido mesmo com o texto ainda vazio
  const [outro, setOutro] = useState(na.escolha === OUTRO_MOTIVO)
  const escolha = outro ? OUTRO_MOTIVO : na.escolha
  return (
    <Field label={label} htmlFor={id} hint={hint} className={className}>
      <select id={id} className="w-full" value={escolha} autoFocus={autoFocus}
        onChange={e => { const v = e.target.value; if (v === OUTRO_MOTIVO) { setOutro(true); onChange('') } else { setOutro(false); onChange(v) } }}>
        <option value="">—</option>
        {motivos.map(m => <option key={m} value={m}>{m}</option>)}
        <option value={OUTRO_MOTIVO}>Outro…</option>
      </select>
      {outro && <input className="w-full" value={valor} onChange={e => onChange(e.target.value)} placeholder="Escreva o motivo" aria-label="Outro motivo da perda" autoFocus />}
    </Field>
  )
}
