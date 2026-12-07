// O que sai da parte de um parceiro num mês (S72), para a página dele em Comissões: o extrato do mês fechado
// (o valor combinado e pago, com as linhas que o escritório mandou) ou a conta do bruto ao líquido quando há
// custos cadastrados (percentuais da Genial e a plataforma do mês). Sem custo e sem fechamento, não aparece.
import { mesLongo } from '@/lib/gestao/meses'
import { fmtBRL2 } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Panel } from '@/components/ui/Panel'
import type { ContaMesParceiro, LinhaExtrato } from '@/lib/gestao/custosParceiros'

const pctTexto = (p: number) => `${p.toLocaleString('pt-BR', { maximumFractionDigits: 4 })} %`
const valor = (v: number) => (v < 0 ? `(${fmtBRL2(-v)})` : fmtBRL2(v))

function Linha({ rotulo, v, tipo, nota }: { rotulo: string; v: number; tipo: LinhaExtrato['tipo']; nota?: string }) {
  const forte = tipo === 'subtotal' || tipo === 'total'
  return (
    <div className={cn('flex items-baseline justify-between gap-3 py-2', tipo === 'total' && 'bg-surface-2 px-2 font-semibold', tipo === 'subtotal' && 'font-medium')}>
      <div className="min-w-0">
        <p className={cn('text-dense', tipo === 'info' ? 'text-fg-muted' : 'text-fg')}>{tipo === 'custo' ? `(−) ${rotulo}` : tipo === 'subtotal' ? `(=) ${rotulo}` : rotulo}</p>
        {nota && <p className="text-label text-fg-subtle">{nota}</p>}
      </div>
      <p className={cn('num shrink-0 text-dense', tipo === 'custo' && 'text-loss', tipo === 'info' && 'text-fg-muted', forte && 'text-fg')}>{valor(v)}</p>
    </div>
  )
}

export function CustosDoMes({ conta, parceiro }: { conta: ContaMesParceiro; parceiro: string }) {
  const nome = mesLongo(conta.mes)
  if (conta.fechado) {
    const f = conta.fechado
    return (
      <Panel title={`${nome} fechado no valor pago`}
        subtitle={<>O valor a receber de {parceiro} neste mês é o combinado e pago: {fmtBRL2(f.valor)}. Pela regra, sem custos, seria {fmtBRL2(conta.bruto)}.{f.observacao ? ` ${f.observacao}.` : ''}</>}>
        {f.linhas.length > 0
          ? <div className="max-w-xl divide-y divide-line">{f.linhas.map((l, i) => <Linha key={`${i}:${l.rotulo}`} rotulo={l.rotulo} v={l.valor} tipo={l.tipo} />)}</div>
          : <p className="text-dense text-fg-muted">Sem extrato: o mês foi fechado só pelo valor pago.</p>}
        <p className="mt-3 text-label text-fg-subtle">Valores entre parênteses são deduções. As linhas são as do extrato de repasse do escritório; a tabela de clientes abaixo continua mostrando o que o sistema calcula pela regra.</p>
      </Panel>
    )
  }
  if (!conta.comCustos) return null
  const totalCustos = conta.custos.reduce((s, c) => s + c.valor, 0)
  return (
    <Panel title={`Do bruto ao líquido em ${nome}`}
      subtitle={`A parte de ${parceiro} na corretagem e na zeragem paga os custos do escritório; o incentivo${conta.btg ? ' e o BTG' : ''} entram por inteiro.`}>
      <div className="max-w-xl divide-y divide-line">
        <Linha rotulo="Parte na corretagem e na zeragem" v={conta.parteReceita} tipo="receita" />
        {conta.custos.map(c => (
          <Linha key={c.item} rotulo={c.pct != null ? `${c.item} (${pctTexto(c.pct)})` : c.item} v={-c.valor} tipo="custo"
            nota={c.pct == null ? `a parte dele de ${fmtBRL2(c.base)} do mês` : undefined} />
        ))}
        <Linha rotulo="Repasse sobre o resultado líquido" v={conta.repasse} tipo="subtotal"
          nota={conta.parteReceita - totalCustos < 0 ? 'os custos passaram da parte dele: o repasse fica em zero' : undefined} />
        {conta.parteIncentivo > 0 && <Linha rotulo="Parte do incentivo" v={conta.parteIncentivo} tipo="parte" />}
        {conta.outros > 0 && <Linha rotulo="Outras corretoras" v={conta.outros} tipo="parte" />}
        {conta.btg > 0 && <Linha rotulo="BTG" v={conta.btg} tipo="parte" />}
        <Linha rotulo="A receber" v={conta.total} tipo="total" />
      </div>
      {!conta.custos.some(c => c.pct == null) && (
        <p className="mt-3 text-label text-fg-subtle">A plataforma de {nome} ainda não foi lançada: lance em Pagamentos e regras › Custos do mês.</p>
      )}
    </Panel>
  )
}
