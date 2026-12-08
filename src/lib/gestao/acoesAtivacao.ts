'use server'

// Escritas da página Ativação: marcar e desmarcar o Perdido, atribuir ou trocar o responsável pela ativação
// e (S73) os três botões da Fila do dia. O "Registrar contato" da página é a ação que já existe
// (registrarContato, em acoesFila.ts); os botões da fila passam por ela.
// Lucas, 23/11/2026: "Perdido aqui quer dizer só 'ninguém precisa mais chamar'. Não muda o status da conta,
// não apaga o cliente e não mexe em receita nem comissão." Por isso o Perdido grava só a marca (S63) e a
// troca de responsável passa pela atribuição que já existe (atribuirAtivador), sem regra nova no banco.
import { revalidatePath } from 'next/cache'
import { CORRETORA_SLUG, type Corretora } from '@/lib/corretoras'
import { fmtDate, hojeBrasil } from '@/lib/periodo'
import { atribuirAtivador } from './acoes'
import { RECUSA_FORA_DA_LISTA, decidirTroca, giroRefDaMarca, naListaDeAtivacao, quemConferirNaTroca, relacaoAusente, tipoNaLista, type EventoDeComissao } from './ativacao'
import { clienteDaAtivacao, entradaDoResponsavel, eventosDeComissaoDe, pessoasDaComissao } from './consultasAtivacao'
import { corretoraValida, equipe, falha } from './guard'
import { definirResultadoContato, registrarContato } from './acoesFila'
import type { ResultadoDoContato } from './origens'
import type { Resultado } from './tipos'

const SEM_S63 = 'Perdido ainda não ativado no banco: rode a S63 no Supabase'
const FORA_DA_CORRETORA = 'Cliente não encontrado nesta corretora'

async function tentar<T>(fn: () => Promise<T>): Promise<Resultado<T>> {
  try {
    return { ok: true, dados: await fn() }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Erro inesperado' }
  }
}

// As páginas da corretora (a Ativação e a ficha do cliente)
function revalidar(corretora: Corretora) {
  revalidatePath(`/${CORRETORA_SLUG[corretora]}`, 'layout')
}

function idDoCliente(v: string): string {
  if (typeof v !== 'string' || !/^[0-9a-f-]{36}$/i.test(v)) throw new Error('Cliente inválido')
  return v
}

// ── Fila do dia (S73) ───────────────────────────────────────────────────────
// Os botões de cada cliente da fila: "Chamou e não respondeu", "Respondeu" e "Sem interesse / número errado"
// (este pergunta qual) e, depois do "Respondeu", o detalhe opcional (vai operar, dúvida, sem margem, prejuízo).
// O primeiro clique do dia registra o contato de hoje no nome de quem está logado, com o resultado e a nota, se
// houver (a data e a hora ficam no registro): é o registrarContato de sempre. Uma tentativa por dia: se o
// cliente já tem tentativa hoje nesta corretora (contato de hoje com resultado, feito pela fila, por Para chamar
// ou em outro aparelho), o clique troca o resultado dela (definirResultadoContato) em vez de registrar outro
// contato; a nota, aí, não vai (a tela só a oferece antes da primeira tentativa do dia).
// "Sem interesse / número errado" marca também o Perdido, com o motivo da lista de motivos de cliente ("Sem
// interesse" ou "Número incorreto"); desfaz na aba Perdidos. Se o contato entrou e o Perdido não, o erro dele
// vem em `erroPerdido` (o contato fica; a tela diz o que faltou).
// Devolve o contato (o id e o instante: a função do banco devolve só a contagem, então ele é relido), se ele é
// novo ou foi trocado, e se o Perdido foi marcado.
export type BotaoDaLigacao = 'nao_respondeu' | 'respondeu' | 'sem_interesse' | 'numero_errado' | 'vai_operar' | 'duvida' | 'sem_margem' | 'prejuizo'
const RESULTADO_DO_BOTAO: Record<BotaoDaLigacao, ResultadoDoContato> = {
  nao_respondeu: 'sem_resposta', respondeu: 'respondeu', sem_interesse: 'nao_quer', numero_errado: 'numero_incorreto',
  vai_operar: 'vai_operar', duvida: 'duvida', sem_margem: 'sem_margem', prejuizo: 'prejuizo',
}
const PERDIDO_DO_BOTAO: Partial<Record<BotaoDaLigacao, string>> = { sem_interesse: 'Sem interesse', numero_errado: 'Número incorreto' }

