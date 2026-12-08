// Ativação › a lista de hoje. Lucas, 29/11/2026: "A página ativação a Milena disse que tem dificuldades e
// não entende, e muitas vezes acaba chamando o mesmo lead. Melhore ela pensando no dia-dia do atendimento da
// Milena e conversão para fazer os clientes realizar a primeira operação."
// O que os dados mostraram (BTG, 29/11): a lista dela dava a volta inteira em 4 dias úteis e punha em cima
// quem esperava há mais tempo; o contato rende 7,7 % até o terceiro e 2,8 % do quinto em diante; 74 % das
// primeiras operações saem em até 7 dias da migração e nenhuma depois de 30. Daí as três decisões daqui:
//  1. cada cliente tem um dia de "chamar de novo", calculado na hora (nada é gravado): 3 dias úteis depois
//     do contato até o terceiro, 5 do quarto em diante; o retorno combinado na ficha (S59) vale no lugar;
//  2. a lista se divide em Chamar hoje · Já chamados · Para decidir (5 contatos ou mais e mais de 30 dias
//     sem operar: marcar como perdido ou combinar um retorno) e, à parte, a base antiga sem contato;
//  3. dentro de Chamar hoje, a conta mais nova vem primeiro.
// Ele aprovou trocar a ordem e os cartões de 23/11 por isto ("1. A"). A automação "chama os do card chamar
// hoje" e registra pelo botão "Registrar contato"; cada linha dela é "qualquer dia com conversa", e por isso
// o grupo de quem já tem muitos contatos se chama "Para decidir", nunca "sem resposta".
// O contato feito fora desta lista (o mesmo cadastro na outra corretora, ou pela tela de Leads depois da
// migração: 12 cadastros estavam nas duas listas e 17 clientes do BTG tinham contato no lead) SÓ SEGURA: adia
// o dia de chamar de novo, para a lista não mandar chamar hoje quem acabou de ser chamado por outro
// caminho. Não entra na contagem da rodada (contatosDaRodada não muda), não põe ninguém em Para decidir e
// não tira ninguém da base antiga.
// O resultado do contato (S69, 29/11/2026: "um campo opcional 'Resultado' com lista fechada") entra na regra
// em dois pontos, e só para quem tem resultado informado (antes da S69, ninguém): muda a espera até chamar de
// novo, e "não quer operar" e "número incorreto" levam o cliente para Para decidir. O retorno combinado
// continua mandando em tudo, e a contagem dos contatos da rodada não muda.
// A cadência de não resposta (S73, pedido de 07/12/2026: "1ª tentativa sem resposta: próximo contato em 3
// dias; 2ª: em 7 dias; 3ª: em 14 dias [...] e assim por diante, somando +7 dias"): quando a última tentativa
// (contato com resultado) foi "sem resposta", o dia de chamar de novo é o da cadência (cadencia.ts), aqui e na
// fila do dia. "A mesma data vale na aba Para chamar: quem está esperando a cadência sai de 'Chamar hoje' até
// o dia dele, também para a automação." Sem a S73 as linhas chegam sem cadência e nada disso muda.
// Só funções puras (testes em chamarHoje.test.ts); quem lê o banco é consultasAtivacao.ts.
import { CORRETORA_LABEL, isCorretora, type Corretora } from '@/lib/corretoras'
import { fmtNum } from '@/lib/format'
import { normTexto } from '@/lib/texto'
import { atendenteDoContato, diaComSemana, ehDiaUtil, rotuloDia } from './contatos'
import { diasEntre, ehIso, somarDias } from './meses'
import {
  FILTRO_SEM, FILTRO_TODOS, GRUPOS_DA_LISTA, ONDE_LEAD, SEM_RESPONSAVEL_PELA_ATIVACAO, aposContato, nomeNoFiltro, temContatoHoje,
  type GrupoDaLista, type LinhaParaChamar, type TipoNaLista,
} from './ativacao'
import { resultadoCurto, type ResultadoDoContato } from './origens'
import { aposTentativa, diaDaCadencia } from './cadencia'

// ── Os prazos ───────────────────────────────────────────────────────────────
export const ESPERA_ATE_O_TERCEIRO = 3     // dias úteis entre um contato e o seguinte, até o terceiro contato
export const ESPERA_DO_QUARTO = 5          // do quarto contato em diante
export const CONTATOS_PARA_DECIDIR = 5     // com tantos contatos na rodada…
export const DIAS_PARA_DECIDIR = 30        // …e mais de tantos dias sem operar, o cliente pede uma decisão
export const DIAS_CONTA_NOVA = 14          // conta migrada há até tantos dias é "conta nova"
// Quem nunca foi chamado e está parado há mais tempo que isto é base antiga, não trabalho de hoje: na
// Genial, 1.381 dos 1.383 da lista nunca tiveram contato e 708 migraram há mais de um ano.
export const DIAS_BASE_ANTIGA: Record<TipoNaLista, number> = { nunca: 60, parou: 90, queda: 90 }
// S69: a espera quando o contato tem resultado informado, em dias úteis contados do dia em que o resultado foi
// informado. Quem respondeu que vai operar é chamado de novo logo, para conferir; a dúvida ou o problema, no
// dia útil seguinte; quem está sem margem ou parou por prejuízo, só depois de duas semanas. "Sem resposta" e
// o contato sem resultado ficam na espera de sempre (esperaDepoisDe, contada do último contato); com a S73,
// "sem resposta" segue a cadência (quandoChamar). "Respondeu" (S73, sem detalhe): 3 dias úteis, como ficou no
// resumo aprovado em 08/12 ("Ele volta a ser chamado em 3 dias úteis, ou no retorno que a Milena combinar").
export const ESPERA_DO_RESULTADO: Partial<Record<ResultadoDoContato, number>> = { respondeu: 3, vai_operar: 2, duvida: 1, sem_margem: 10, prejuizo: 10 }
// Com estes dois não há por que insistir: o cliente vai para Para decidir, seja qual for a contagem
export const RESULTADOS_PARA_DECIDIR: readonly ResultadoDoContato[] = ['nao_quer', 'numero_incorreto']

