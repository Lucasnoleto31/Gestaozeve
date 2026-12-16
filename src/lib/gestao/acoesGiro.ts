'use server'

// Resumo do giro de um dia (lotes, contas e receita do dia, receita do mês e o mês anterior no mesmo ponto) no
// formato da mensagem de WhatsApp: a Importação chama depois de cada subida da planilha e o Giro diário sob
// demanda. As contas são as da aba Agora do Giro diário (giro.ts), sobre a mesma leitura.
import { corretoraValida, equipe } from './guard'
import { diario } from './consultas'
import { CORRETORA_LABEL } from '@/lib/corretoras'
import { receitaDoMesAnterior, situacaoAtual } from './giro'
import { ehIso, somarMeses } from './meses'
import { mensagemGiro } from './mensagens'
import type { Resultado } from './tipos'

export type ResumoGiro = { texto: string; dia: string; lotes: number; receita: number }

export async function resumoGiroDoDia(corretoraIn: string, dia: string): Promise<Resultado<ResumoGiro>> {
  try {
    const corretora = await corretoraValida(corretoraIn)
    await equipe()
    if (!ehIso(dia)) throw new Error('Dia inválido')
    const s = situacaoAtual(await diario(corretora, somarMeses(`${dia.slice(0, 7)}-01`, -1), dia), dia)
    if (!s.dia) throw new Error(`Sem lotes lançados em ${dia.slice(8, 10)}/${dia.slice(5, 7)}`)
    const texto = mensagemGiro({
      corretora: CORRETORA_LABEL[corretora], dia, lotes: s.dia.lotes, clientes: s.dia.clientes, receita: s.dia.receita,
      receitaMes: s.mes.receita, anterior: receitaDoMesAnterior(s),
    })
    return { ok: true, dados: { texto, dia, lotes: s.dia.lotes, receita: s.dia.receita } }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Erro inesperado' }
  }
}
