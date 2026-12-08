// Origem / parceiro escolhido em lista (Lucas, 17/11/2026: "quando for colocar o parceiro coloque para
// selecionarmos o Parceiro, por exemplo Atual Capital, Fabio Ferron, ao invés de digitar"). O campo continua
// um só e em texto (leads.origem e cliente_corretora.parceiro). A lista tem dois grupos: os parceiros, que
// são quem recebe do escritório (comissionados e com participação na receita), e as origens que já estão
// em uso (hero, Instagram…). Um nome digitado diferente do cadastro deixava o cliente fora da conta do
// parceiro; pela lista o nome sai sempre igual. Tudo casa sem acento nem caixa.
import { normTexto } from '@/lib/texto'

export type OpcoesOrigem = { parceiros: string[]; origens: string[] }

export const OPCOES_ORIGEM_VAZIAS: OpcoesOrigem = { parceiros: [], origens: [] }

// parceiros = nomes de quem recebe; emUso = o que está escrito hoje nos leads e nas fichas (um item por
// registro, para a origem mais usada vir primeiro e valer a grafia mais comum de cada uma)
export function opcoesDeOrigem(parceiros: string[], emUso: (string | null | undefined)[]): OpcoesOrigem {
  const nomes = new Map<string, string>()
  for (const p of parceiros) {
    const n = p.trim()
    if (n && !nomes.has(normTexto(n))) nomes.set(normTexto(n), n)
  }
  const grafias = new Map<string, Map<string, number>>()
  for (const v of emUso) {
    const n = (v ?? '').trim()
    if (!n) continue
    const k = normTexto(n)
    if (nomes.has(k)) continue
    let g = grafias.get(k)
    if (!g) { g = new Map(); grafias.set(k, g) }
    g.set(n, (g.get(n) ?? 0) + 1)
  }
  const origens = [...grafias.values()]
    .map(g => ({
      nome: [...g.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))[0][0],
      total: [...g.values()].reduce((s, n) => s + n, 0),
    }))
    .sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }))
    .map(o => o.nome)
  return { parceiros: [...nomes.values()].sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' })), origens }
}

export type OrigemNaLista = { grupo: 'vazio' | 'parceiro' | 'origem' | 'fora'; valor: string }

// Onde um valor gravado está na lista, já com a grafia da lista ("atual capital" → "Atual Capital").
// 'fora' = texto escrito antes da lista que não é parceiro nem origem em uso: continua valendo.
export function origemNaLista(valor: string | null | undefined, op: OpcoesOrigem): OrigemNaLista {
  const v = (valor ?? '').trim()
  if (!v) return { grupo: 'vazio', valor: '' }
  const k = normTexto(v)
  const p = op.parceiros.find(x => normTexto(x) === k)
  if (p) return { grupo: 'parceiro', valor: p }
  const o = op.origens.find(x => normTexto(x) === k)
  if (o) return { grupo: 'origem', valor: o }
  return { grupo: 'fora', valor: v }
}

// ── Motivo da perda em lista ────────────────────────────────────────────────
// Os mesmos motivos estavam escritos de dezenas de jeitos ("mesa proprietária" de pelo menos sete). A lista
// cobre os que mais aparecem; "Outro" abre o texto. O campo continua em texto (leads.motivo_perda) e o que
// já está gravado não muda.
export const MOTIVOS_PERDA = ['Sem resposta', 'Mesa proprietária', 'Sem interesse', 'Número incorreto', 'Bloqueou no WhatsApp', 'Parou de operar'] as const
export const OUTRO_MOTIVO = 'Outro'

// O motivo gravado, visto pela lista: um dos motivos (com a grafia da lista) ou "Outro" com o texto
export function motivoNaLista(valor: string | null | undefined): { escolha: string; texto: string } {
  const v = (valor ?? '').trim()
  if (!v) return { escolha: '', texto: '' }
  const m = MOTIVOS_PERDA.find(x => normTexto(x) === normTexto(v))
  return m ? { escolha: m, texto: '' } : { escolha: OUTRO_MOTIVO, texto: v }
}

// ── Motivo do Perdido de cliente (página Ativação) ──────────────────────────
// Lucas, 23/11/2026: "Pede o motivo (lista curta mais texto livre, no padrão do Perdido de Leads)". A lista
// é outra porque o caso é outro: aqui o cliente já tem conta e não responde ou não quer operar. "Parou de
// operar" não entra (é justamente quem está na lista para chamar). O texto livre continua em "Outro".
export const MOTIVOS_PERDIDO_CLIENTE = ['Sem resposta', 'Número incorreto', 'Bloqueou no WhatsApp', 'Sem interesse', 'Mesa proprietária'] as const