export const ROTULO_DO_GRUPO: Record<GrupoDaLista, string> = {
  hoje: 'Chamar hoje', chamados: 'Já chamados', decidir: 'Para decidir', antiga: 'Base antiga sem contato',
}
// O que cada grupo quer dizer, na linha que abre o grupo dentro da lista
export const APOIO_DO_GRUPO: Record<GrupoDaLista, string> = {
  hoje: 'a conta mais nova em cima',
  chamados: 'cada linha diz o dia de chamar de novo',
  decidir: `${CONTATOS_PARA_DECIDIR} contatos ou mais e mais de ${DIAS_PARA_DECIDIR} dias sem operar: saíram de Chamar hoje. Marque como perdido ou, se a conversa continua, combine o retorno na ficha`,
  antiga: `sem contato registrado: migraram há mais de ${DIAS_BASE_ANTIGA.nunca} dias ou pararam há mais de ${DIAS_BASE_ANTIGA.parou}`,
}
// Com o resultado do contato no banco (S69), Para decidir tem a segunda entrada e o retorno também se combina
// pela linha. Sem a S69 valem os textos de cima, como sempre foram.
export const APOIO_DE_DECIDIR_COM_RESULTADO = `${CONTATOS_PARA_DECIDIR} contatos ou mais e mais de ${DIAS_PARA_DECIDIR} dias sem operar, ou o cliente disse que não quer operar, ou o número está incorreto: saíram de Chamar hoje. Marque como perdido ou combine o retorno, pelo resultado do contato ou na ficha`
export const apoioDoGrupo = (g: GrupoDaLista, comResultado: boolean): string =>
  (comResultado && g === 'decidir' ? APOIO_DE_DECIDIR_COM_RESULTADO : APOIO_DO_GRUPO[g])

// "Dias úteis" é o do sistema inteiro: segunda a sexta, sem lista de feriados (o feriado conta como dia útil).
// Data que não é data (o campo da ficha aceita ano digitado com dois dígitos, "0026-11-27") volta como veio:
// o dia fica vencido e a linha cai em Chamar hoje, em vez de a conta rodar para sempre.
export function somarDiasUteis(iso: string, n: number): string {
  let dia = iso.slice(0, 10)
  if (!ehIso(dia) || dia < '1000-01-01' || Number.isNaN(new Date(dia + 'T12:00:00').getTime())) return dia
  let faltam = n
  for (let voltas = 7 * n + 7; faltam > 0 && voltas > 0; voltas--) { dia = somarDias(dia, 1); if (ehDiaUtil(dia)) faltam-- }
  return dia
}
// A espera depois do contato de número `contatos` (o primeiro, o segundo…)
export const esperaDepoisDe = (contatos: number): number => (contatos >= 4 ? ESPERA_DO_QUARTO : ESPERA_ATE_O_TERCEIRO)

// ── Quando chamar ───────────────────────────────────────────────────────────
export type QuandoChamar = {
  grupo: GrupoDaLista
  ultimo: string | null      // o último contato conhecido: o da rodada nesta corretora ou o de fora, o mais novo
  deFora: boolean            // o último foi feito fora desta lista (outra corretora ou tela de Leads)
  retorno: string | null     // retorno combinado que ainda vale (posterior ao último contato)
  chamarEm: string | null    // o dia de chamar de novo; null = nunca chamado por aqui, ou o grupo não tem data (decidir, antiga)
  idade: number | null       // dias sem operar: desde a migração (quem nunca operou) ou desde o último giro (quem parou)
  porResultado: ResultadoDoContato | null   // S69: o resultado que decidiu o grupo ou o dia; null = a regra de sempre
  cadencia: number           // S73: quantas tentativas sem resposta seguidas decidiram o dia (a próxima é a cadencia + 1); 0 = não foi a cadência
}

// Há quantos dias o cliente está sem operar. Quem parou usa o número da coluna Situação (até o último dia
// lançado), para a linha não dizer "Parou há 28 dias" e o grupo contar 31. Quem migrou sem data conta do
// primeiro contato. Quem está em queda (S73) conta do último giro, como quem parou: são poucos dias.
export function diasSemOperar(l: Pick<LinhaParaChamar, 'tipo' | 'data_migracao' | 'ultimo_giro' | 'dias_sem_giro' | 'primeiroContato'>, hoje: string): number | null {
  if (l.tipo !== 'nunca') return l.dias_sem_giro ?? (l.ultimo_giro ? Math.max(0, diasEntre(l.ultimo_giro.slice(0, 10), hoje)) : null)
  const desde = l.data_migracao?.slice(0, 10) ?? l.primeiroContato
  return desde ? Math.max(0, diasEntre(desde, hoje)) : null
}

