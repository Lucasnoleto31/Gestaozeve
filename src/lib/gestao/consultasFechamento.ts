// Leituras do fechamento mensal do BTG (só servidor): os fechamentos já aplicados pela tela, que são
// importações protegidas com o retrato do que mudou (para desfazer), e, para a ficha do cliente, quais meses
// estão fechados e o estimado dele guardado em cada fechamento.
import { cache } from 'react'
import { temListaPropria, type Corretora } from '@/lib/corretoras'
import { equipe, falha, num, str } from './guard'
import { CHAVE_ESTIMADO, chaveDoEstimado, resumirFechamentos, type FechamentoDoCliente } from './fechamento'

type Row = Record<string, unknown>

export type FechamentoAplicado = {
  id: string
  nome_arquivo: string
  created_at: string
  criado_por_nome: string | null
  mes: string                  // 'YYYY-MM-01'
  origem: string | null        // nome da planilha do fechamento
  ajustadas: number            // operações com corretagem manual gravada
  inseridas: number            // lançamentos que faltavam
  pct: number | null           // % de comissão do mês gravado em repasse_pct_mes
}

export async function fechamentosAplicados(corretora: Corretora, limite = 24): Promise<FechamentoAplicado[]> {
  const { db } = await equipe()
  const { data, error } = await db.from('importacoes').select('id, nome_arquivo, created_at, criado_por_nome, detalhes')
    .eq('corretora', corretora).eq('tipo', 'lotes').eq('protegida', true).order('created_at', { ascending: false }).limit(limite)
  if (error) falha(error, 'importacoes')
  const out: FechamentoAplicado[] = []
  for (const r of (data ?? []) as Row[]) {
    const f = ((r.detalhes as Row | null)?.fechamento as Row | undefined)
    if (!f) continue
    out.push({
      id: String(r.id), nome_arquivo: String(r.nome_arquivo ?? ''), created_at: String(r.created_at), criado_por_nome: str(r.criado_por_nome),
      mes: String(f.mes ?? ''), origem: str(f.origem), ajustadas: num(f.ajustadas), inseridas: num(f.inseridas), pct: f.pct == null ? null : num(f.pct),
    })
  }
  return out
}

// ── Ficha do cliente › Giro › Mês a mês: prévia ou fechado ─────────────────────────────
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const numeroOuNulo = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v))

// Os meses fechados da corretora e, de cada fechamento que guardou o estimado, o valor deste cliente (o banco
// devolve só o campo dele, não o de todos). Só o BTG fecha o mês na tela: nas outras corretoras não há o que ler.
// Leitura tolerante: null = não deu para ler (a ficha fica sem a linha "Prévia ou fechado" e sem a previsão do mês
// seguinte, e o erro vai para o log do servidor). Uma leitura por requisição (cache do React): a aba Giro e a previsão
// do "Agora", que aparece em todas as abas, pedem a mesma coisa e o banco responde uma vez só.
export const fechamentoDoCliente = cache(async (corretora: Corretora, clienteId: string): Promise<FechamentoDoCliente | null> => {
  if (!temListaPropria(corretora)) return { fechados: [], estimados: {} }
  try {
    const { db } = await equipe()
    const ler = (colunas: string) => db.from('importacoes').select(colunas)
      .eq('corretora', corretora).eq('tipo', 'lotes').eq('protegida', true).order('created_at', { ascending: true }).limit(1000)
    const basico = 'nome_arquivo, mes:detalhes->fechamento->>mes'
    // O cliente entra no caminho do JSON pela chave dele no estimado (só letras e números), e só com o formato
    // de id conferido
    const chave = UUID.test(clienteId) ? chaveDoEstimado(clienteId) : null
    const comEstimado = chave && `${basico}, guardado:detalhes->${CHAVE_ESTIMADO}->>guardado_em, antes:detalhes->${CHAVE_ESTIMADO}->antes->>${chave}, depois:detalhes->${CHAVE_ESTIMADO}->depois->>${chave}`
    let res = await ler(comEstimado || basico)
    // se o pedido com o estimado não passar, fica pelo menos o "prévia ou fechado"
    if (res.error && comEstimado) {
      console.error('Ficha do cliente: não foi possível ler o estimado do fechamento', res.error)
      res = await ler(basico)
    }
    if (res.error) falha(res.error, 'importacoes')
    return resumirFechamentos(((res.data ?? []) as unknown as Row[]).map(r => ({
      nome_arquivo: String(r.nome_arquivo ?? ''), mes: str(r.mes), guardado: r.guardado != null,
      antes: numeroOuNulo(r.antes), depois: numeroOuNulo(r.depois),
    })))
  } catch (e) {
    console.error('Ficha do cliente: não foi possível ler os fechamentos do mês', e)
    return null
  }
})
