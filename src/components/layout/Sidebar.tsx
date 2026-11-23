'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useTransition } from 'react'
import {
  BarChart3, ChevronRight, Coins, Filter, Gift, Home, KeyRound, LayoutDashboard, LineChart, ListChecks, Loader2, LogOut, SlidersHorizontal, Upload, Users, UserSearch, Wallet, X, Zap,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Marca } from '@/components/ui/Marca'
import type { Role } from '@/types'
import { useSidebar } from '@/lib/sidebar-context'
import { CORRETORA_COLOR, CORRETORA_LABEL, CORRETORA_SLUG, type Corretora } from '@/lib/corretoras'
import { ThemeToggle } from '@/lib/theme'
import { sair } from '@/lib/auth/sair'
import { seletorCorretora } from './seletorCorretora'

type NavItem = { label: string; href: string; icon: React.ElementType; exact?: boolean }
type NavSection = { label: string; roles: Role[]; items: NavItem[] }

const TODOS: Role[] = ['admin', 'vendedor', 'influenciador']
const EQUIPE: Role[] = ['admin', 'vendedor']

// Páginas do controle de cada corretora (na ordem do menu; o cabeçalho do desktop usa a mesma lista)
export const PAGINAS: { id: string; label: string; icon: React.ElementType; roles: Role[] }[] = [
  { id: 'painel', label: 'Painel', icon: LayoutDashboard, roles: EQUIPE },
  { id: 'clientes', label: 'Clientes', icon: Users, roles: EQUIPE },
  // Tela de todo dia (quem chamar até girar): logo depois de Clientes, de onde a lista sai. No cabeçalho do
  // desktop ela fica na cápsula, ao lado da Fila (Header.tsx). O raio é o mesmo dos "ativados" do Funil.
  { id: 'ativacao', label: 'Ativação', icon: Zap, roles: EQUIPE },
  { id: 'lotes', label: 'Giro diário', icon: BarChart3, roles: EQUIPE },
  { id: 'assessores', label: 'Responsáveis', icon: UserSearch, roles: EQUIPE },
  { id: 'receita', label: 'Receita', icon: Wallet, roles: EQUIPE },
  { id: 'incentivo', label: 'Incentivo', icon: Gift, roles: EQUIPE },
  { id: 'graficos', label: 'Gráficos', icon: LineChart, roles: EQUIPE },
  { id: 'importar', label: 'Importar', icon: Upload, roles: ['admin'] },
  { id: 'parametros', label: 'Parâmetros', icon: SlidersHorizontal, roles: ['admin'] },
]

// Match por segmento: um item só acende na própria rota ou nas filhas dela.
export function isActivePath(pathname: string, href: string, exact?: boolean): boolean {
  if (exact) return pathname === href
  return pathname === href || pathname.startsWith(href + '/')
}

// Rótulo de grupo do menu
function Secao({ label }: { label: string }) {
  return <p className="mb-1.5 px-3 text-micro font-medium text-fg-subtle">{label}</p>
}

const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrador',
  vendedor: 'Assessor',
  atendente: 'Atendente',
  influenciador: 'Influenciador',
}