// Nunca foi chamado por aqui e já é antigo demais para ser o trabalho de hoje (quem migrou sem data entra
// aqui: conta nova sempre tem data)
function ehBaseAntiga(l: Pick<LinhaParaChamar, 'tipo' | 'data_migracao' | 'ultimo_giro' | 'dias_sem_giro' | 'primeiroContato'>, hoje: string): boolean {
  if (l.tipo === 'nunca') return !l.data_migracao || diasEntre(l.data_migracao.slice(0, 10), hoje) > DIAS_BASE_ANTIGA.nunca
  const dias = diasSemOperar(l, hoje)
  return dias != null && dias > DIAS_BASE_ANTIGA[l.tipo]
}

type LinhaDaRegra = Pick<LinhaParaChamar,
  'tipo' | 'data_migracao' | 'ultimo_giro' | 'dias_sem_giro' | 'contatos' | 'ultimoContato' | 'primeiroContato' | 'proximo' | 'foraUltimo' | 'resultado' | 'resultadoEm'
  | 'semResposta' | 'ultimaTentativa'>

// Em que grupo o cliente está hoje e quando é para chamar de novo. Na ordem:
//  1. retorno combinado que ainda vale manda: vencido ou de hoje, Chamar hoje; futuro, Já chamados;
//  2. (S69) o resultado que vale é "não quer operar" ou "número incorreto": Para decidir, seja qual for a
//     contagem (sai marcando como perdido, combinando um retorno ou quando alguém informa outro resultado);
//     (S73) a última tentativa foi "sem resposta": o dia da cadência (3, 7, 14, 21… dias corridos depois da
//     última tentativa, no dia útil) — vencido ou de hoje, Chamar hoje; futuro, Já chamados. Quem está na
//     cadência não vai para Para decidir pela contagem (a cadência segue, +7 dias a cada nova tentativa). O
//     contato sem resultado (o da automação) ou de fora depois da última tentativa não conta tentativa nem
//     zera a cadência, mas segura o cliente pela espera de sempre (3 ou 5 dias úteis), quando ela acaba depois
//     do dia da cadência: sem isso, quem a automação chamou no dia voltaria a Chamar hoje no dia seguinte;
//  3. 5 contatos ou mais na rodada e mais de 30 dias sem operar: Para decidir (não depende da data: sai
//     deste grupo marcando como perdido, combinando um retorno ou quando o cliente opera);
//  4. nunca chamado por aqui: a base antiga, quando já passou do prazo dela; senão Chamar hoje, a não ser
//     que um contato de fora ainda esteja segurando (Já chamados até o fim da espera);
//  5. senão, o último contato conhecido mais a espera em dias úteis: vencida, Chamar hoje; a vencer, Já chamados.
//     (S69) Com resultado que tem espera própria (ESPERA_DO_RESULTADO), ela conta do dia em que o resultado
//     foi informado: sem contato mais novo que esse dia, é ela que vale, mesmo mais curta; com contato mais
//     novo, vale a data mais distante entre as duas. "Sem resposta" não muda nada.
export function quandoChamar(l: LinhaDaRegra, hoje: string): QuandoChamar {
  const daqui = l.ultimoContato, fora = l.foraUltimo
  const deFora = fora != null && (daqui == null || fora > daqui)
  const ultimo = deFora ? fora : daqui
  const retorno = l.proximo && (ultimo == null || l.proximo > ultimo) ? l.proximo : null
  const comum = { ultimo, deFora, retorno, idade: diasSemOperar(l, hoje), porResultado: null, cadencia: 0 }
  if (retorno) return { ...comum, grupo: retorno > hoje ? 'chamados' : 'hoje', chamarEm: retorno }
  if (l.resultado && RESULTADOS_PARA_DECIDIR.includes(l.resultado)) return { ...comum, grupo: 'decidir', chamarEm: null, porResultado: l.resultado }
  if (l.semResposta > 0 && l.ultimaTentativa) {
    const pelaCadencia = diaDaCadencia(l.ultimaTentativa.dia, l.semResposta)
    const segura = ultimo != null && ultimo > l.ultimaTentativa.dia ? somarDiasUteis(ultimo, esperaDepoisDe(l.contatos)) : null
    const chamarEm = segura != null && segura > pelaCadencia ? segura : pelaCadencia
    return { ...comum, grupo: chamarEm > hoje ? 'chamados' : 'hoje', chamarEm, cadencia: l.semResposta }
  }
  if (l.contatos >= CONTATOS_PARA_DECIDIR && comum.idade != null && comum.idade > DIAS_PARA_DECIDIR) return { ...comum, grupo: 'decidir', chamarEm: null }
  if (daqui == null && ehBaseAntiga(l, hoje)) return { ...comum, grupo: 'antiga', chamarEm: null }
  if (ultimo == null) return { ...comum, grupo: 'hoje', chamarEm: null }
  const deSempre = somarDiasUteis(ultimo, esperaDepoisDe(l.contatos))
  const espera = l.resultado ? ESPERA_DO_RESULTADO[l.resultado] : undefined
  let chamarEm = deSempre
  if (espera != null && l.resultadoEm) {
    const peloResultado = somarDiasUteis(l.resultadoEm, espera)
    chamarEm = ultimo > l.resultadoEm && deSempre > peloResultado ? deSempre : peloResultado
  }
  const porResultado = chamarEm !== deSempre ? l.resultado : null
  if (chamarEm > hoje) return { ...comum, grupo: 'chamados', chamarEm, porResultado }
  // vencido: quem nunca foi chamado por aqui volta a ser "sem contato" (a espera era só a do contato de fora)
  return { ...comum, grupo: 'hoje', chamarEm: daqui == null ? null : chamarEm, porResultado }
}

