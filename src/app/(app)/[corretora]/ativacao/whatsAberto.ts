'use client'

// "WhatsApp aberto às 10:12 · falta registrar". Em 17 % dos cliques da Milena em "Registrar contato" o
// cliente já tinha sido chamado e a tela ainda não sabia: a mensagem sai pelo WhatsApp e o registro vem
// depois (ou não vem). O clique no WhatsApp desta tela não deixava rastro; agora deixa, na memória do
// navegador: por corretora e por dia, o cliente e a hora. Nada vai para o banco e nada conta como contato:
// a marca só avisa quem está nesta máquina de que falta registrar, e some quando o contato de hoje entra.
// O estado mora fora do React (useSyncExternalStore), como o tema: no servidor e na primeira pintura não
// há marca nenhuma, e a página que o servidor mandou continua valendo.
import { useMemo, useSyncExternalStore } from 'react'
import { horaBrasil } from '@/lib/gestao/mensagens'

const PREFIXO = 'zeve:ativacao:whats:'
const chaveDe = (corretora: string, dia: string) => `${PREFIXO}${corretora}:${dia}`

const ouvintes = new Set<() => void>()
function assinar(avisar: () => void) {
  ouvintes.add(avisar)
  window.addEventListener('storage', avisar)   // outra aba do mesmo navegador
  return () => { ouvintes.delete(avisar); window.removeEventListener('storage', avisar) }
}

function ler(chave: string): string {
  try { return localStorage.getItem(chave) ?? '' } catch { return '' }
}

function interpretar(bruto: string): Record<string, string> {
  try {
    const v: unknown = bruto ? JSON.parse(bruto) : null
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
    const out: Record<string, string> = {}
    for (const [id, hora] of Object.entries(v)) if (typeof hora === 'string' && /^\d{2}:\d{2}$/.test(hora)) out[id] = hora
    return out
  } catch {
    return {}
  }
}

// Quem teve o WhatsApp aberto por esta tela hoje, neste navegador: { cliente_id: 'HH:MM' }
export function useWhatsAbertos(corretora: string, hoje: string): Record<string, string> {
  const chave = chaveDe(corretora, hoje)
  const bruto = useSyncExternalStore(assinar, () => ler(chave), () => '')
  return useMemo(() => interpretar(bruto), [bruto])
}

// Guarda a hora em que o WhatsApp do cliente foi aberto, no fuso de Brasília como as outras horas da tela
// ("Lista lida às", o último registro da automação); os dias anteriores saem
export function marcarWhatsAberto(corretora: string, hoje: string, clienteId: string): void {
  try {
    const chave = chaveDe(corretora, hoje)
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (k && k.startsWith(PREFIXO) && !k.endsWith(`:${hoje}`)) localStorage.removeItem(k)
    }
    localStorage.setItem(chave, JSON.stringify({ ...interpretar(ler(chave)), [clienteId]: horaBrasil(new Date()) }))
  } catch { /* sem a memória do navegador, a marca só não aparece */ }
  ouvintes.forEach(avisar => avisar())
}