export function Sidebar({ role, nome, corretoraPadrao, corretoras }: { role: Role; nome: string; corretoraPadrao: Corretora; corretoras: Corretora[] }) {
  const pathname = usePathname()
  const busca = useSearchParams().toString()
  const { isOpen, close } = useSidebar()
  const [saindo, iniciarSaida] = useTransition()

  // Fecha o menu ao navegar (mobile), também quando só o filtro do endereço muda
  useEffect(() => { close() }, [pathname, busca, close])

  // Com o menu aberto a página de trás não rola
  useEffect(() => {
    if (!isOpen) return
    const raiz = document.documentElement
    const antes = raiz.style.overflow
    raiz.style.overflow = 'hidden'
    return () => { raiz.style.overflow = antes }
  }, [isOpen])

  // Seletor de corretora: numa página de corretora troca a corretora e fica na mesma página (ou vai para o
  // painel); em Comissões é o filtro da tela, com a opção "Todas"
  const sel = seletorCorretora(pathname, busca, corretoraPadrao, id => PAGINAS.some(p => p.id === id))
  const corretora = sel.atual
  const slug = CORRETORA_SLUG[corretora]

  const sections: NavSection[] = [
    { label: 'Visão geral', roles: TODOS, items: [{ label: 'Início', href: '/dashboard', icon: Home, exact: true }] },
    { label: 'Leads', roles: EQUIPE, items: [{ label: 'Minha fila', href: '/fila', icon: ListChecks }, { label: 'Leads', href: '/leads', icon: Filter }, { label: 'Funil', href: '/funil', icon: LineChart }, { label: 'Comissões', href: '/comissoes', icon: Coins }] },
    { label: 'Leads', roles: ['atendente'], items: [{ label: 'Minha fila', href: '/fila', icon: ListChecks }, { label: 'Meus leads', href: '/leads', icon: Filter }] },
    { label: 'Sistema', roles: ['admin'], items: [{ label: 'Usuários', href: '/admin/usuarios', icon: KeyRound }] },
  ].filter(s => s.roles.includes(role)) as NavSection[]

  const paginas = PAGINAS.filter(p => p.roles.includes(role))
  const inicial = (nome ?? '?').trim().charAt(0).toUpperCase() || '?'

  const renderItem = (item: NavItem) => {
    const active = isActivePath(pathname, item.href, item.exact)
    const Icon = item.icon
    return (
      <li key={item.href}>
        <Link
          href={item.href}
          aria-current={active ? 'page' : undefined}
          className={cn(
            'group flex min-h-[44px] items-center gap-2.5 rounded-md px-3 py-2.5 text-dense font-medium lg:min-h-0 lg:py-2',
            active ? 'bg-accent-soft text-fg shadow-[inset_2px_0_0_var(--accent)]' : 'text-fg-muted hover:bg-surface-3 hover:text-fg',
          )}
        >
          <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-accent' : 'text-fg-subtle group-hover:text-fg')} aria-hidden />
          <span className="truncate">{item.label}</span>
        </Link>
      </li>
    )
  }

  return (
    <aside
      className={cn(
        'safe-top fixed inset-y-0 left-0 z-40 flex w-[88vw] max-w-[340px] flex-col border-r border-line bg-surface text-fg',
        'transition-transform duration-200 lg:hidden',
        isOpen ? 'translate-x-0' : '-translate-x-full',
      )}
      aria-label="Menu principal (celular)"
    >
      {/* Marca */}
      <div className="flex h-14 items-center gap-2.5 px-4">
        <Marca className="h-6 w-8 shrink-0" />
        <div className="min-w-0 leading-tight">
          <p className="text-dense font-semibold tracking-tight">Zeve Controle</p>
          <p className="text-micro text-fg-subtle">Genial · XP · BTG</p>
        </div>
        <button onClick={close} className="icon-btn ml-auto inline-flex h-9 w-9 items-center justify-center rounded-md text-fg-subtle hover:bg-surface-3 hover:text-fg lg:hidden" aria-label="Fechar menu">
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-3 pb-4 pt-2">
        {sections.filter(s => s.label === 'Visão geral').map(section => (
          <div key={section.label}>
            <Secao label={section.label} />
            <ul className="space-y-0.5">{section.items.map(renderItem)}</ul>
          </div>
        ))}

        {/* Corretora: seletor + páginas do controle */}
        {paginas.length > 0 && (
          <div>
            <Secao label="Corretora" />
            <div className="mb-2 flex rounded-md bg-surface-3 p-0.5" role="tablist" aria-label={sel.filtro ? 'Corretora: filtro desta tela' : 'Corretora'}>
              {sel.filtro && (
                <Link role="tab" aria-selected={sel.marcada == null} href={sel.href(null)}
                  className={cn('flex min-h-[40px] flex-1 items-center justify-center rounded-sm text-label font-medium', sel.marcada == null ? 'bg-surface text-fg font-semibold' : 'text-fg-muted hover:text-fg')}>
                  Todas
                </Link>
              )}
              {corretoras.map(c => {
                const ativa = c === sel.marcada
                return (
                  <Link
                    key={c}
                    role="tab"
                    aria-selected={ativa}
                    href={sel.href(c)}
                    className={cn(
                      'flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-sm text-label font-medium',
                      ativa ? 'bg-surface text-fg font-semibold' : 'text-fg-muted hover:text-fg',
                    )}
                  >
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: CORRETORA_COLOR[c] }} aria-hidden />
                    {CORRETORA_LABEL[c]}
                  </Link>
                )
              })}
            </div>
            {/* duas colunas: dez páginas em cinco linhas (oito, em quatro, para quem não é administrador) */}
            <ul className="grid grid-cols-2 gap-x-1 gap-y-0.5">
              {paginas.map(p => renderItem({ label: p.label, href: `/${slug}/${p.id}`, icon: p.icon }))}
            </ul>
          </div>
        )}

        {sections.filter(s => s.label !== 'Visão geral').map(section => (
          <div key={section.label}>
            <Secao label={section.label} />
            <ul className="grid grid-cols-2 gap-x-1 gap-y-0.5">{section.items.map(renderItem)}</ul>
          </div>
        ))}
      </nav>

      {/* Usuário */}
      <div className="sidebar-rodape border-t border-line p-3">
        <Link
          href="/perfil"
          className={cn('flex items-center gap-3 rounded-md px-2 py-2 hover:bg-surface-3', isActivePath(pathname, '/perfil') && 'bg-surface-3')}
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-label font-semibold text-accent" aria-hidden>{inicial}</div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-dense font-medium text-fg">{nome}</p>
            <p className="truncate text-micro text-fg-subtle">{ROLE_LABELS[role] ?? role}</p>
          </div>
          <ChevronRight className="h-4 w-4 text-fg-subtle" aria-hidden />
        </Link>
        {/* tema e sair moram aqui no celular: a barra do topo fica para o nome da tela e a corretora */}
        <div className="mt-2 flex items-center justify-between gap-2 px-2">
          <ThemeToggle />
          <button type="button" onClick={() => iniciarSaida(() => sair())} disabled={saindo}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-2.5 text-label font-medium text-fg-muted hover:bg-surface-3 hover:text-fg disabled:opacity-60">
            {saindo ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <LogOut className="h-4 w-4" aria-hidden />}
            Sair
          </button>
        </div>
      </div>
    </aside>
  )
}