// O mesmo que motivoNaLista, para uma lista qualquer de motivos (o seletor MotivoPerda recebe a lista)
export function motivoEntre(valor: string | null | undefined, motivos: readonly string[]): { escolha: string; texto: string } {
  const v = (valor ?? '').trim()
  if (!v) return { escolha: '', texto: '' }
  const m = motivos.find(x => normTexto(x) === normTexto(v))
  return m ? { escolha: m, texto: '' } : { escolha: OUTRO_MOTIVO, texto: v }
}

// ── Resultado do contato com o cliente (S69) ────────────────────────────────
// Lucas, 29/11/2026: "Ao registrar contato, um campo opcional 'Resultado' com lista fechada: Sem resposta ·
// Respondeu, vai operar · Dúvida ou problema na plataforma ou no robô · Sem margem agora · Parou por
// prejuízo · Não quer operar · Número incorreto. Começa em 'não informado'". O que vai para o banco é o
// código (cliente_contatos.resultado; a mesma lista está na regra da S69). `rotulo` = o texto do pedido,
// para o seletor e a janela; `curto` = o que cabe na linha da lista e no histórico da ficha. Contato sem
// resultado continua valendo: é o registro com um clique.
export const RESULTADOS_DO_CONTATO = [
  { codigo: 'sem_resposta', rotulo: 'Sem resposta', curto: 'sem resposta' },
  // S73 (botão "Respondeu" da fila do dia): respondeu, sem dizer mais; os detalhes abaixo continuam opcionais
  { codigo: 'respondeu', rotulo: 'Respondeu', curto: 'respondeu' },
  { codigo: 'vai_operar', rotulo: 'Respondeu, vai operar', curto: 'vai operar' },
  { codigo: 'duvida', rotulo: 'Dúvida ou problema na plataforma ou no robô', curto: 'dúvida ou problema' },
  { codigo: 'sem_margem', rotulo: 'Sem margem agora', curto: 'sem margem agora' },
  { codigo: 'prejuizo', rotulo: 'Parou por prejuízo', curto: 'parou por prejuízo' },
  { codigo: 'nao_quer', rotulo: 'Não quer operar', curto: 'não quer operar' },
  { codigo: 'numero_incorreto', rotulo: 'Número incorreto', curto: 'número incorreto' },
] as const
export type ResultadoDoContato = (typeof RESULTADOS_DO_CONTATO)[number]['codigo']
export const TEXTO_NAO_INFORMADO = 'não informado'

// O código como veio do banco ou do navegador: um da lista, ou null (vazio, ou um código que a lista não tem)
export const resultadoValido = (v: unknown): ResultadoDoContato | null =>
  RESULTADOS_DO_CONTATO.find(r => r.codigo === v)?.codigo ?? null
export const rotuloDoResultado = (codigo: ResultadoDoContato): string => RESULTADOS_DO_CONTATO.find(r => r.codigo === codigo)!.rotulo
export const resultadoCurto = (codigo: ResultadoDoContato): string => RESULTADOS_DO_CONTATO.find(r => r.codigo === codigo)!.curto
// "Respondeu" só existe com a S73 no banco: antes dela, os seletores mostram os sete de sempre (o que já está
// gravado num contato aparece sempre)
export const resultadosParaEscolher = (comRespondeu: boolean, atual: ResultadoDoContato | null = null) =>
  RESULTADOS_DO_CONTATO.filter(r => comRespondeu || r.codigo !== 'respondeu' || r.codigo === atual)

// O motivo com que o "Perdido" da Ativação já abre quando o resultado que vale é um destes dois. Só vale o
// que está em MOTIVOS_PERDIDO_CLIENTE (se o motivo sair da lista, o seletor volta a abrir vazio). "Não quer
// operar" casa com "Sem interesse", o motivo da lista que quer dizer isso.
const MOTIVO_DO_RESULTADO: Partial<Record<ResultadoDoContato, string>> = { numero_incorreto: 'Número incorreto', nao_quer: 'Sem interesse' }
export function motivoDoResultado(codigo: ResultadoDoContato | null | undefined): string {
  const motivo = codigo ? MOTIVO_DO_RESULTADO[codigo] : undefined
  return MOTIVOS_PERDIDO_CLIENTE.find(m => m === motivo) ?? ''
}
