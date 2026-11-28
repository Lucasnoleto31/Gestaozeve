'use client'

// Abaixo de 768 px (o mesmo corte do DESIGN.md §8 e da tela de Leads). No servidor e na hidratação devolve false:
// o HTML do computador não muda; no celular o valor certo chega logo depois da hidratação.
import { useSyncExternalStore } from 'react'

export const CONSULTA_CELULAR = '(max-width: 767.98px)'

export function useCelular(): boolean {
  return useSyncExternalStore(
    avisar => { const m = window.matchMedia(CONSULTA_CELULAR); m.addEventListener('change', avisar); return () => m.removeEventListener('change', avisar) },
    () => window.matchMedia(CONSULTA_CELULAR).matches,
    () => false,
  )
}
