'use server'

// Gravação da posição e do saldo em conta de um dia (S68), pela tela Importar › "Posição e saldo do BTG". Só o
// administrador. O navegador lê as planilhas (lerPosicaoBtg) e manda só a conta e os valores: o nome do cliente
// que vem nas planilhas não sai do computador de quem importa e não vai para o banco.
// Cada envio é uma importação (tipo 'carteira') no Histórico; o Desfazer de lá apaga os valores dela. Subir o
// mesmo dia de novo troca, naquele dia, o que os arquivos trazem (importar_carteira).
import { revalidatePath } from 'next/cache'
import { CORRETORA_SLUG, type Corretora } from '@/lib/corretoras'
import { fmtDate, hojeBrasil } from '@/lib/periodo'
import { corretoraValida, falha, num, somenteAdmin } from './guard'
import { relacaoAusente } from './ativacao'
import { funcaoAusente } from './consultas'
import { ehIso } from './meses'
import { CLASSES_DO_ARQUIVO, contaSemZeros, ehClasseCarteira, temPosicao, type ArquivoPosicao, type ClasseCarteira, type ValorCarteira } from './carteira'
import type { Resultado } from './tipos'

type Row = Record<string, unknown>

async function tentar<T>(fn: () => Promise<T>): Promise<Resultado<T>> {
  try {
    return { ok: true, dados: await fn() }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Erro inesperado' }
  }
}

const FALTA_S68 = 'Falta rodar no banco a S68 (supabase-s68-posicao-saldo.sql), depois da S65, para gravar a posição.'
// um envio do BTG tem algumas centenas de valores; o limite só barra um arquivo errado
const LIMITE_VALORES = 60000

async function corretoraComPosicao(corretoraIn: string): Promise<Corretora> {
  const corretora = await corretoraValida(corretoraIn)
  if (!temPosicao(corretora)) throw new Error('A posição desta corretora ainda não entra por arquivo')
  return corretora
}
function diaValido(data: string): string {
  if (!ehIso(data)) throw new Error('Escolha o dia da posição')
  if (data > fmtDate(hojeBrasil())) throw new Error('O dia da posição não pode ser depois de hoje')
  return data
}

// Antes de gravar: o que já existe naquele dia (por classe) e quais contas dos arquivos não têm cliente no cadastro.
// disponivel = false: a S68 ainda não rodou.
export type PreparoPosicao = { disponivel: boolean; existentes: { classe: ClasseCarteira; valores: number }[]; semCliente: string[] }
export async function prepararPosicao(corretoraIn: string, data: string, contas: string[]): Promise<Resultado<PreparoPosicao>> {
  return tentar(async () => {
    const corretora = await corretoraComPosicao(corretoraIn)
    const { db } = await somenteAdmin()
    diaValido(data)
    const ja = await db.from('carteira_valores').select('classe').eq('corretora', corretora).eq('data', data).range(0, 9999)
    if (ja.error) {
      if (relacaoAusente(ja.error)) return { disponivel: false, existentes: [], semCliente: [] }
      falha(ja.error, 'carteira_valores')
    }
    const porClasse = new Map<ClasseCarteira, number>()
    for (const r of (ja.data ?? []) as Row[]) if (ehClasseCarteira(r.classe)) porClasse.set(r.classe, (porClasse.get(r.classe) ?? 0) + 1)
    // a ligação com o cliente é a mesma da leitura (carteira_conta_cliente): a conta sem os zeros à esquerda
    const cs = await db.from('contas').select('conta').eq('corretora', corretora).not('cliente_id', 'is', null).range(0, 9999)
    if (cs.error) falha(cs.error, 'contas')
    const ligadas = new Set(((cs.data ?? []) as Row[]).map(r => contaSemZeros(String(r.conta ?? ''))))
    const semCliente = [...new Set(contas.map(c => contaSemZeros(String(c ?? ''))))].filter(k => k && !ligadas.has(k))
    return { disponivel: true, existentes: [...porClasse].map(([classe, valores]) => ({ classe, valores })), semCliente }
  })
}

export type ArquivoEnviado = { nome: string; tipo: ArquivoPosicao; contas: number; total: number }
export type PosicaoGravada = { data: string; gravados: number; substituidos: number; contas: number; semCliente: number; importacoesVazias: number }

// Grava a foto do dia: cria a importação, manda os valores numa chamada só (o dia inteiro troca de uma vez) e, se
// der errado, apaga a importação (nada fica pela metade)
export async function importarPosicao(corretoraIn: string, data: string, arquivos: ArquivoEnviado[], linhas: ValorCarteira[]): Promise<Resultado<PosicaoGravada>> {
  return tentar(async () => {
    const corretora = await corretoraComPosicao(corretoraIn)
    const { db, profile } = await somenteAdmin()
    diaValido(data)
    if (!arquivos.length || arquivos.some(a => !CLASSES_DO_ARQUIVO[a.tipo])) throw new Error('Escolha as planilhas da posição')
    if (linhas.length > LIMITE_VALORES) throw new Error('Planilha grande demais para uma gravação só')
    const classes = [...new Set(arquivos.flatMap(a => CLASSES_DO_ARQUIVO[a.tipo]))]
    const valores = linhas
      .map(l => ({ conta: contaSemZeros(String(l.conta ?? '')), classe: l.classe, valor: Number(l.valor) }))
      .filter(l => l.conta && ehClasseCarteira(l.classe) && classes.includes(l.classe) && Number.isFinite(l.valor))
    if (!valores.length) throw new Error('Nenhum valor para gravar')
    const resumoArquivos = arquivos.map(a => ({ nome: String(a.nome).slice(0, 200), tipo: a.tipo, contas: num(a.contas), total: Math.round(num(a.total) * 100) / 100 }))

    const { data: imp, error } = await db.from('importacoes').insert({
      corretora, tipo: 'carteira', nome_arquivo: resumoArquivos.map(a => a.nome).join(' + '), linhas: valores.length,
      linhas_novas: new Set(valores.map(v => v.conta)).size, linhas_ignoradas: linhas.length - valores.length, data_min: data, data_max: data,
      detalhes: { posicao_de: data, status: 'em andamento', classes, arquivos: resumoArquivos },
      criado_por: profile.user_id, criado_por_nome: profile.nome,
    }).select('id').single()
    if (error) {
      if (/check constraint|importacoes_tipo/i.test(error.message)) throw new Error(FALTA_S68)
      falha(error, 'importacoes')
    }
    const id = String((imp as Row).id)

    const { data: r, error: e2 } = await db.rpc('importar_carteira', { p_corretora: corretora, p_importacao_id: id, p_data: data, p_classes: classes, p_linhas: valores })
    if (e2) {
      await db.from('importacoes').delete().eq('id', id)
      if (funcaoAusente(e2)) throw new Error(FALTA_S68)
      falha(e2, 'importar_carteira')
    }
    const x = ((r ?? []) as Row[])[0] ?? {}
    const res: PosicaoGravada = {
      data, gravados: num(x.gravados), substituidos: num(x.substituidos), contas: num(x.contas), semCliente: num(x.sem_cliente), importacoesVazias: num(x.importacoes_vazias),
    }
    const { error: e3 } = await db.from('importacoes').update({
      linhas: res.gravados, linhas_novas: res.contas,
      detalhes: { posicao_de: data, status: 'concluída', classes, arquivos: resumoArquivos, contas: res.contas, sem_cliente: res.semCliente, substituidos: res.substituidos },
    }).eq('id', id)
    if (e3) falha(e3, 'importacoes')
    revalidatePath(`/${CORRETORA_SLUG[corretora]}`, 'layout')
    return res
  })
}
