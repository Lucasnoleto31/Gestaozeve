// Clientes › Mapa: a leitura da aba. A página lê antes de desenhar porque o cabeçalho também precisa dela
// (a lista de parceiros do filtro fica ao lado do mês). Só servidor.
import type { Contexto } from '@/lib/gestao/pagina'
import { clientesPorUf, parceirosDosCodigos } from '@/lib/gestao/consultas'
import { listaDaCorretora, parceirosDeParticipacao } from '@/lib/gestao/consultasParceirosCliente'
import { clientesPorEstado, type PorEstado } from '@/lib/gestao/estados'
import { contarPorParceiro, ehDoParceiro, parceiroEscolhido, parceirosPorCliente } from '@/lib/gestao/parceiroDoCliente'

export type DadosDoMapa = {
  por: PorEstado                                   // a conta por estado (da base inteira ou só do parceiro escolhido)
  parceiros: { nome: string; clientes: number }[]  // parceiros com participação que têm cliente nesta corretora
  parceiro: string | null                          // o parceiro escolhido em ?parceiro= (null = todos)
}

export async function dadosDoMapa(ctx: Contexto): Promise<DadosDoMapa> {
  const { corretora, mesRef } = ctx
  const [clientes, doCodigo, listas, permitidos] = await Promise.all([
    clientesPorUf(corretora, mesRef), parceirosDosCodigos(corretora), listaDaCorretora(corretora), parceirosDeParticipacao(corretora),
  ])
  const porCliente = parceirosPorCliente(clientes, { doCodigo, listas, mes: mesRef }, permitidos)
  const parceiros = contarPorParceiro(porCliente)
  const parceiro = parceiroEscolhido(ctx.q.parceiro, parceiros)
  const base = parceiro ? clientes.filter(c => ehDoParceiro(porCliente[c.cliente_id], parceiro)) : clientes
  return { por: clientesPorEstado(base), parceiros, parceiro }
}
