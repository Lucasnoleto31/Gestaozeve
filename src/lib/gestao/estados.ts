// Clientes por estado: a conta e as frases da aba Mapa da tela Clientes, e o filtro por estado da lista.
// Lucas, 22/11/2026: "Quero criar em clientes uma aba com um mapa 3D de clientes por estado".
// O estado é o campo UF do cadastro (clientes.uf). Só funções puras (testes em estados.test.ts); o
// contorno dos estados fica em src/lib/geo/contornoUf.ts e só o mapa o carrega.
import { fmtNum, fmtPct } from '@/lib/format'

export const UFS = [
  { uf: 'AC', nome: 'Acre' }, { uf: 'AL', nome: 'Alagoas' }, { uf: 'AP', nome: 'Amapá' }, { uf: 'AM', nome: 'Amazonas' },
  { uf: 'BA', nome: 'Bahia' }, { uf: 'CE', nome: 'Ceará' }, { uf: 'DF', nome: 'Distrito Federal' }, { uf: 'ES', nome: 'Espírito Santo' },
  { uf: 'GO', nome: 'Goiás' }, { uf: 'MA', nome: 'Maranhão' }, { uf: 'MT', nome: 'Mato Grosso' }, { uf: 'MS', nome: 'Mato Grosso do Sul' },
  { uf: 'MG', nome: 'Minas Gerais' }, { uf: 'PA', nome: 'Pará' }, { uf: 'PB', nome: 'Paraíba' }, { uf: 'PR', nome: 'Paraná' },
  { uf: 'PE', nome: 'Pernambuco' }, { uf: 'PI', nome: 'Piauí' }, { uf: 'RJ', nome: 'Rio de Janeiro' }, { uf: 'RN', nome: 'Rio Grande do Norte' },
  { uf: 'RS', nome: 'Rio Grande do Sul' }, { uf: 'RO', nome: 'Rondônia' }, { uf: 'RR', nome: 'Roraima' }, { uf: 'SC', nome: 'Santa Catarina' },
  { uf: 'SP', nome: 'São Paulo' }, { uf: 'SE', nome: 'Sergipe' }, { uf: 'TO', nome: 'Tocantins' },
] as const
export type Uf = (typeof UFS)[number]['uf']
export const NOME_UF = Object.fromEntries(UFS.map(e => [e.uf, e.nome])) as Record<Uf, string>
const SIGLAS = new Set<string>(UFS.map(e => e.uf))

// ' sp' → 'SP'; vazio ou fora da lista dos 27 → null
export function ufDe(v: string | null | undefined): Uf | null {
  const s = (v ?? '').trim().toUpperCase()
  return SIGLAS.has(s) ? (s as Uf) : null
}

// ── O filtro por estado da lista de clientes ─────────────────────────────────
// O valor do filtro é a sigla ('SP') ou 'sem' (quem está sem estado no cadastro)
export const SEM_UF = 'sem'
// O que veio do endereço ou do cookie: valor que não existe vira vazio (o filtro não pode ficar escondido)
export const ufDoFiltro = (v: string | null | undefined): string => (v === SEM_UF ? SEM_UF : ufDe(v) ?? '')
export const passaNoEstado = (ufDoCliente: string | null | undefined, filtro: string): boolean =>
  !filtro || (filtro === SEM_UF ? ufDe(ufDoCliente) == null : ufDe(ufDoCliente) === filtro)
export const rotuloDoEstado = (filtro: string): string => (filtro === SEM_UF ? 'Sem estado no cadastro' : NOME_UF[filtro as Uf] ?? filtro)

// ── A conta ──────────────────────────────────────────────────────────────────
// O que a conta precisa de cada cliente da lista da corretora (função clientes_lista do banco)
export type ClienteDoEstado = { uf: string | null; situacao: string; receita_mes: number }
export type Soma = { clientes: number; operaram: number; receita: number }
export type LinhaEstado = Soma & { uf: Uf; nome: string }
export type PorEstado = {
  estados: LinhaEstado[]   // os 27: quem tem mais clientes primeiro (no empate, quem tem mais operando e depois o nome)
  total: Soma              // a base inteira da corretora, com e sem estado
  semEstado: Soma          // quem está sem UF no cadastro (ou com uma UF que não existe)
  comCliente: number       // quantos estados têm pelo menos um cliente
}

const zero = (): Soma => ({ clientes: 0, operaram: 0, receita: 0 })