// ── A ordem dentro de cada grupo ────────────────────────────────────────────
// Chamar hoje: retorno combinado primeiro (o mais antigo na frente); depois quem nunca operou antes de quem
// parou, a migração mais recente em cima (quem parou: o que parou há menos tempo); o atraso só desempata.
// Já chamados: quem volta antes, primeiro. Para decidir: quem está há mais tempo sem contato em cima (quem
// acabou de ser chamado desce). Base antiga: a mesma ordem de conta mais nova primeiro.
type Item = { linha: LinhaParaChamar; q: QuandoChamar }

const porNome = (a: Item, b: Item) => a.linha.nome.localeCompare(b.linha.nome, 'pt-BR') || a.linha.cliente_id.localeCompare(b.linha.cliente_id)
const antes = (a: string | null, b: string | null) => (a === b ? 0 : a == null ? -1 : b == null ? 1 : a < b ? -1 : 1)
// nunca operou, depois parou, depois em queda (S73: ainda gira)
const ORDEM_DO_TIPO: Record<TipoNaLista, number> = { nunca: 0, parou: 1, queda: 2 }
function maisNovaPrimeiro(a: Item, b: Item): number {
  if (a.linha.tipo !== b.linha.tipo) return ORDEM_DO_TIPO[a.linha.tipo] - ORDEM_DO_TIPO[b.linha.tipo]
  if (a.linha.tipo === 'nunca') {
    const x = a.linha.data_migracao?.slice(0, 10) ?? '', y = b.linha.data_migracao?.slice(0, 10) ?? ''   // sem data, por último
    return x === y ? 0 : x > y ? -1 : 1
  }
  const x = a.linha.dias_sem_giro, y = b.linha.dias_sem_giro                                             // sem o número, por último
  return x === y ? 0 : x == null ? 1 : y == null ? -1 : x - y
}
const ORDEM: Record<GrupoDaLista, (a: Item, b: Item) => number> = {
  hoje: (a, b) => (a.q.retorno ? 0 : 1) - (b.q.retorno ? 0 : 1) || (a.q.retorno && b.q.retorno ? antes(a.q.retorno, b.q.retorno) : 0)
    || maisNovaPrimeiro(a, b) || antes(a.q.chamarEm, b.q.chamarEm) || porNome(a, b),
  chamados: (a, b) => antes(a.q.chamarEm, b.q.chamarEm) || maisNovaPrimeiro(a, b) || porNome(a, b),
  decidir: (a, b) => antes(a.q.ultimo, b.q.ultimo) || b.linha.contatos - a.linha.contatos || porNome(a, b),
  antiga: (a, b) => maisNovaPrimeiro(a, b) || porNome(a, b),
}

// A lista na ordem em que aparece: os grupos um embaixo do outro, cada linha com o grupo dela
export type ItemDoPlano = { id: string; grupo: GrupoDaLista }
export function planoDaLista(linhas: readonly LinhaParaChamar[], hoje: string): ItemDoPlano[] {
  const porGrupo: Record<GrupoDaLista, Item[]> = { hoje: [], chamados: [], decidir: [], antiga: [] }
  for (const linha of linhas) { const q = quandoChamar(linha, hoje); porGrupo[q.grupo].push({ linha, q }) }
  return GRUPOS_DA_LISTA.flatMap(g => porGrupo[g].sort(ORDEM[g]).map(i => ({ id: i.linha.cliente_id, grupo: g })))
}

// ── Quem aparece na lista de quem ───────────────────────────────────────────
// O filtro de responsável é o nome de uma pessoa (nem "todos", nem "sem responsável")
export const ehPessoa = (filtro: string): boolean => !!filtro && filtro !== FILTRO_TODOS && filtro !== FILTRO_SEM

// Conta nova sem responsável: migrou há pouco, nunca operou e ainda não tem ninguém no campo. A conta leva
// 9 dias (mediana) da migração à atribuição, e é nos primeiros 7 que saem 74 % das primeiras operações.
// Por isso ela aparece na lista de qualquer pessoa, para ser chamada já. A tela não atribui ninguém sozinha
// (resposta dele, "3. A"): o "atribuir" da linha continua sendo uma decisão de quem clica. Depois de 14
// dias ela sai da lista das pessoas (fica em Todos e em Sem responsável): a linha avisa antes (estadoDaLinha).
export const contaNovaSemResponsavel = (l: Pick<LinhaParaChamar, 'ativador' | 'tipo' | 'data_migracao'>, hoje: string): boolean =>
  !l.ativador && l.tipo === 'nunca' && !!l.data_migracao && diasEntre(l.data_migracao.slice(0, 10), hoje) <= DIAS_CONTA_NOVA

export const naListaDe = (l: Pick<LinhaParaChamar, 'ativador' | 'tipo' | 'data_migracao'>, filtro: string, hoje: string): boolean =>
  nomeNoFiltro(l.ativador, filtro) || (ehPessoa(filtro) && contaNovaSemResponsavel(l, hoje))
// A lista de um filtro de responsável: os clientes dele e, quando é uma pessoa, as contas novas sem responsável
export const listaDe = <T extends Pick<LinhaParaChamar, 'ativador' | 'tipo' | 'data_migracao'>>(linhas: readonly T[], filtro: string, hoje: string): T[] =>
  linhas.filter(l => naListaDe(l, filtro, hoje))

