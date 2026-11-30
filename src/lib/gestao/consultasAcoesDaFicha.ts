// Leituras dos negócios em ações do cliente para a ficha (só servidor): o bloco "Ações negociadas" da aba Carteira e o
// Bovespa da previsão do mês seguinte (bloco do ritmo, no "Agora" e na aba Giro). Tolerantes: sem a tabela ou com erro,
// a parte nova não aparece e o erro vai para o log do servidor. "Carteira é dado sensível: mesmas permissões da ficha"
// (Lucas, 27/11/2026): quem não vê a corretora não lê nada dela. Uma leitura por requisição (cache do React): o bloco
// "Agora" e a aba Giro pedem a mesma coisa e o banco responde uma vez só.
import { cache } from 'react'
import { podeVerCorretora, type Corretora } from '@/lib/corretoras'
import { equipe, falha, num, str, type Admin } from './guard'
import { todasAsLinhas } from './consultas'
import { ehBolsa } from './ativos'
import { temImportacaoBovespa } from './bovespaArquivo'
import { BOVESPA_PADRAO, CHAVE_BOVESPA_DESDE, CHAVE_BOVESPA_PCT, regraDaCorretora, type RegraBovespa } from './receitaBovespa'
import type { AcaoDosLotes, NegocioBovespa } from './acoesDaFicha'
import type { BovespaDaPrevisao } from './fichaGiro'

type Row = Record<string, unknown>
const dia = (v: unknown) => (v == null ? '' : String(v).slice(0, 10))

// O banco do aplicativo com a permissão da ficha: null = quem está logado não vê esta corretora
async function bancoDaCorretora(corretora: Corretora): Promise<Admin | null> {
  const { db, profile } = await equipe()
  return podeVerCorretora(profile, corretora) ? db : null
}

// Os negócios do arquivo BOVESPA do cliente nesta corretora (só a Genial manda o arquivo), em ordem de id para a
// paginação não pular nem repetir linha. null = não deu para ler (sem a S65, erro ou sem permissão)
export const negociosBovespaDoCliente = cache(async (corretora: Corretora, clienteId: string): Promise<NegocioBovespa[] | null> => {
  try {
    const db = await bancoDaCorretora(corretora)
    if (!db) return null
    const linhas = await todasAsLinhas<Row>((de, ate) => db.from('bovespa_negocios').select('id, data, conta_id, ativo, classe_anbima, volume, modo')
      .eq('corretora', corretora).eq('cliente_id', clienteId).order('id').range(de, ate), 'bovespa_negocios')
    return linhas.map(r => ({
      data: dia(r.data), conta_id: str(r.conta_id), ativo: String(r.ativo ?? '').trim().toUpperCase(), classe: str(r.classe_anbima)?.trim() || null,
      volume: num(r.volume), modo: str(r.modo),
    }))
  } catch (e) {
    console.error('Ficha do cliente: não foi possível ler os negócios em ações (Bovespa)', e)
    return null
  }
})

// As linhas de ação e de posição em papel de bolsa do cliente na tabela de lotes, as que contam para a receita: as
// mesmas que a S67 soma como receita de bolsa (eh_bolsa no banco, ehBolsa aqui). null = não deu para ler
export const acoesDosLotesDoCliente = cache(async (corretora: Corretora, clienteId: string): Promise<AcaoDosLotes[] | null> => {
  try {
    const db = await bancoDaCorretora(corretora)
    if (!db) return null
    const linhas = await todasAsLinhas<Row>((de, ate) => db.from('lotes').select('id, data, ativo, qtd, tarifa')
      .eq('corretora', corretora).eq('cliente_id', clienteId).eq('conta_para_receita', true).or('acoes.eq.true,posicao.eq.true')
      .order('id').range(de, ate), 'lotes')
    return linhas
      .map(r => ({ data: dia(r.data), ativo: String(r.ativo ?? '').trim().toUpperCase(), qtd: num(r.qtd), tarifa: num(r.tarifa) }))
      .filter(l => ehBolsa(l.ativo, l.data))
  } catch (e) {
    console.error('Ficha do cliente: não foi possível ler as linhas de ação dos lotes', e)
    return null
  }
})