// "Operaram" = giraram no mês de referência (a situação Ativo, a mesma conta dos cartões da lista)
export function clientesPorEstado(rows: ClienteDoEstado[]): PorEstado {
  const por = new Map<Uf, Soma>(UFS.map(e => [e.uf, zero()]))
  const total = zero(), semEstado = zero()
  for (const c of rows) {
    const uf = ufDe(c.uf)
    const operou = c.situacao === 'Ativo' ? 1 : 0
    const receita = Number.isFinite(c.receita_mes) ? c.receita_mes : 0
    for (const s of [total, uf ? por.get(uf)! : semEstado]) { s.clientes++; s.operaram += operou; s.receita += receita }
  }
  const estados = UFS.map(e => ({ ...e, ...por.get(e.uf)! }))
    .sort((a, b) => b.clientes - a.clientes || b.operaram - a.operaram || a.nome.localeCompare(b.nome, 'pt-BR'))
  return { estados, total, semEstado, comCliente: estados.filter(e => e.clientes > 0).length }
}

// ── As frases ────────────────────────────────────────────────────────────────
const parte = (n: number, total: number) => fmtPct(total > 0 ? (n / total) * 100 : 0, 0)

// A resposta da aba em uma frase e a linha de apoio. `deQuem` = de quem são os clientes: "da Genial", "do BTG" ou, com um
// parceiro escolhido, "de Fabio Ferron na Genial"; `mes` = "nov/26".
export function frasesDoMapa({ por, deQuem, mes }: { por: PorEstado; deQuem: string; mes: string }): { frase: string; apoio: string | null } {
  const { estados, total, comCliente } = por
  if (total.clientes === 0) return { frase: `Ainda não há clientes ${deQuem}.`, apoio: null }
  if (comCliente === 0) {
    return {
      frase: total.clientes === 1 ? `O único cliente ${deQuem} está sem estado no cadastro.` : `Nenhum dos ${fmtNum(total.clientes)} clientes ${deQuem} tem o estado no cadastro.`,
      apoio: 'O estado vem do campo UF da ficha do cliente.',
    }
  }
  const [a, b, c] = estados.filter(e => e.clientes > 0)
  let frase: string
  if (!b) {
    frase = `${a.nome} é o único estado com cliente ${deQuem}: ${fmtNum(a.clientes)} de ${fmtNum(total.clientes)}.`
  } else if (b.clientes === a.clientes) {
    frase = `${a.nome} e ${b.nome} têm ${fmtNum(a.clientes)} ${a.clientes === 1 ? 'cliente' : 'clientes'} cada, dos ${fmtNum(total.clientes)} ${deQuem}.`
  } else {
    const soma = a.clientes + b.clientes + (c?.clientes ?? 0)
    frase = `${a.nome} tem ${fmtNum(a.clientes)} dos ${fmtNum(total.clientes)} clientes ${deQuem} (${parte(a.clientes, total.clientes)}). `
      + `Com ${c ? `${b.nome} e ${c.nome}` : b.nome}, são ${fmtNum(soma)} (${parte(soma, total.clientes)}).`
  }
  // quem operou no mês: o estado que lidera (pode não ser o que tem mais clientes)
  const porOperaram = [...estados].sort((x, y) => y.operaram - x.operaram)
  const [p, q] = porOperaram
  const operaram = total.operaram === 0 ? `Ninguém operou em ${mes}.`
    : p.operaram === 0 ? `Em ${mes} ${total.operaram === 1 ? 'operou 1 cliente, sem' : `operaram ${fmtNum(total.operaram)}, nenhum com`} estado no cadastro.`
    : total.operaram === 1 ? `Em ${mes} operou 1 cliente (${p.nome}).`
    : q.operaram === p.operaram ? `Em ${mes} operaram ${fmtNum(total.operaram)}; ${p.nome} e ${q.nome} lideram com ${fmtNum(p.operaram)} cada.`
    : `Em ${mes} operaram ${fmtNum(total.operaram)}, e ${p.nome} lidera com ${fmtNum(p.operaram)}.`
  const onde = comCliente === UFS.length ? 'Há clientes nos 27 estados.' : comCliente === 1 ? '' : `Há clientes em ${fmtNum(comCliente)} dos 27 estados.`
  return { frase, apoio: [onde, operaram].filter(Boolean).join(' ') }
}

// A linha do estado escolhido no mapa: "485 clientes (29% da base) · 47 operaram em nov/26 · R$ 26.659 de receita".
// `deQue` = de que total é a parte: "da base" ou, com um parceiro escolhido, "do parceiro".
export function resumoDoEstado(e: Soma, total: Soma, mes: string, deQue = 'da base'): string {
  if (e.clientes === 0) return 'Nenhum cliente.'
  // estado pequeno: uma casa, para não virar "0% da base"
  const pct = total.clientes > 0 ? (e.clientes / total.clientes) * 100 : 0
  const partes = [`${fmtNum(e.clientes)} ${e.clientes === 1 ? 'cliente' : 'clientes'} (${fmtPct(pct, pct < 10 ? 1 : 0)} ${deQue})`]
  partes.push(e.operaram ? `${fmtNum(e.operaram)} ${e.operaram === 1 ? 'operou' : 'operaram'} em ${mes}` : `nenhum operou em ${mes}`)
  if (e.receita > 0) partes.push(`${e.receita.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })} de receita`)
  return partes.join(' · ')
}