// ── Os números dos cartões e da frase ───────────────────────────────────────
// "Os cartões e a frase saem da mesma conta": os dois leem daqui. `linhas` = a lista do filtro (listaDe).
export type NumerosDaLista = Record<GrupoDaLista, number> & { total: number; novasSemResponsavel: number }

export function numerosDaLista(linhas: readonly LinhaParaChamar[], filtro: string, hoje: string): NumerosDaLista {
  const n: NumerosDaLista = { hoje: 0, chamados: 0, decidir: 0, antiga: 0, total: linhas.length, novasSemResponsavel: 0 }
  for (const l of linhas) {
    n[quandoChamar(l, hoje).grupo]++
    if (ehPessoa(filtro) && !l.ativador) n.novasSemResponsavel++
  }
  return n
}

const daCorretora = (c: Corretora) => (c === 'BTG' ? 'do BTG' : `da ${CORRETORA_LABEL[c]}`)
const naCorretora = (c: Corretora) => (c === 'BTG' ? 'no BTG' : `na ${CORRETORA_LABEL[c]}`)
const clientes = (v: number) => `${fmtNum(v)} ${v === 1 ? 'cliente' : 'clientes'}`

// "Milena tem 95 clientes na lista do BTG, mais 9 contas novas sem responsável: 34 para chamar hoje." Sem
// pessoa no filtro, "A lista do BTG tem 104 clientes: 34 para chamar hoje." A linha de apoio diz onde estão
// os outros, com palavras que servem a "clientes" e a "contas".
export function fraseDaLista(d: { numeros: NumerosDaLista; filtro: string; corretora: Corretora }): { frase: string; apoio: string | null } {
  const n = d.numeros, sem = d.filtro === FILTRO_SEM
  if (n.total === 0) {
    const onde = naCorretora(d.corretora)
    return {
      frase: ehPessoa(d.filtro) ? `${d.filtro} não tem ninguém para chamar ${onde}.`
        : sem ? `Ninguém ${SEM_RESPONSAVEL_PELA_ATIVACAO} para chamar ${onde}.` : `Ninguém para chamar ${onde}.`,
      apoio: null,
    }
  }
  // na lista de uma pessoa, as contas novas sem responsável não são "dela": a frase diz as duas partes
  const novas = ehPessoa(d.filtro) ? Math.min(n.novasSemResponsavel, n.total) : 0, dela = n.total - novas
  const maisNovas = novas === 0 ? '' : novas === 1 ? '1 conta nova sem responsável' : `${fmtNum(novas)} contas novas sem responsável`
  const abre = ehPessoa(d.filtro)
    ? (dela === 0 ? `${d.filtro} tem ${maisNovas} na lista ${daCorretora(d.corretora)}` : `${d.filtro} tem ${clientes(dela)} na lista ${daCorretora(d.corretora)}${maisNovas ? `, mais ${maisNovas}` : ''}`)
    : `A lista ${daCorretora(d.corretora)} tem ${clientes(n.total)}${sem ? ` ${SEM_RESPONSAVEL_PELA_ATIVACAO}` : ''}`
  const paraHoje = n.hoje === 0 ? 'ninguém para chamar hoje'
    : n.hoje === n.total ? (n.total === 1 ? 'é para chamar hoje' : novas > 0 && dela === 0 ? 'todas para chamar hoje' : 'todos para chamar hoje')
    : `${fmtNum(n.hoje)} para chamar hoje`
  const partes = [
    n.chamados === 1 ? '1 já teve contato e tem dia de chamar de novo.' : n.chamados > 1 ? `${fmtNum(n.chamados)} já tiveram contato e têm dia de chamar de novo.` : '',
    n.decidir === 1 ? '1 espera decisão: encerrar ou combinar um retorno.' : n.decidir > 1 ? `${fmtNum(n.decidir)} esperam decisão: encerrar ou combinar um retorno.` : '',
    n.antiga === 1 ? '1 é da base antiga, sem contato registrado.' : n.antiga > 1 ? `${fmtNum(n.antiga)} são da base antiga, sem contato registrado.` : '',
  ].filter(Boolean)
  return { frase: `${abre}: ${paraHoje}.`, apoio: partes.length ? partes.join(' ') : null }
}

// ── A linha ─────────────────────────────────────────────────────────────────
// "A linha atualiza na hora": o contato de hoje entra na rodada, vira o primeiro se não havia nenhum, e o
// retorno combinado que já venceu cai (é o que a função do banco faz ao registrar sem próximo contato).
// S69: o contato novo passa a ser o último da rodada. O id dele só chega com a lista seguinte do servidor
// (até lá a linha não tem onde informar o resultado); o resultado que foi junto passa a valer, informado
// hoje. Sem resultado, o que valia continua valendo: contato posterior sem resultado não apaga o resultado.
// S73: com resultado, o contato é uma tentativa e a cadência anda (aposTentativa); `em` = o instante do registro.
export const aposContatoNaLista = (l: LinhaParaChamar, hoje: string, resultado: ResultadoDoContato | null = null, em: string | null = null): LinhaParaChamar => ({
  ...aposContato(l, hoje), primeiroContato: l.primeiroContato ?? hoje, proximo: l.proximo && l.proximo <= hoje ? null : l.proximo,
  ultimoId: null, ultimoResultado: resultado, ...(resultado ? { resultado, resultadoEm: hoje } : null),
  ...aposTentativa({ semResposta: l.semResposta, ultimaTentativa: l.ultimaTentativa }, resultado, hoje, em),
})

