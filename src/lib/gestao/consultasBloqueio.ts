// Os dias em que o grupo de corretagem do cliente esteve bloqueado (tabela corretagem_bloqueios, S74). Só servidor; as
// regras estão em bloqueio.ts. Sem a S74 a tabela não existe: a ficha fica sem a data do bloqueio e nada muda na receita.
import type { Corretora } from '@/lib/corretoras'
import { equipe, falha, str } from './guard'
import { relacaoAusente } from './ativacao'
import { bloqueadoNoDia, type Bloqueio } from './bloqueio'

type Row = Record<string, unknown>
const ler = (r: Row): Bloqueio => ({ desde: String(r.desde), volta_em: str(r.volta_em) })

// Os bloqueios de um cliente, do mais antigo para o mais novo. null = a S74 ainda não rodou
export async function bloqueiosDoCliente(corretora: Corretora, clienteId: string): Promise<Bloqueio[] | null> {
  const { db } = await equipe()
  const { data, error } = await db.from('corretagem_bloqueios').select('desde, volta_em').eq('corretora', corretora).eq('cliente_id', clienteId).order('desde')
  if (error) { if (relacaoAusente(error)) return null; falha(error, 'corretagem_bloqueios') }
  return ((data ?? []) as Row[]).map(ler)
}

// Quem estava bloqueado num dia (Operações do dia)
export async function bloqueadosNoDia(corretora: Corretora, dia: string): Promise<Set<string>> {
  const { db } = await equipe()
  const { data, error } = await db.from('corretagem_bloqueios').select('cliente_id, desde, volta_em').eq('corretora', corretora).lte('desde', dia)
  if (error) { if (relacaoAusente(error)) return new Set(); falha(error, 'corretagem_bloqueios') }
  return new Set(((data ?? []) as Row[]).filter(r => bloqueadoNoDia([ler(r)], dia)).map(r => String(r.cliente_id)))
}
