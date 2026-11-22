// De qual parceiro é cada cliente de uma corretora, para filtrar a lista de Clientes e o mapa por estado.
// Lucas, 22/11/2026: "Coloca também filtro por parceiro, exemplo o parceiro Fábio Ferron tem x clientes em
// cada estado".
//
// A regra é a da carteira que a tela Comissões mostra (função comissao_base do banco) para os parceiros de
// fora: o cliente é do parceiro marcado no campo Parceiro da ficha e do parceiro do código do assessor da
// conta. No mês em que o cliente tem lista de parceiros em vigor (S61, parceirosCliente.ts), vale só a
// lista. Conferido em 22/11/2026 contra comissao_carteira_mes: mesma contagem para todos os parceiros com
// participação (a diferença fica só nos clientes com lista, que a função do banco não conhece).
// Só funções puras (testes em parceiroDoCliente.test.ts).
import { normTexto } from '@/lib/texto'
import { emVigor, type ParceiroDoCliente } from './parceirosCliente'

export type ClienteComParceiro = { cliente_id: string; parceiro: string | null; assessor_nome: string | null }
export type FontesDeParceiro = {
  doCodigo: Map<string, string>     // nome do assessor (normTexto) → parceiro do código (assessores.parceiro)
  listas: ParceiroDoCliente[]       // as listas de parceiros dos clientes da corretora (cliente_parceiros)
  mes: string                       // o mês da tela ('AAAA-MM-01'): a lista vale no mês em que está em vigor
}

const mesmo = (a: string, b: string) => normTexto(a) === normTexto(b)

// Devolve a função que diz os parceiros de um cliente (nomes como estão gravados, sem repetir)
export function parceirosDe(fontes: FontesDeParceiro): (c: ClienteComParceiro) => string[] {
  const daLista = new Map<string, string[]>()
  for (const l of fontes.listas) {
    if (!emVigor(l, fontes.mes) || !l.parceiro.trim()) continue
    const nomes = daLista.get(l.cliente_id) ?? []
    if (!nomes.some(n => mesmo(n, l.parceiro))) nomes.push(l.parceiro.trim())
    daLista.set(l.cliente_id, nomes)
  }
  return c => {
    const lista = daLista.get(c.cliente_id)
    if (lista) return lista
    const nomes: string[] = []
    const daFicha = (c.parceiro ?? '').trim()
    if (daFicha) nomes.push(daFicha)
    const doCodigo = fontes.doCodigo.get(normTexto(c.assessor_nome))?.trim()
    if (doCodigo && !nomes.some(n => mesmo(n, doCodigo))) nomes.push(doCodigo)
    return nomes
  }
}

// Por cliente, os parceiros dele entre os que podem ser filtrados (`permitidos` = quem tem participação
// cadastrada), com a grafia de `permitidos`. Só entra quem tem algum: o campo Parceiro das fichas também
// guarda origens ("Direto", "Indicação", "Instagram"), que não são parceiro e ficam de fora.
export function parceirosPorCliente(clientes: ClienteComParceiro[], fontes: FontesDeParceiro, permitidos: string[]): Record<string, string[]> {
  const grafia = new Map(permitidos.map(p => [normTexto(p), p.trim()]))
  const de = parceirosDe(fontes)
  const out: Record<string, string[]> = {}
  for (const c of clientes) {
    const nomes = [...new Set(de(c).map(n => grafia.get(normTexto(n))).filter((n): n is string => !!n))]
    if (nomes.length) out[c.cliente_id] = nomes
  }
  return out
}

// O cliente é do parceiro? (`nomes` = os parceiros do cliente, de parceirosPorCliente)
export const ehDoParceiro = (nomes: readonly string[] | undefined, parceiro: string): boolean => !!nomes && nomes.some(n => mesmo(n, parceiro))

// Quantos clientes cada parceiro tem, do maior para o menor (no empate, por nome)
export function contarPorParceiro(porCliente: Record<string, string[]>): { nome: string; clientes: number }[] {
  const conta = new Map<string, number>()
  for (const nomes of Object.values(porCliente)) for (const n of nomes) conta.set(n, (conta.get(n) ?? 0) + 1)
  return [...conta].map(([nome, clientes]) => ({ nome, clientes })).sort((a, b) => b.clientes - a.clientes || a.nome.localeCompare(b.nome, 'pt-BR'))
}

// O parceiro escolhido no endereço (?parceiro=), com a grafia da lista; nome que não está na lista vira nulo
export const parceiroEscolhido = (valor: string | null | undefined, opcoes: { nome: string }[]): string | null =>
  (valor && opcoes.find(o => mesmo(o.nome, valor))?.nome) || null
