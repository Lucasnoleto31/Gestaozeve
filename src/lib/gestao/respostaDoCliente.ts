// Ativação › Ativados: o quadro "Contatos do mês: resposta do cliente" (S69). É o lado de leitura do campo
// Resultado do contato (Lucas, 29/11/2026: "um campo opcional 'Resultado' com lista fechada"): de todos os
// contatos com cliente registrados no mês na corretora, quantos tiveram cada resultado e quantos ficaram sem
// ("não informado", que é o registro com um clique). As colunas são quem era o responsável pela ativação do
// cliente no dia do contato, não quem registrou: a regra do resultado por pessoa da aba ("O resultado por
// pessoa [...] é pelo responsável pela ativação do cliente, não por quem estava logado").
// Só funções puras (testes em respostaDoCliente.test.ts); quem lê o banco é consultasResposta.ts.
import { normTexto } from '@/lib/texto'
import { grupoDoResponsavel, type ResponsavelNaData, type TipoDeGrupo } from './ativacao'
import { RESULTADOS_DO_CONTATO, type ResultadoDoContato } from './origens'

export type ContatoDoMes = { resultado: ResultadoDoContato | null; responsavel: ResponsavelNaData }
export type ColunaDeResposta = { chave: string; nome: string; tipo: TipoDeGrupo | 'outros'; total: number }
// `codigo` null = a linha "Não informado"; `porColuna` segue a ordem das colunas
export type LinhaDeResposta = { codigo: ResultadoDoContato | null; rotulo: string; porColuna: number[]; total: number }
export type QuadroDeRespostas = { colunas: ColunaDeResposta[]; linhas: LinhaDeResposta[]; total: number; informados: number }

export const ROTULO_NAO_INFORMADO = 'Não informado'
// "No máximo 7 colunas" (DESIGN.md §4.1): o resultado, até 5 grupos de responsável e o total. Com mais
// grupos que isso, ficam os 4 com mais contatos e os demais somam em "outros".
export const MAX_COLUNAS_DE_RESPONSAVEL = 5

// As linhas são sempre as mesmas oito (os sete resultados, na ordem da lista, e "Não informado"); "Respondeu"
// (S73) só entra quando houve algum no mês, para o quadro ficar como era antes da S73. As colunas
// são as de quem teve contato no mês: as pessoas primeiro (quem tem mais contatos na frente), depois "sem
// responsável" e "não registrado", os mesmos grupos do resultado por responsável da aba.
export function quadroDeRespostas(contatos: readonly ContatoDoMes[], maxColunas = MAX_COLUNAS_DE_RESPONSAVEL): QuadroDeRespostas {
  type Soma = { chave: string; nome: string; tipo: TipoDeGrupo; total: number; por: Map<ResultadoDoContato | null, number> }
  const grupos = new Map<string, Soma>()
  for (const c of contatos) {
    const g = grupoDoResponsavel(c.responsavel)
    const chave = g.tipo === 'nome' ? `nome:${normTexto(g.grupo)}` : g.tipo
    let s = grupos.get(chave)
    if (!s) { s = { chave, nome: g.grupo, tipo: g.tipo, total: 0, por: new Map() }; grupos.set(chave, s) }
    s.total++
    s.por.set(c.resultado, (s.por.get(c.resultado) ?? 0) + 1)
  }
  const ordem: Record<TipoDeGrupo, number> = { nome: 0, sem: 1, nao_registrado: 2 }
  const naTela = (a: Soma, b: Soma) => ordem[a.tipo] - ordem[b.tipo] || b.total - a.total || a.nome.localeCompare(b.nome, 'pt-BR')
  let aVista = [...grupos.values()], outros: Soma[] = []
  if (aVista.length > maxColunas) {
    const porTamanho = [...aVista].sort((a, b) => b.total - a.total || naTela(a, b))
    aVista = porTamanho.slice(0, maxColunas - 1)
    outros = porTamanho.slice(maxColunas - 1)
  }
  aVista.sort(naTela)
  const colunas: ColunaDeResposta[] = aVista.map(s => ({ chave: s.chave, nome: s.nome, tipo: s.tipo, total: s.total }))
  if (outros.length) colunas.push({ chave: 'outros', nome: 'outros', tipo: 'outros', total: outros.reduce((n, s) => n + s.total, 0) })
  const linha = (codigo: ResultadoDoContato | null, rotulo: string): LinhaDeResposta => {
    const porColuna = aVista.map(s => s.por.get(codigo) ?? 0)
    if (outros.length) porColuna.push(outros.reduce((n, s) => n + (s.por.get(codigo) ?? 0), 0))
    return { codigo, rotulo, porColuna, total: porColuna.reduce((a, b) => a + b, 0) }
  }
  const naoInformado = linha(null, ROTULO_NAO_INFORMADO)
  const porResultado = RESULTADOS_DO_CONTATO.map(r => linha(r.codigo, r.rotulo)).filter(l => l.codigo !== 'respondeu' || l.total > 0)
  return {
    colunas, linhas: [...porResultado, naoInformado],
    total: contatos.length, informados: contatos.length - naoInformado.total,
  }
}