export async function registrarLigacao(corretoraIn: string, clienteId: string, botao: BotaoDaLigacao, nota: string | null) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db, profile } = await equipe()
    const id = idDoCliente(clienteId)
    const resultado = Object.hasOwn(RESULTADO_DO_BOTAO, botao) ? RESULTADO_DO_BOTAO[botao] : null
    if (!resultado) throw new Error('Botão desconhecido')
    const hoje = fmtDate(hojeBrasil())
    type Lido = { id: string; created_at: string | null }
    // a tentativa de hoje (o contato de hoje com resultado, o gravado por último), se houver
    const { data: deHoje, error } = await db.from('cliente_contatos').select('id, created_at')
      .eq('cliente_id', id).eq('corretora', corretora).eq('data', hoje).not('resultado', 'is', null)
      .order('created_at', { ascending: false }).limit(1)
    if (error) falha(error, 'cliente_contatos')
    const tentativa = ((deHoje ?? [])[0] ?? null) as Lido | null
    let contato: Lido | null, novo: boolean
    if (tentativa) {
      const r = await definirResultadoContato(corretora, id, tentativa.id, resultado)
      if (!r.ok) throw new Error(r.erro)
      contato = tentativa; novo = false
    } else {
      const r = await registrarContato({ tipo: 'cliente', id, corretora }, { resultado, nota: typeof nota === 'string' ? nota : null })
      if (!r.ok) throw new Error(r.erro)
      const { data } = await db.from('cliente_contatos').select('id, created_at')
        .eq('cliente_id', id).eq('corretora', corretora).eq('criado_por', profile.user_id).eq('data', hoje)
        .order('created_at', { ascending: false }).limit(1)
      contato = ((data ?? [])[0] ?? null) as Lido | null; novo = true
    }
    const motivo = PERDIDO_DO_BOTAO[botao]
    let perdido = false, erroPerdido: string | null = null
    if (motivo) {
      const r = await marcarPerdido(corretora, id, motivo)
      if (r.ok) perdido = true; else erroPerdido = r.erro
    }
    return { contatoId: contato?.id ?? null, em: contato?.created_at ?? null, resultado, novo, perdido, erroPerdido }
  })
}

// Marca o cliente como Perdido nesta corretora: sai de "Para chamar" e vai para a aba Perdidos.
// O cliente é relido no servidor: o último giro e o responsável gravados na marca são os de agora, não os
// que o navegador tinha. O giro_ref é o que faz a marca cair sozinha quando ele operar depois ("Se um
// cliente marcado como Perdido girar, ele conta como ativado e sai de Perdidos"). Marcar de novo troca a marca.
// Quem está em queda (S73) também pode ser marcado: ele continua operando, então a marca leva o último dia do
// mês (giroRefDaMarca) e vale até ele operar no mês seguinte. Sem a S73 ele nem aparece na lista.
export async function marcarPerdido(corretoraIn: string, clienteId: string, motivo: string | null) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db, profile } = await equipe()
    const id = idDoCliente(clienteId)
    const c = await clienteDaAtivacao(corretora, id)
    if (!c) throw new Error(FORA_DA_CORRETORA)
    const tipo = tipoNaLista(c, true)
    if (!tipo) throw new Error(RECUSA_FORA_DA_LISTA)
    const hoje = fmtDate(hojeBrasil())
    const marca = {
      cliente_id: id, corretora, marcado_em: hoje, motivo: (typeof motivo === 'string' ? motivo.trim() : '') || null,
      marcado_por: profile.user_id, marcado_por_nome: profile.nome,
      responsavel: c.ativador?.trim() || null, giro_ref: giroRefDaMarca(tipo, c.ultimo_giro, hoje),
      created_at: new Date().toISOString(),   // na marca refeita vale a hora de agora, não a da primeira vez
    }
    const { error } = await db.from('ativacao_perdidos').upsert(marca, { onConflict: 'cliente_id,corretora' })
    if (error) { if (relacaoAusente(error)) throw new Error(SEM_S63); falha(error, 'ativacao_perdidos') }
    revalidar(corretora)
    return { marcado_em: marca.marcado_em, motivo: marca.motivo, responsavel: marca.responsavel }
  })
}

