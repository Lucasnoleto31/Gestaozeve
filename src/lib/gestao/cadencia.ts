// Ativação › a cadência de não resposta. Pedido de 07/12/2026, aprovado em 08/12 ("Pode aplicar"):
// "Quando o resultado for 'chamou e não respondeu', agendar o próximo contato assim, contando a partir da
// última tentativa: 1ª tentativa sem resposta: próximo contato em 3 dias; 2ª: em 7 dias; 3ª: em 14 dias; 4ª:
// em 21 dias; 5ª: em 28 dias; 6ª: em 35 dias; 7ª: em 42 dias; e assim por diante, somando +7 dias a cada nova
// tentativa sem resposta. Se o cliente voltar a girar ou responder, zera a cadência."
// O que o resumo aprovado acrescentou: dias corridos, e o dia que cair no sábado ou no domingo passa para a
// segunda; conta uma tentativa por dia; o retorno combinado na ficha continua valendo por cima (quandoChamar,
// em chamarHoje.ts); e o contato sem resultado (a automação e os antigos) não conta como tentativa nem zera a
// cadência (decisão 3a). Tentativa, aqui, é o contato com resultado. "Voltar a girar" é a rodada nova: os
// contatos de antes do corte da rodada (corteDaRodada, em ativacao.ts) não entram.
// Só funções puras (testes em cadencia.test.ts).
import { ehDiaUtil } from './contatos'
import { somarDias } from './meses'
import type { ResultadoDoContato } from './origens'

export const DIAS_DEPOIS_DA_PRIMEIRA = 3   // depois da 1ª tentativa sem resposta
export const DIAS_POR_TENTATIVA = 7        // da 2ª em diante: 7, 14, 21… (+7 a cada nova)

// Quantos dias corridos depois da última tentativa, com `n` tentativas sem resposta seguidas (n ≥ 1)
export const diasDaCadencia = (n: number): number => (n <= 1 ? DIAS_DEPOIS_DA_PRIMEIRA : DIAS_POR_TENTATIVA * (n - 1))

// Sábado e domingo passam para a segunda (feriado conta como dia útil, como no sistema inteiro)
export function paraDiaUtil(iso: string): string {
  let dia = iso.slice(0, 10)
  for (let voltas = 3; !ehDiaUtil(dia) && voltas > 0; voltas--) dia = somarDias(dia, 1)
  return dia
}

// O dia do próximo contato: a última tentativa mais os dias da cadência, passado para o dia útil
export const diaDaCadencia = (ultima: string, n: number): string => paraDiaUtil(somarDias(ultima.slice(0, 10), diasDaCadencia(n)))

// A última tentativa da rodada: o dia do contato, o instante em que foi gravado (created_at) e o resultado
export type Tentativa = { dia: string; em: string | null; resultado: ResultadoDoContato }
export type Cadencia = {
  semResposta: number              // tentativas sem resposta seguidas no fim da rodada (0 = respondeu por último, ou nenhuma tentativa)
  ultimaTentativa: Tentativa | null
}
export const SEM_CADENCIA: Cadencia = { semResposta: 0, ultimaTentativa: null }

export type ContatoDaCadencia = { data: string; resultado: ResultadoDoContato | null; criadoEm?: string | null }

// As tentativas da rodada (contatos com resultado depois do `corte`), uma por dia: no mesmo dia vale a
// gravada por último (a lista vem na ordem da gravação; com o instante, vale o mais novo). Do fim para trás,
// quantas seguidas foram "sem resposta": qualquer outro resultado (respondeu, vai operar, dúvida, não quer…)
// zera a contagem.
export function cadenciaDaRodada(contatos: readonly ContatoDaCadencia[], corte: string | null): Cadencia {
  const porDia = new Map<string, Tentativa>()
  for (const c of contatos) {
    if (!c.resultado) continue
    const dia = c.data.slice(0, 10)
    if (corte != null && dia <= corte) continue
    const atual = porDia.get(dia), em = c.criadoEm ?? null
    if (!atual || em == null || atual.em == null || em >= atual.em) porDia.set(dia, { dia, em, resultado: c.resultado })
  }
  const dias = [...porDia.values()].sort((a, b) => a.dia.localeCompare(b.dia))
  let semResposta = 0
  for (const t of dias) semResposta = t.resultado === 'sem_resposta' ? semResposta + 1 : 0
  return { semResposta, ultimaTentativa: dias[dias.length - 1] ?? null }
}

// A cadência depois de uma tentativa registrada agora (a tela atualiza antes de o servidor responder; a
// lista seguinte do servidor confirma). Sem resultado, nada muda (decisão 3a). Uma tentativa por dia: se já
// havia tentativa hoje, ela é trocada pela nova.
export function aposTentativa(c: Cadencia, resultado: ResultadoDoContato | null, hoje: string, em: string | null = null): Cadencia {
  if (!resultado) return c
  const jaHoje = c.ultimaTentativa?.dia === hoje
  const antes = jaHoje ? (c.ultimaTentativa?.resultado === 'sem_resposta' ? c.semResposta - 1 : 0) : c.semResposta
  return { semResposta: resultado === 'sem_resposta' ? Math.max(0, antes) + 1 : 0, ultimaTentativa: { dia: hoje, em, resultado } }
}
