'use client'

// Cabeçalho do desktop (lg+), em três colunas, como a barra de abas do iPadOS (kit, bloco 7):
// marca e seletor de corretora à esquerda, a cápsula de navegação no centro, data e conta à
// direita. As telas que não cabem na cápsula ficam em "Mais". No celular vale a TopBar +
// a gaveta (Sidebar) + a barra de abas (BottomNav).
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Coins, Filter, Home, KeyRound, LineChart, Loader2, LogOut, MoreHorizontal, UserRound } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Role } from '@/types'
import { Marca } from '@/components/ui/Marca'
import { ThemeToggle } from '@/lib/theme'
import { sair } from '@/lib/auth/sair'
import { CORRETORA_LABEL, CORRETORA_SLUG, type Corretora } from '@/lib/corretoras'
import { PAGINAS, isActivePath } from './Sidebar'
import { seletorCorretora } from './seletorCorretora'

type Item = { label: string; href: string; icon: React.ElementType; exact?: boolean }

const EQUIPE: Role[] = ['admin', 'vendedor']
// O que fica na cápsula, nesta ordem; o resto das páginas da corretora vai para "Mais"
const NA_CAPSULA = ['painel', 'clientes', 'lotes', 'receita']
// A Ativação também fica na cápsula, mas fora da ordem das páginas da corretora: logo depois de Leads, porque
// é tela de uso diário (pedido do Lucas, 23/11/2026: "na barra principal, perto de Fila"; a Fila saiu em
// 27/11/2026 e a Ativação ficou no lugar dela)
const DEPOIS_DOS_LEADS = 'ativacao'
// Item da cápsula. Hoje são oito para a equipe (sete telas e "Mais"). Com nove (de 23 a 27/11/2026, quando a
// Fila e a Ativação estavam juntas), entre 1280 e 1535 px, onde os nomes já aparecem e a tela ainda é
// estreita, a cápsula passava a tomar o lugar da conta à direita (medido em 1280 px: o nome ficava 20 px por
// cima dela): nessa faixa, e só para quem tem a cápsula cheia, cada item fica 6 px mais justo. Abaixo de 1280
// (só ícones), de 1536 em diante e para atendente e influenciador (cápsula curta) nada muda.
const ITEM_DA_CAPSULA = 'inline-flex h-9 items-center gap-2 rounded-[20px] px-3.5 text-dense'
const ITEM_JUSTO = 'xl:max-2xl:gap-1.5 xl:max-2xl:px-3'
const CAPSULA_CHEIA = 8   // telas na cápsula, sem contar "Mais"