// A regra do Bovespa da corretora (Parâmetros; vazio = o padrão), pela mesma função da receita do mês
// (bovespaDaCorretora). Só a corretora com regra lê (a Genial): nas outras o Bovespa não soma por cima dos lotes.
// Regra gravada que não se lê = null, como lá. Erro de leitura: exceção, para quem chama decidir.
const regraBovespa = cache(async (corretora: Corretora): Promise<RegraBovespa | null> => {
  if (!BOVESPA_PADRAO[corretora]) return null
  const db = await bancoDaCorretora(corretora)
  if (!db) return null
  const { data, error } = await db.from('parametros').select('chave, valor').eq('corretora', corretora).in('chave', [CHAVE_BOVESPA_PCT, CHAVE_BOVESPA_DESDE])
  if (error) falha(error, 'parametros')
  const valor = (chave: string) => ((data ?? []) as Row[]).find(r => r.chave === chave)?.valor as string | null | undefined
  return regraDaCorretora(corretora, valor(CHAVE_BOVESPA_PCT), valor(CHAVE_BOVESPA_DESDE)).regra
})

// O primeiro e o último dia com arquivo BOVESPA lançado na corretora: cada dia lançado é uma importação do tipo
// 'bovespa', também o dia sem negócio (acoesBovespa.ts). null = nenhum dia lançado. Erro de leitura: exceção
const diasComArquivo = cache(async (corretora: Corretora): Promise<{ primeiro: string; ultimo: string } | null> => {
  const db = await bancoDaCorretora(corretora)
  if (!db) return null
  const ponta = (crescente: boolean) => db.from('importacoes').select('data_min').eq('corretora', corretora).eq('tipo', 'bovespa')
    .not('data_min', 'is', null).order('data_min', { ascending: crescente }).limit(1).maybeSingle()
  const [a, b] = await Promise.all([ponta(true), ponta(false)])
  if (a.error || b.error) falha(a.error ?? b.error, 'importacoes')
  const primeiro = dia((a.data as Row | null)?.data_min), ultimo = dia((b.data as Row | null)?.data_min)
  return primeiro && ultimo ? { primeiro, ultimo } : null
})

// O Bovespa da previsão do mês seguinte. null = não soma por cima dos lotes (BTG e XP, onde as ações já estão nos
// lotes, ou regra de Parâmetros que não se lê: a receita do mês também fica sem ele). undefined = não deu para ler: a
// previsão não aparece, porque sem o Bovespa ela sairia menor do que a receita do Mês a mês faz esperar.
export const bovespaDaPrevisao = cache(async (corretora: Corretora, clienteId: string): Promise<BovespaDaPrevisao | null | undefined> => {
  if (!BOVESPA_PADRAO[corretora]) return null
  try {
    const [regra, arquivo, negocios] = await Promise.all([regraBovespa(corretora), diasComArquivo(corretora), negociosBovespaDoCliente(corretora, clienteId)])
    if (!regra) return null
    // nenhum dia lançado: ainda não há Bovespa para contar
    if (!arquivo) return { regra, negocios: [], arquivo: null }
    if (!negocios) return undefined
    return { regra, negocios: negocios.map(n => ({ data: n.data, volume: n.volume })), arquivo }
  } catch (e) {
    console.error('Ficha do cliente: não foi possível ler o Bovespa da previsão', e)
    return undefined
  }
})

// O que o bloco "Ações negociadas" da aba Carteira mostra: na corretora que manda o arquivo BOVESPA (a Genial), os
// negócios do cliente e a regra da receita; nas outras, as linhas de ação dos lotes. null = não deu para ler: o bloco
// não aparece.
export type AcoesDaFicha =
  | { fonte: 'bovespa'; negocios: NegocioBovespa[]; regra: RegraBovespa | null }
  | { fonte: 'lotes'; linhas: AcaoDosLotes[] }

export async function acoesDaFicha(corretora: Corretora, clienteId: string): Promise<AcoesDaFicha | null> {
  try {
    if (temImportacaoBovespa(corretora)) {
      const [negocios, regra] = await Promise.all([negociosBovespaDoCliente(corretora, clienteId), regraBovespa(corretora)])
      return negocios ? { fonte: 'bovespa', negocios, regra } : null
    }
    const linhas = await acoesDosLotesDoCliente(corretora, clienteId)
    return linhas ? { fonte: 'lotes', linhas } : null
  } catch (e) {
    console.error('Ficha do cliente › Carteira: não foi possível ler as ações negociadas', e)
    return null
  }
}