// "Dá pra desfazer": apaga a marca; o cliente volta para "Para chamar" (se ainda está na lista)
export async function desfazerPerdido(corretoraIn: string, clienteId: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await equipe()
    const id = idDoCliente(clienteId)
    const { data, error } = await db.from('ativacao_perdidos').delete().eq('cliente_id', id).eq('corretora', corretora).select('cliente_id')
    if (error) { if (relacaoAusente(error)) throw new Error(SEM_S63); falha(error, 'ativacao_perdidos') }
    revalidar(corretora)
    return { desfeito: (data ?? []).length > 0 }
  })
}

// Atribui ou troca o responsável pela ativação de um cliente, pela atribuição que já existe (a mesma da
// tela Clientes: atribuirAtivador → atribuir_ativador, que confere o nome e grava "desde hoje"). Esta
// página não tira ninguém do campo: nome vazio é recusado.
// Antes de gravar, a trava: "Trocar o responsável pela ativação depois que o cliente já girou não pode
// mudar pra quem foi a comissão." A regra é decidirTroca (ativacao.ts, com testes); aqui só se lê o que ela
// precisa, sempre no servidor: o cliente como a lista o vê agora (quem operou hoje e já teve o lote
// importado não está mais nela, e atribuir daria a quem entra o giro de hoje) e, quando alguém vai sair do
// campo, os eventos de comissão dessa pessoa e a data de entrada dela. O motor não muda: na dúvida a troca
// é recusada e a decisão fica com o Lucas.
// O que nenhuma leitura fecha: o cliente que operou hoje e ainda não teve o lote importado. Atribuído agora,
// o giro de hoje conta para quem entrou (a regra do motor para o dia da entrada, a mesma da tela Clientes).
export async function trocarResponsavelAtivacao(corretoraIn: string, clienteId: string, nome: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    await equipe()
    const id = idDoCliente(clienteId)
    const novo = typeof nome === 'string' ? nome.trim() : ''
    if (!novo) throw new Error('Escolha o responsável pela ativação')
    const c = await clienteDaAtivacao(corretora, id)
    if (!c) throw new Error(FORA_DA_CORRETORA)   // a atribuição criaria uma ficha vazia para quem não é da corretora
    const naLista = naListaDeAtivacao(c, true)
    const atual = c.ativador?.trim() || null
    const ultimoGiro = c.ultimo_giro?.slice(0, 10) ?? null
    // sem ninguém no campo (ou com o cliente fora da lista, que já é recusa) não há nada de quem sai a conferir
    const quemSai = naLista && atual ? await conferirQuemSai(atual, novo, corretora, id, ultimoGiro != null) : null
    const decisao = decidirTroca({
      clienteId: id, naLista, atual, novo, ultimoGiro,
      eventosDeQuemSai: quemSai?.eventos ?? [], semDataDeEntrada: quemSai?.semDataDeEntrada ?? false,
    })
    if (decisao.acao === 'recusar') throw new Error(decisao.motivo)
    if (decisao.acao === 'nada') return { contas: 0, ativador: novo }
    const r = await atribuirAtivador(corretora, [id], novo)   // já revalida a corretora, o Início e o Funil
    if (!r.ok) throw new Error(r.erro)
    return { contas: r.dados.contas, ativador: novo }
  })
}

// O que a trava precisa saber de quem vai sair do campo, só para quem o aplicativo lê (comissionados e quem
// está no modelo de níveis): os eventos de comissão da pessoa e, quando o cliente já operou, se ela está no
// campo sem data de entrada. As leituras são sem tolerância: se algo não pôde ser lido, a troca não
// acontece. "Não consegui ler" nunca vira "não há comissão a proteger".
async function conferirQuemSai(atual: string, novo: string, corretora: Corretora, clienteId: string, jaOperou: boolean): Promise<{ eventos: EventoDeComissao[]; semDataDeEntrada: boolean }> {
  try {
    const pessoa = quemConferirNaTroca(atual, novo, await pessoasDaComissao())
    if (!pessoa) return { eventos: [], semDataDeEntrada: false }
    const [eventos, entrada] = await Promise.all([
      eventosDeComissaoDe(pessoa, corretora),
      jaOperou ? entradaDoResponsavel(corretora, clienteId) : null,
    ])
    return { eventos, semDataDeEntrada: jaOperou && entrada == null }
  } catch (e) {
    throw new Error(`Não consegui conferir a comissão de ${atual} antes da troca; nada foi alterado. Tente de novo. (${e instanceof Error ? e.message : 'erro'})`)
  }
}
