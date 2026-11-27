'use client'

// Logotipo da Zeve: o símbolo em degradê no quadrado azul da marca, do logotipo oficial que o Lucas mandou em
// 27/11/2026 (imagem 1080×1080 vetorizada: o caminho cobre 99 % do desenho original; as cores do degradê foram
// medidas na imagem). É o mesmo desenho do ícone do app (src/app/icon.svg, src/app/apple-icon.png e os PNGs de
// public/). O texto "zeve investimentos" fica de fora: ao lado da marca o sistema escreve "Zeve Controle".
// As cores da marca entram só aqui e nos ícones (DESIGN.md §1). Quadrado: usar com h-7 w-7, h-9 w-9…
import { useId } from 'react'

const FUNDO = '#0d1e95'
// o símbolo centrado no quadrado 0..1000, com 70 % da largura (legível com 28 px)
const SIMBOLO = 'M361.8 757.8C345.7 753 331.1 744.4 319.6 733C306 719.5 304.3 710.1 308.2 674.4C327.3 502.6 327.7 497.1 323 486.8C318.2 476 310.3 471.7 295.5 471.8C283.1 471.8 277.6 473.2 242 484.9C195.3 500.3 184.9 502.5 174.1 499.4C158.6 494.8 149 480.9 150.1 464.3C150.7 454.9 154.3 447.8 161.8 441.2C167.1 436.5 357.5 308.5 368.9 302C386.2 292 399.3 288.6 412.4 290.6C428.9 293.2 443.9 300.8 455.3 312.5C465.9 323.3 469.7 334.4 468.4 350.2C467.5 361.7 465.9 368.7 450.3 428.9C422.1 537.4 423.1 533.5 422.6 546C422 557.1 422.1 557.6 425 563.1C428.7 570 435.3 574.6 442.9 575.3C449.2 575.9 456.7 572.6 464.1 566.2C467.9 562.8 618.9 389.3 721.1 271.1C735.3 254.4 742.7 247.6 750.6 243.8C756.6 240.8 758.2 240.4 766.1 240.5C776.5 240.5 781.4 242.2 795.9 250.6C818.7 263.6 840.7 282.7 846.7 294.8C849.4 300.2 850 302.6 850 308.3C850 319.3 846.3 325.7 830.9 340.9C819.3 352.5 757 411.9 719 447.6C698.6 466.7 671.1 492.9 603 558.4C502.7 654.6 441 712.8 408.5 741.8C397.5 751.7 392.9 755.1 388.3 756.7C379.9 760 370.6 760.4 361.8 757.8Z'
// o degradê da esquerda (azul-marinho) para a direita (azul-claro), como no original
const PARADAS: readonly [number, string][] = [
  [0, '#111d50'], [0.15, '#183172'], [0.3, '#204697'], [0.45, '#295bbb'], [0.6, '#3170d3'], [0.75, '#3a85e2'], [0.9, '#439af2'], [1, '#49a6fc'],
]

export function Marca({ className }: { className?: string }) {
  // cada marca na tela tem o seu degradê (o cabeçalho e o menu do celular aparecem juntos na mesma página)
  const id = `marca-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  return (
    <svg viewBox="0 0 1000 1000" className={className} aria-hidden focusable="false">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
          {PARADAS.map(([offset, cor]) => <stop key={offset} offset={offset} stopColor={cor} />)}
        </linearGradient>
      </defs>
      <rect width="1000" height="1000" rx="220" fill={FUNDO} />
      <path d={SIMBOLO} fill={`url(#${id})`} />
    </svg>
  )
}