// S69, "informar depois, com um toque": o resultado informado (ou tirado, com null) no último contato da
// rodada. Informado, passa a valer com a data de hoje. Tirado, a linha fica sem resultado se o que valia era
// o desse contato; se havia outro informado antes dele, quem diz é a lista seguinte do servidor.
// O mesmo resultado de novo não muda nada (no banco também não: o dia em que foi informado fica).
// S73: informado, o contato vira a tentativa do dia dele (o último da rodada) e a cadência anda; tirado, quem
// refaz a conta é a lista seguinte do servidor.
export function aposResultadoNaLista(l: LinhaParaChamar, resultado: ResultadoDoContato | null, hoje: string): LinhaParaChamar {
  if (resultado === l.ultimoResultado) return l
  if (resultado) {
    const mesmoDia = l.ultimaTentativa?.dia === (l.ultimoContato ?? hoje) ? l.ultimaTentativa?.em ?? null : null
    return { ...l, ultimoResultado: resultado, resultado, resultadoEm: hoje, ...aposTentativa({ semResposta: l.semResposta, ultimaTentativa: l.ultimaTentativa }, resultado, l.ultimoContato ?? hoje, mesmoDia) }
  }
  return { ...l, ultimoResultado: null, ...(l.resultado === l.ultimoResultado ? { resultado: null, resultadoEm: null } : null) }
}

