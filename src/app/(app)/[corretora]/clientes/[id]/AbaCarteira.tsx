// Ficha do cliente › Carteira (pedido do Lucas, 27/11/2026: "o que ele tem e quanto % em cada classe").
// Nesta primeira parte, o cadastro de consórcio e seguro (S65): são do cliente, aparecem nas fichas das duas
// corretoras, e a comissão de cada um sai da regra de quem vendeu (consorcioSeguro.ts), calculada aqui no
// servidor. A posição de cada corretora (ações, renda fixa, fundos…) entra quando os arquivos de posição
// (DIVERSIFICADOR da Genial, relatório do BTG) forem importados.
import type { Contexto } from '@/lib/gestao/pagina'
import { protecoesDoCliente, regrasDeProtecao, type RegrasDaCorretora } from '@/lib/gestao/consultasCarteira'
import { comissaoConsorcio, comissaoSeguro, somaParcelas, textoRegraConsorcio, textoRegraSeguro, type Parcela } from '@/lib/gestao/consorcioSeguro'
import { mesCurto } from '@/lib/gestao/meses'
import { CORRETORA_LABEL } from '@/lib/corretoras'
import { r0 } from '@/components/gestao/Celulas'
import { Panel } from '@/components/ui/Panel'
import { ConsorciosSeguros, type ItemProtecao } from './ConsorciosSeguros'

const pct = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} %`
const valorDoForm = (n: number | null) => (n == null ? '' : n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))

// A comissão é a da Zeve depois do imposto do escritório (no BTG; na Genial não há imposto e as duas são iguais),
// como a "Comissão líquida" do fora do giro e do Banking no Fechamento do BTG.
// "R$ 3.000,00 em nov/26" · "R$ 100,00 por mês, de nov/26 a out/28"
function textoDaComissao(ps: Parcela[]): string {
  if (!ps.length) return 'sem regra de comissão para esta corretora'
  if (ps.length === 1) return `${r0(ps[0].liquida)} em ${mesCurto(ps[0].mes)}`
  const iguais = ps.every(p => p.liquida === ps[0].liquida)
  return `${iguais ? `${r0(ps[0].liquida)} por mês` : `${ps.length} parcelas`}, de ${mesCurto(ps[0].mes)} a ${mesCurto(ps[ps.length - 1].mes)}`
}
// a regra e, onde há imposto do escritório (BTG), quanto era antes dele
function dicaDaComissao(regraTexto: string | null, ps: Parcela[], r: RegrasDaCorretora): string {
  const t = somaParcelas(ps)
  return [regraTexto ? `Regra: ${regraTexto}.` : null, r.impostoPct > 0 && ps.length ? `Antes do imposto de ${pct(r.impostoPct)}: ${r0(t.parte)}.` : null].filter(Boolean).join(' ')
}

export async function AbaCarteira({ ctx, id, admin }: { ctx: Contexto; id: string; admin: boolean }) {
  const [protecoes, regras] = await Promise.all([protecoesDoCliente(id), regrasDeProtecao()])

  const itens: ItemProtecao[] = [
    ...protecoes.consorcios.map(c => {
      const r = regras[c.vendido_por], ps = comissaoConsorcio(c, r.consorcio, r.impostoPct)
      return {
        tipo: 'consorcio' as const, id: c.id, vendido_por: c.vendido_por, titulo: c.administradora ? `Consórcio · ${c.administradora}` : 'Consórcio',
        valor: c.valor_carta, rotuloValor: 'carta', mensal: c.parcela, inicio: c.inicio, fim: c.fim, observacao: c.observacao,
        comissao: somaParcelas(ps).liquida, comissaoTexto: textoDaComissao(ps), comissaoDica: dicaDaComissao(r.consorcio ? textoRegraConsorcio(r.consorcio) : null, ps, r),
        campos: { vendido_por: c.vendido_por, administradora: c.administradora ?? '', valor_carta: valorDoForm(c.valor_carta), parcela: valorDoForm(c.parcela), inicio: c.inicio, fim: c.fim ?? '', observacao: c.observacao ?? '' },
      }
    }),
    ...protecoes.seguros.map(s => {
      const r = regras[s.vendido_por], ps = comissaoSeguro(s, r.seguro, r.impostoPct)
      const nome = s.tipo ? `Seguro ${s.tipo.toLowerCase()}` : 'Seguro'
      return {
        tipo: 'seguro' as const, id: s.id, vendido_por: s.vendido_por, titulo: s.seguradora ? `${nome} · ${s.seguradora}` : nome,
        valor: s.capital_segurado, rotuloValor: 'capital', mensal: s.premio_mensal, inicio: s.inicio, fim: s.fim, observacao: s.observacao,
        comissao: somaParcelas(ps).liquida, comissaoTexto: textoDaComissao(ps), comissaoDica: dicaDaComissao(r.seguro ? textoRegraSeguro(r.seguro) : null, ps, r),
        campos: { vendido_por: s.vendido_por, tipo: s.tipo ?? '', seguradora: s.seguradora ?? '', capital_segurado: valorDoForm(s.capital_segurado), premio_mensal: valorDoForm(s.premio_mensal), inicio: s.inicio, fim: s.fim ?? '', observacao: s.observacao ?? '' },
      }
    }),
  ]

  return (
    <div className="grid gap-8">
      <Panel title={`Posição ${ctx.corretora === 'BTG' ? 'no' : 'na'} ${CORRETORA_LABEL[ctx.corretora]}`}
        subtitle="Patrimônio, a data da posição e quanto há em cada classe (ações, renda fixa, fundos…).">
        <p className="text-dense text-fg-muted">
          A posição entra quando o arquivo da corretora for importado ({ctx.corretora === 'GENIAL' ? 'o DIVERSIFICADOR de cada dia' : 'o relatório de posição dos clientes'}).
        </p>
      </Panel>
      <ConsorciosSeguros clienteId={id} corretora={ctx.corretora} itens={itens} admin={admin} disponivel={protecoes.disponivel} />
    </div>
  )
}
