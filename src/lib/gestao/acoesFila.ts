'use server'

// Escritas de contato: registrar um contato (com o próximo combinado), usado pelas fichas (ContatosLead,
// ContatosCliente) e pela Ativação, e marcar ou desmarcar só o retorno (agendarContato), que a ficha do
// cliente e a janela do resultado da Ativação usam: o caminho de lead ficou sem tela quando a Minha fila
// saiu (27/11/2026), de onde vem o nome do arquivo. O retorno combinado aparece na ficha do lead ou do cliente.
// S69 (29/11/2026): o contato com cliente pode levar o resultado ("campo opcional 'Resultado' com lista
// fechada"), e definirResultadoContato informa, muda ou tira o resultado de um contato já registrado.
import { revalidatePath } from 'next/cache'
import { corretoraValida, equipe, equipeDoLead, falha, num } from './guard'
import { funcaoAusente } from './consultas'
import { DATA_MINIMA_DO_CONTATO } from './contatos'
import { ehIso } from './meses'
import { resultadoValido, type ResultadoDoContato } from './origens'
import { fmtDate, hojeBrasil } from '@/lib/periodo'
import { CORRETORA_SLUG, isCorretora } from '@/lib/corretoras'
import type { Resultado } from './tipos'

export type AlvoFila = { tipo: 'lead'; id: string } | { tipo: 'cliente'; id: string; corretora: string }
// `resultado` (S69) só vale para contato com cliente: um código de RESULTADOS_DO_CONTATO; vazio = não informado
export type ContatoCampos = { data?: string | null; nota?: string | null; proximo?: string | null; status?: string | null; resultado?: string | null }

const SEM_S59 = 'Próximo contato ainda não ativado no banco: rode a S59 no Supabase'
const SEM_S69 = 'Resultado do contato ainda não ativado no banco: rode a S69 no Supabase'
// A API achou mais de uma função de registrar contato com o mesmo nome (PGRST203) e não sabe qual chamar:
// a S69 rodou pela metade, ou a S52 ou a S59 foi rodada de novo depois dela. Rodar a S69 inteira tira as antigas.
const DUAS_FUNCOES = 'O banco está com duas versões da função de registrar contato, e o contato não foi registrado. Rode a S69 inteira no Supabase (supabase-s69-resultado-do-contato.sql) e tente de novo.'
const duasFuncoes = (e: { code?: string; message: string } | null): boolean =>
  !!e && (e.code === 'PGRST203' || /could not choose the best candidate function/i.test(e.message))

// O resultado como veio da tela: vazio = não informado; um código que a lista não tem é erro, não vira "não informado"
function lerResultado(v: unknown): ResultadoDoContato | null {
  if (v == null || v === '') return null
  const codigo = resultadoValido(v)
  if (!codigo) throw new Error('Resultado do contato desconhecido')
  return codigo
}

const ehUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)

async function tentar<T>(fn: () => Promise<T>): Promise<Resultado<T>> {
  try {
    return { ok: true, dados: await fn() }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Erro inesperado' }
  }
}

function revalidar(alvo: AlvoFila) {
  revalidatePath('/leads', 'layout')
  revalidatePath('/funil')
  if (alvo.tipo === 'cliente' && isCorretora(alvo.corretora)) revalidatePath(`/${CORRETORA_SLUG[alvo.corretora]}`, 'layout')
}