// '26/11'; com o ano quando não é o de hoje ('26/11/25'), como a coluna Contatos faz
const diaCurto = (iso: string, hoje: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}${iso.slice(0, 4) !== hoje.slice(0, 4) ? `/${iso.slice(2, 4)}` : ''}`
// "pelo lead", "no BTG", "na Genial"
export const ondeFoi = (onde: string | null | undefined): string =>
  (!onde ? '' : onde === ONDE_LEAD ? 'pelo lead' : onde === 'BTG' ? 'no BTG' : `na ${isCorretora(onde) ? CORRETORA_LABEL[onde] : onde}`)

// O que a linha diz embaixo dos contatos. A primeira linha da coluna continua sendo a de sempre
// (textoContatos); aqui vai o que a pessoa precisa saber antes de chamar:
//  - "✓ chamado hoje" (ou "✓ chamado sex 27/11", quando o registro chegou com a tela aberta): a linha fica
//    apagada e no lugar; nada some debaixo do cursor de quem está clicando;
//  - "chamar de novo qua 02/12" ou "retorno combinado: sex 04/12";
//  - "WhatsApp aberto às 10:12 · falta registrar": o WhatsApp foi aberto por esta tela hoje e ainda não há
//    contato de hoje nesta corretora (em 17 % dos cliques dela havia um contato que a tela não mostrava);
//  - "conta nova"; "sem responsável: sai desta lista qua 02/12" (a conta nova que ninguém atribuiu deixa a
//    lista das pessoas depois de 14 dias); "7 contatos no BTG, o último em 26/11".
// `grupoNaTela` = o grupo em que a linha está desenhada (a ordem fica guardada enquanto a pessoa trabalha);
// `saiu` = o cliente já não está na lista que o servidor mandou (operou, foi marcado ou mudou de
// responsável); `porContaNova` = a linha está na lista de uma pessoa só por ser conta nova sem responsável.
// Com o resultado do contato (S69) a linha ganha, por último, o botão do resultado do último contato da
// rodada (`acao: 'resultado'`): "informar resultado" ou o resultado que ele já tem ("vai operar"). Esse
// botão já diz o porquê quando é o resultado dele que muda a regra ("chamar de novo seg 14/12 · sem margem
// agora"). Só quando o resultado que vale veio de um contato anterior a linha o diz por extenso, com o dia
// ("sem margem agora em 20/11"): nenhum aviso repete o outro.
export type TomDoAviso = 'feito' | 'alerta' | 'neutro'
export type AvisoDaLinha = { texto: string; tom: TomDoAviso; acao?: 'resultado' }
export type EstadoDaLinha = { feita: boolean; avisos: AvisoDaLinha[]; q: QuandoChamar }
// quantos dias antes de sair da lista a conta nova sem responsável passa a avisar
const AVISAR_SAIDA_COM = 3

export function estadoDaLinha(l: LinhaParaChamar, hoje: string, d: { grupoNaTela?: GrupoDaLista; whatsAbertoAs?: string | null; saiu?: boolean; porContaNova?: boolean } = {}): EstadoDaLinha {
  const q = quandoChamar(l, hoje)
  if (d.saiu) return { feita: true, avisos: [{ texto: 'saiu da lista: operou, foi marcado como perdido ou mudou de responsável', tom: 'neutro' }], q }
  const avisos: AvisoDaLinha[] = []
  const lugar = ondeFoi(l.foraOnde)
  const chamadoHoje = q.ultimo != null && q.ultimo >= hoje
  // estava em Chamar hoje e deixou de estar enquanto a tela ficou aberta (um registro chegou, um retorno foi combinado)
  const saiuDeHoje = d.grupoNaTela === 'hoje' && q.grupo !== 'hoje'
  const feita = chamadoHoje || saiuDeHoje
  // S69: o resultado que mudou a regra, por extenso, só quando não é o do último contato (o botão do fim da linha)
  const porque = q.porResultado && q.porResultado !== l.ultimoResultado
    ? `${resultadoCurto(q.porResultado)}${l.resultadoEm ? ` em ${diaCurto(l.resultadoEm, hoje)}` : ''}` : null
  let disseOUltimo = false
  if (chamadoHoje) { avisos.push({ texto: `✓ chamado hoje${q.deFora && lugar ? ` ${lugar}` : ''}`, tom: 'feito' }); disseOUltimo = true }
  else if (saiuDeHoje && q.grupo === 'chamados' && q.ultimo != null && !q.retorno) {
    avisos.push({ texto: `✓ chamado ${rotuloDia(q.ultimo, hoje)}${q.deFora && lugar ? ` ${lugar}` : ''}`, tom: 'feito' }); disseOUltimo = true
  }
  // (S69) quem foi para Para decidir pelo resultado com a tela aberta diz para onde foi, esteja desenhado onde estiver
  const mudouPeloResultado = q.porResultado != null && d.grupoNaTela != null && d.grupoNaTela !== 'decidir'
  if (q.grupo === 'decidir' && (saiuDeHoje || mudouPeloResultado)) avisos.push({ texto: 'agora em Para decidir', tom: 'neutro' })
  if (q.grupo === 'decidir' && porque) avisos.push({ texto: porque, tom: 'neutro' })
  if (d.whatsAbertoAs && !temContatoHoje(l, hoje)) avisos.push({ texto: `WhatsApp aberto às ${d.whatsAbertoAs} · falta registrar`, tom: 'alerta' })
  // a conta nova sem responsável deixa a lista das pessoas no 15º dia: avisa quando o dia de chamar de novo
  // já cai fora, ou quando faltam poucos dias
  const saiEm = d.porContaNova && l.data_migracao ? somarDias(l.data_migracao.slice(0, 10), DIAS_CONTA_NOVA + 1) : null
  const vaiSair = saiEm != null && (saiEm <= somarDias(hoje, AVISAR_SAIDA_COM) || (q.grupo === 'chamados' && q.chamarEm != null && q.chamarEm >= saiEm))
  if (q.grupo === 'chamados' && q.chamarEm && !(vaiSair && saiEm != null && q.chamarEm >= saiEm)) {
    avisos.push({ texto: q.retorno ? `retorno combinado: ${diaComSemana(q.chamarEm)}` : `chamar de novo ${diaComSemana(q.chamarEm)}`, tom: 'neutro' })
    if (porque) avisos.push({ texto: porque, tom: 'neutro' })
    // S73: na cadência, qual tentativa vem (a mesma conta da fila do dia)
    if (q.cadencia > 0 && !q.retorno) avisos.push({ texto: `tentativa ${q.cadencia + 1}`, tom: 'neutro' })
  } else if (q.grupo === 'hoje' && !feita) {
    if (q.retorno) avisos.push({ texto: q.retorno >= hoje ? `retorno combinado: ${diaComSemana(q.retorno)}` : `retorno combinado venceu ${diaComSemana(q.retorno)}`, tom: 'alerta' })
    else if (q.cadencia > 0 && q.chamarEm) {
      avisos.push(q.chamarEm < hoje ? { texto: `tentativa ${q.cadencia + 1} · venceu ${diaComSemana(q.chamarEm)}`, tom: 'alerta' } : { texto: `tentativa ${q.cadencia + 1}`, tom: 'neutro' })
    }
    else if (l.contatos === 0 && l.tipo === 'nunca' && l.data_migracao && diasEntre(l.data_migracao.slice(0, 10), hoje) <= DIAS_CONTA_NOVA) avisos.push({ texto: 'conta nova', tom: 'neutro' })
  }
  if (vaiSair && saiEm != null) avisos.push({ texto: `sem responsável: sai desta lista ${diaComSemana(saiEm)}`, tom: 'alerta' })
  // o contato de fora: sempre que ele é o último conhecido; e, mesmo não sendo, quando já são muitos por lá
  // (o cadastro pode estar em Para decidir na outra corretora)
  if (l.foraUltimo && lugar && ((q.deFora && !disseOUltimo) || l.foraContatos >= CONTATOS_PARA_DECIDIR)) {
    avisos.push(l.foraContatos > 1
      ? { texto: `${fmtNum(l.foraContatos)} contatos ${lugar}, o último em ${diaCurto(l.foraUltimo, hoje)}`, tom: l.foraContatos >= CONTATOS_PARA_DECIDIR ? 'alerta' : 'neutro' }
      : { texto: `último contato ${lugar} em ${diaCurto(l.foraUltimo, hoje)}`, tom: 'neutro' })
  }
  // S69: o botão do resultado do último contato da rodada, sempre por último (só existe quando há esse contato e a S69 no banco)
  if (l.ultimoId) avisos.push({ texto: l.ultimoResultado ? resultadoCurto(l.ultimoResultado) : 'informar resultado', tom: 'neutro', acao: 'resultado' })
  return { feita, avisos, q }
}

// "Chamar de novo qui 03/12." para o aviso de contato registrado; '' quando o grupo não tem data
export function textoChamarDeNovo(l: LinhaParaChamar, hoje: string): string {
  const q = quandoChamar(l, hoje)
  return q.grupo === 'chamados' && q.chamarEm && !q.retorno ? `Chamar de novo ${diaComSemana(q.chamarEm)}.` : ''
}

// S69, os três atalhos de "Chamar de novo" da janela do resultado. Gravam o retorno combinado (S59), o mesmo
// da ficha: o próximo dia útil, 3 dias úteis, e 7 dias corridos (se cair no fim de semana, o dia útil seguinte).
export function atalhosDeRetorno(hoje: string): { rotulo: string; dia: string }[] {
  let semana = somarDias(hoje, 7)
  for (let voltas = 7; !ehDiaUtil(semana) && voltas > 0; voltas--) semana = somarDias(semana, 1)
  return [{ rotulo: 'amanhã', dia: somarDiasUteis(hoje, 1) }, { rotulo: 'em 3 dias', dia: somarDiasUteis(hoje, 3) }, { rotulo: 'em 1 semana', dia: semana }]
}

// ── A ordem guardada ────────────────────────────────────────────────────────
// Enquanto a pessoa trabalha, nenhuma linha muda de lugar nem some sozinha: a tela relê os dados (ao voltar
// do WhatsApp, depois de cada clique) e troca só os textos. Uma linha que trocasse de lugar um segundo
// depois de a pessoa voltar levaria o "Registrar contato" para o cliente errado, e a página não desfaz
// contato. Por isso a ordem e o grupo de cada linha são guardados (`plano`) com as linhas daquele momento
// (`guardadas`): quem saiu da lista do servidor continua desenhado, apagado; quem entrou espera o "Atualizar
// a lista". Só sai na hora o que a própria pessoa tirou (`tiradas`: marcou como perdido ou passou para outro).
export type LinhaNaTela = { linha: LinhaParaChamar; grupo: GrupoDaLista; saiu: boolean }

export function linhasNaTela(d: {
  plano: readonly ItemDoPlano[]
  atuais: ReadonlyMap<string, LinhaParaChamar>                 // a lista de agora: o servidor mais o que foi feito aqui
  guardadas?: ReadonlyMap<string, LinhaParaChamar> | null      // as linhas de quando a ordem foi guardada
  tiradas?: ReadonlySet<string>
}): LinhaNaTela[] {
  const out: LinhaNaTela[] = []
  for (const item of d.plano) {
    if (d.tiradas?.has(item.id)) continue
    const atual = d.atuais.get(item.id)
    const linha = atual ?? d.guardadas?.get(item.id)
    if (linha) out.push({ linha, grupo: item.grupo, saiu: !atual })
  }
  return out
}

// ── Os registros feitos em nome de outra pessoa (a automação) ───────────────
// 444 dos 586 contatos do BTG entraram pelo login de uma pessoa em nome de outra ("WhatsApp (Milena)"), em
// lote e depois da conversa: é a automação. Ela grava com atraso e fora de ordem (26 % dos registros de um
// lote são de conversas anteriores ao lote de antes), então a tela não tem como saber o que já foi enviado
// e ainda não foi gravado. Nas manhãs em que o lote estava 2 dias úteis atrasado, 28 % de Chamar hoje já
// tinha sido chamado por ela. O que a tela sabe dizer é quando foi o último registro, e avisar com força
// quando ele está velho.
export type RegistroDeContato = { nota: string | null; criado_por_nome: string | null; created_at: string | null }

// Quem atendeu, quando o contato foi gravado pelo login de outra pessoa; null = quem gravou foi quem atendeu
export function atendidoPorOutro(c: Pick<RegistroDeContato, 'nota' | 'criado_por_nome'>, equipe: readonly string[]): string | null {
  if (!/\([^)]+\)/.test(c.nota ?? '')) return null
  const quem = atendenteDoContato(c, [...equipe])
  const login = atendenteDoContato({ nota: null, criado_por_nome: c.criado_por_nome }, [...equipe])
  return normTexto(quem) !== normTexto(login) ? quem : null
}

// O instante (created_at) do registro em lote mais recente: de uma pessoa, quando o filtro é ela; senão, de todas
export function ultimoRegistroEmLote(contatos: readonly RegistroDeContato[], equipe: readonly string[], filtro: string): string | null {
  let ultimo: string | null = null, instante = -Infinity
  for (const c of contatos) {
    const t = c.created_at ? new Date(c.created_at).getTime() : NaN
    if (Number.isNaN(t) || t <= instante) continue
    const quem = atendidoPorOutro(c, equipe)
    if (!quem || (ehPessoa(filtro) && normTexto(quem) !== normTexto(filtro))) continue
    ultimo = c.created_at; instante = t
  }
  return ultimo
}

// Quantos dias úteis (segunda a sexta) há depois de `de` até `ate`, contando `ate`
function diasUteisDesde(de: string, ate: string): number {
  let n = 0
  for (let dia = somarDias(de, 1), voltas = 400; dia <= ate && voltas > 0; dia = somarDias(dia, 1), voltas--) if (ehDiaUtil(dia)) n++
  return n
}
// A frase de cima da lista sobre a automação. Com o último registro em dia (de hoje ou do dia útil
// anterior), só informa. De 2 a 10 dias úteis sem registro, vira alerta: é quando Chamar hoje mais tem
// gente que ela já chamou. Mais velho que isso, ela parou de gravar assim: volta a só informar.
export const ATRASO_QUE_ALERTA = 2
export const ATRASO_QUE_DESISTE = 10
export function avisoDaAutomacao(ate: { dia: string; hora: string }, hoje: string): { texto: string; alerta: boolean } {
  const quando = `${rotuloDia(ate.dia, hoje)} às ${ate.hora}`
  const atraso = diasUteisDesde(ate.dia, hoje)
  if (atraso >= ATRASO_QUE_ALERTA && atraso <= ATRASO_QUE_DESISTE) {
    return { alerta: true, texto: `A automação não registra desde ${quando}: parte de Chamar hoje pode já ter sido chamada por ela.` }
  }
  return { alerta: false, texto: `Último registro da automação: ${quando}. Conversa que ela ainda não gravou, mesmo de dias anteriores, não aparece aqui.` }
}