export function Header({ role, nome, corretoraPadrao, corretoras, dataHoje }: {
  role: Role
  nome: string
  corretoraPadrao: Corretora
  corretoras: Corretora[]
  dataHoje: string
}) {
  const pathname = usePathname()
  const busca = useSearchParams().toString()
  // O "Mais" guarda em que rota foi aberto: navegar fecha sozinho, sem efeito
  const [abertoEm, setAbertoEm] = useState<string | null>(null)
  const maisAberto = abertoEm === pathname
  const setMaisAberto = (v: boolean) => setAbertoEm(v ? pathname : null)
  const [saindo, iniciarSaida] = useTransition()

  // Seletor de corretora: numa página de corretora troca a corretora; em Comissões e no Calendário do Funil é
  // o filtro da tela
  const sel = seletorCorretora(pathname, busca, corretoraPadrao, id => PAGINAS.some(p => p.id === id))
  const corretora = sel.atual
  const slug = CORRETORA_SLUG[corretora]
  const equipe = EQUIPE.includes(role)
  const paginas = PAGINAS.filter(p => p.roles.includes(role))

  const capsula: Item[] = role === 'atendente' ? [{ label: 'Meus leads', href: '/leads', icon: Filter }] : [
    { label: 'Início', href: '/dashboard', icon: Home, exact: true },
    ...paginas.filter(p => NA_CAPSULA.includes(p.id)).map(p => ({ label: p.label, href: `/${slug}/${p.id}`, icon: p.icon })),
    ...(equipe ? [{ label: 'Leads', href: '/leads', icon: Filter }] : []),
    // nome e ícone vêm de PAGINAS (um nome por coisa); é página da corretora: acende só em /<corretora>/ativacao
    ...paginas.filter(p => p.id === DEPOIS_DOS_LEADS).map(p => ({ label: p.label, href: `/${slug}/${p.id}`, icon: p.icon })),
  ]
  const mais: Item[] = [
    ...paginas.filter(p => !NA_CAPSULA.includes(p.id) && p.id !== DEPOIS_DOS_LEADS).map(p => ({ label: p.label, href: `/${slug}/${p.id}`, icon: p.icon })),
    ...(equipe ? [{ label: 'Funil', href: '/funil', icon: LineChart }, { label: 'Comissões', href: '/comissoes', icon: Coins }] : []),
    ...(role === 'admin' ? [{ label: 'Usuários', href: '/admin/usuarios', icon: KeyRound }] : []),
    { label: 'Meu perfil', href: '/perfil', icon: UserRound },
  ]
  const maisAtivo = mais.some(it => isActivePath(pathname, it.href, it.exact))
  const itemDaCapsula = cn(ITEM_DA_CAPSULA, capsula.length >= CAPSULA_CHEIA && ITEM_JUSTO)
  const inicial = (nome ?? '?').trim().charAt(0).toUpperCase() || '?'
  const primeiroNome = (nome ?? '').trim().split(/\s+/)[0] || 'Conta'

  return (
    <header className="safe-top sticky top-0 z-30 hidden h-14 grid-cols-[minmax(max-content,1fr)_auto_minmax(0,1fr)] items-center gap-4 border-b border-line bg-bg/90 px-8 backdrop-blur lg:grid">
      {/* Marca e corretora */}
      <div className="flex min-w-0 items-center gap-4">
        <Link href="/dashboard" className="flex shrink-0 items-center gap-2.5 text-dense font-semibold tracking-tight text-fg" aria-label="Zeve Controle, início">
          <Marca className="h-6 w-8" />
          <span>Zeve Controle</span>
        </Link>
        {paginas.length > 0 && corretoras.length > 1 && (
          <nav className="seg" aria-label={sel.filtro ? 'Corretora: filtro desta tela' : 'Corretora'}>
            {sel.filtro && (
              <Link href={sel.href(null)} aria-current={sel.marcada == null ? 'true' : undefined} title="Mostra todas as corretoras nesta tela"
                className={cn('inline-flex min-h-[30px] shrink-0 items-center whitespace-nowrap rounded-sm px-2.5 text-label font-medium', sel.marcada == null ? 'bg-bg text-fg font-semibold' : 'text-fg-muted hover:text-fg')}>
                Todas
              </Link>
            )}
            {corretoras.map(c => (
              <Link key={c} href={sel.href(c)} aria-current={c === sel.marcada ? 'true' : undefined} title={sel.filtro ? `Filtra esta tela: só ${CORRETORA_LABEL[c]}` : undefined}
                className={cn('inline-flex min-h-[30px] shrink-0 items-center whitespace-nowrap rounded-sm px-2.5 text-label font-medium', c === sel.marcada ? 'bg-bg text-fg font-semibold' : 'text-fg-muted hover:text-fg')}>
                {CORRETORA_LABEL[c]}
              </Link>
            ))}
          </nav>
        )}
      </div>

      {/* Cápsula */}
      <nav className="flex items-center gap-0.5 rounded-[26px] bg-surface p-1" aria-label="Áreas">
        {capsula.map(it => {
          const ativo = isActivePath(pathname, it.href, it.exact)
          const Icon = it.icon
          return (
            <Link key={it.href} href={it.href} aria-current={ativo ? 'page' : undefined}
              title={it.label}
              className={cn(itemDaCapsula, ativo ? 'bg-accent-soft font-medium text-fg' : 'text-fg-muted hover:text-fg')}>
              <Icon className="h-4 w-4" aria-hidden strokeWidth={ativo ? 2.25 : 1.75} />
              <span className="hidden xl:inline">{it.label}</span>
            </Link>
          )
        })}
        <div className="relative" onKeyDown={e => { if (e.key === 'Escape') setMaisAberto(false) }}>
          <button type="button" onClick={() => setMaisAberto(!maisAberto)} aria-expanded={maisAberto} aria-haspopup="menu"
            className={cn(itemDaCapsula, maisAberto || maisAtivo ? 'bg-accent-soft font-medium text-fg' : 'text-fg-muted hover:text-fg')}>
            <MoreHorizontal className="h-4 w-4" aria-hidden />
            <span className="hidden xl:inline">Mais</span>
          </button>
          {maisAberto && (
            <>
              <button type="button" className="fixed inset-0 z-30 cursor-default" aria-label="Fechar menu" onClick={() => setMaisAberto(false)} />
              <div role="menu" className="absolute right-0 top-full z-40 mt-2 w-60 rounded-lg border border-line bg-popover p-1.5 shadow-float">
                {mais.map(it => {
                  const ativo = isActivePath(pathname, it.href, it.exact)
                  const Icon = it.icon
                  return (
                    <Link key={it.href} href={it.href} role="menuitem" aria-current={ativo ? 'page' : undefined}
                      className={cn('flex items-center gap-2.5 rounded-md px-3 py-2 text-dense', ativo ? 'bg-accent-soft font-medium text-fg' : 'text-fg-muted hover:bg-surface hover:text-fg')}>
                      <Icon className="h-4 w-4" aria-hidden />
                      {it.label}
                    </Link>
                  )
                })}
                <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-line px-1 pt-2">
                  <ThemeToggle />
                  <button type="button" onClick={() => iniciarSaida(() => sair())} disabled={saindo}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-label font-medium text-fg-muted hover:bg-surface hover:text-fg disabled:opacity-60">
                    {saindo ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <LogOut className="h-4 w-4" aria-hidden />}
                    Sair
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </nav>

      {/* Data e conta. Esta coluna é a que cede quando a cápsula cresce: a data já encolhe sozinha; o primeiro
          nome só aparece se a coluna tiver lugar para ele (medida da própria coluna, não da tela, porque o
          que sobra depende de quantas corretoras a pessoa vê). Sem lugar fica a inicial, em vez de o nome
          passar por cima da cápsula. */}
      <div className="@container flex min-w-0 items-center justify-end gap-4">
        <span className="hidden truncate text-label text-fg-muted xl:inline">{dataHoje}</span>
        <Link href="/perfil" className="flex shrink-0 items-center gap-2 text-dense text-fg hover:text-fg-muted" aria-label={`Conta de ${nome}`}>
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-surface text-micro font-semibold" aria-hidden>{inicial}</span>
          <span className="hidden @min-[7rem]:inline">{primeiroNome}</span>
        </Link>
      </div>
    </header>
  )
}