// Registra o contato (data, nota, novo status do lead) e o próximo combinado. Sem a S59 a função do
// banco não tem p_proximo (a API responde "função não encontrada"): registra como antes, sem o próximo.
export async function registrarContato(alvo: AlvoFila, campos: ContatoCampos) {
  return tentar(async () => {
    const hoje = fmtDate(hojeBrasil())
    const dia = campos.data && ehIso(campos.data) ? campos.data : hoje
    if (dia > hoje) throw new Error('A data do contato não pode ser futura')
    // o campo de data aceita o ano digitado com dois dígitos ("0026-11-27"): é erro de digitação, não contato antigo
    if (dia < DATA_MINIMA_DO_CONTATO) throw new Error('Confira o ano da data do contato')
    const proximo = campos.proximo && ehIso(campos.proximo) ? campos.proximo : null
    if (proximo && proximo <= dia) throw new Error('O próximo contato tem de ser depois deste')
    const nota = campos.nota?.trim() || null
    if (alvo.tipo === 'lead') {
      const { db, profile } = await equipeDoLead(alvo.id)
      const args = { p_lead_id: alvo.id, p_data: dia, p_nota: nota, p_status: campos.status?.trim() || null, p_criado_por: profile.user_id, p_criado_por_nome: profile.nome }
      let r = await db.rpc('registrar_contato_lead', { ...args, p_proximo: proximo })
      if (r.error && funcaoAusente(r.error)) {
        if (proximo) throw new Error(SEM_S59)
        r = await db.rpc('registrar_contato_lead', args)
      }
      if (r.error) falha(r.error, 'registrar_contato_lead')
      revalidar(alvo)
      return { contatos: num(r.data), proximo }
    }
    const corretora = await corretoraValida(alvo.corretora)
    const { db, profile } = await equipe()
    const resultado = lerResultado(campos.resultado)
    const args = { p_cliente_id: alvo.id, p_corretora: corretora, p_data: dia, p_nota: nota, p_criado_por: profile.user_id, p_criado_por_nome: profile.nome }
    // p_resultado só vai quando há resultado: sem ele a chamada é a de sempre, e o registro funciona antes da S69
    let r = await db.rpc('registrar_contato_cliente', resultado ? { ...args, p_proximo: proximo, p_resultado: resultado } : { ...args, p_proximo: proximo })
    if (r.error && funcaoAusente(r.error)) {
      if (resultado) throw new Error(SEM_S69)
      if (proximo) throw new Error(SEM_S59)
      r = await db.rpc('registrar_contato_cliente', args)
    }
    if (r.error) { if (duasFuncoes(r.error)) throw new Error(DUAS_FUNCOES); falha(r.error, 'registrar_contato_cliente') }
    revalidar(alvo)
    return { contatos: num(r.data), proximo, resultado }
  })
}

// Informa, muda ou tira (null) o resultado de um contato já registrado com o cliente (S69): a resposta do
// cliente costuma chegar horas depois do registro. As conferências são as das ações vizinhas: a corretora
// tem de ser uma das de quem está logado, e só a equipe grava. A função do banco só altera o contato que é
// deste cliente e desta corretora, e só o servidor do aplicativo a chama (chave de serviço). Informar de
// novo o mesmo resultado não muda o dia em que ele foi informado.
export async function definirResultadoContato(corretoraIn: string, clienteId: string, contatoId: string, resultado: string | null) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await equipe()
    if (!ehUuid(clienteId)) throw new Error('Cliente inválido')
    if (!ehUuid(contatoId)) throw new Error('Contato inválido')
    const codigo = lerResultado(resultado)
    const { error } = await db.rpc('definir_resultado_contato', { p_id: contatoId, p_cliente_id: clienteId, p_corretora: corretora, p_resultado: codigo })
    if (error) { if (funcaoAusente(error)) throw new Error(SEM_S69); falha(error, 'definir_resultado_contato') }
    revalidar({ tipo: 'cliente', id: clienteId, corretora })
    return { resultado: codigo }
  })
}

// Marca (data) ou desmarca (null) o próximo contato sem registrar contato
export async function agendarContato(alvo: AlvoFila, data: string | null) {
  return tentar(async () => {
    const hoje = fmtDate(hojeBrasil())
    const dia = data && ehIso(data) ? data : null
    if (data && !dia) throw new Error('Data inválida')
    if (dia && dia < hoje) throw new Error('A data do próximo contato já passou')
    if (alvo.tipo === 'lead') {
      const { db } = await equipeDoLead(alvo.id)
      const { error } = await db.rpc('agendar_contato_lead', { p_lead_id: alvo.id, p_data: dia })
      if (error) { if (funcaoAusente(error)) throw new Error(SEM_S59); falha(error, 'agendar_contato_lead') }
    } else {
      const corretora = await corretoraValida(alvo.corretora)
      const { db } = await equipe()
      const { error } = await db.rpc('agendar_contato_cliente', { p_cliente_id: alvo.id, p_corretora: corretora, p_data: dia })
      if (error) { if (funcaoAusente(error)) throw new Error(SEM_S59); falha(error, 'agendar_contato_cliente') }
    }
    revalidar(alvo)
    return { proximo: dia }
  })
}
