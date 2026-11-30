// Leituras do bloco "Bovespa (ações)" da tela Importar (só servidor): os dias já lançados (as importações do tipo
// 'bovespa', uma por dia) e as contas do Bovespa sem cliente (bovespa_nao_cadastrados, S65). Antes da S65 a função
// não existe: disponivel = false e o bloco mostra o aviso no lugar do botão. Outro erro qualquer não derruba a tela
// Importar, que é por onde os lotes entram todo dia: o bloco mostra o erro e continua.
import type { Corretora } from '@/lib/corretoras'
import { equipe, num, str } from './guard'
import { funcaoAusente, todasAsLinhas } from './consultas'

type Row = Record<string, unknown>

// o dia lançado: o arquivo da última importação dele, os negócios gravados e o volume
export type DiaBovespaLancado = { data: string; nome: string; negocios: number; volume: number }
// vinculavel = a linha tem número de conta (sem ele só o cadastro da Genial liga a conta)
export type ContaBovespaSemCliente = { conta: string; nome: string | null; negocios: number; volume: number; dias: number; ultimo: string | null; vinculavel: boolean }
export type BovespaNaImportacao = { disponivel: boolean; dias: DiaBovespaLancado[]; semCliente: ContaBovespaSemCliente[]; erro: string | null }

const dia = (v: unknown) => (v == null ? '' : String(v).slice(0, 10))

export async function bovespaNaImportacao(corretora: Corretora): Promise<BovespaNaImportacao> {
  const { db } = await equipe()
  const erros: string[] = []
  const [imps, nc] = await Promise.all([
    todasAsLinhas<Row>((de, ate) => db.from('importacoes').select('data_min, nome_arquivo, linhas_novas, detalhes, created_at')
      .eq('corretora', corretora).eq('tipo', 'bovespa').order('created_at', { ascending: true }).range(de, ate), 'importacoes')
      .catch((e: unknown) => { erros.push(e instanceof Error ? e.message : String(e)); return [] as Row[] }),
    db.rpc('bovespa_nao_cadastrados', { p_corretora: corretora }).range(0, 9999),
  ])

  // um dia por linha: vale a importação mais recente dele (a troca apaga as anteriores; isto cobre a que ficou pela metade)
  const porDia = new Map<string, DiaBovespaLancado>()
  for (const r of imps) {
    const data = dia(r.data_min)
    if (!data) continue
    porDia.set(data, { data, nome: String(r.nome_arquivo ?? ''), negocios: num(r.linhas_novas), volume: num(((r.detalhes ?? {}) as Row).volume) })
  }

  let disponivel = true
  let semCliente: ContaBovespaSemCliente[] = []
  if (nc.error) {
    if (funcaoAusente(nc.error)) disponivel = false
    else erros.push(nc.error.message)
  } else {
    semCliente = ((nc.data ?? []) as Row[]).map(r => {
      const conta = String(r.conta ?? '?')
      return {
        conta, nome: str(r.nome_cliente), negocios: num(r.negocios), volume: num(r.volume), dias: num(r.dias),
        ultimo: dia(r.ultimo) || null, vinculavel: /^\d+$/.test(conta),
      }
    })
  }
  return { disponivel, dias: [...porDia.values()].sort((a, b) => a.data.localeCompare(b.data)), semCliente, erro: erros.length ? erros.join(' · ') : null }
}
