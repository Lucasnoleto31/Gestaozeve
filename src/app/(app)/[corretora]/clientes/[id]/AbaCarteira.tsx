// Ficha do cliente › Carteira (pedido do Lucas, 27/11/2026: "o que ele tem e quanto % em cada classe").
// Em cima, a posição: no BTG, o saldo em conta de cada dia e o patrimônio por classe (S68, Importar › Posição e
// saldo do BTG); na Genial, quando o arquivo dela (DIVERSIFICADOR) chegar. No meio, as ações que o cliente negociou no
// mês da ficha (Lucas, 30/11/2026: "na aba carteira não carregou o bovespa dele"; AcoesNegociadas.tsx). Embaixo, o
// cadastro de consórcio e seguro (S65): são do cliente, aparecem nas fichas das duas corretoras, e a comissão de cada
// um sai da regra de quem vendeu (consorcioSeguro.ts), calculada aqui no servidor.
import type { Contexto } from '@/lib/gestao/pagina'
import { parceiroDoCliente, posicaoDoClienteNaCorretora, posicaoPorDia, protecoesDoCliente, regrasDeProtecao, type RegrasDaCorretora } from '@/lib/gestao/consultasCarteira'
import { acoesDaFicha } from '@/lib/gestao/consultasAcoesDaFicha'
import { temPosicao, ultimoDiaDeBase } from '@/lib/gestao/carteira'
import { Dica } from '@/components/ui/Dica'
import {
  comParceiro, comissaoConsorcio, comissaoSeguro, somaParcelas, textoRegraConsorcio, textoRegraSeguro,
  type Parcela, type ParcelaDividida, type ParceiroDaParcela,
} from '@/lib/gestao/consorcioSeguro'
import { mesCurto } from '@/lib/gestao/meses'
import { CORRETORA_LABEL, type Corretora } from '@/lib/corretoras'
import { r0 } from '@/components/gestao/Celulas'
import { Panel } from '@/components/ui/Panel'
import { ConsorciosSeguros, type ItemProtecao } from './ConsorciosSeguros'
import { PosicaoCliente } from './PosicaoCliente'
import { AcoesNegociadas } from './AcoesNegociadas'

const pct = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} %`
const AJUDA_POSICAO = 'O saldo em conta de cada dia (Saldo em CC D0) e o patrimônio por classe da última Base BTG.'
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
// a regra, no cliente de parceiro do BTG a parte do parceiro (a divisão do fora do giro) e, onde há imposto do
// escritório (BTG), quanto era antes dele
function dicaDaComissao(regraTexto: string | null, ps: ParcelaDividida[], r: RegrasDaCorretora, parceiro: ParceiroDaParcela | null): string {
  const t = somaParcelas(ps), doParceiro = ps.reduce((s, p) => s + p.parceiro, 0)
  return [
    regraTexto ? `Regra: ${regraTexto}.` : null,
    parceiro && ps.length ? `Cliente de ${parceiro.nome}: o parceiro leva ${r0(doParceiro)}, e a Zeve ${pct(((100 - parceiro.pctParceiro) * parceiro.pctEscritorio) / 100)} da comissão, pela divisão do fora do giro.` : null,
    r.impostoPct > 0 && ps.length ? `Antes do imposto de ${pct(r.impostoPct)}: ${r0(t.parte)}.` : null,
  ].filter(Boolean).join(' ')
}

export async function AbaCarteira({ ctx, id, admin }: { ctx: Contexto; id: string; admin: boolean }) {
  const comPosicao = temPosicao(ctx.corretora)
  // a posição do cliente e os dias da corretora (o último dia de Base dá a composição por classe) e as ações que ele
  // negociou (leitura tolerante: null = o bloco não aparece)
  const [protecoes, regras, posicao, diasPosicao, acoes] = await Promise.all([
    protecoesDoCliente(id), regrasDeProtecao(), comPosicao ? posicaoDoClienteNaCorretora(ctx.corretora, id) : Promise.resolve(null),
    comPosicao ? posicaoPorDia(ctx.corretora) : Promise.resolve([]),
    acoesDaFicha(ctx.corretora, id),
  ])
  // o parceiro com participação do cliente em cada corretora que vendeu (só o BTG tem a divisão)
  const vendedoras = [...new Set([...protecoes.consorcios, ...protecoes.seguros].map(x => x.vendido_por))]
  const parceiros = new Map<Corretora, ParceiroDaParcela | null>(await Promise.all(vendedoras.map(async v => [v, await parceiroDoCliente(v, id)] as const)))
  const parceiroDe = (v: Corretora) => parceiros.get(v) ?? null

  const itens: ItemProtecao[] = [
    ...protecoes.consorcios.map(c => {
      const r = regras[c.vendido_por], ps = comParceiro(comissaoConsorcio(c, r.consorcio, r.impostoPct), parceiroDe(c.vendido_por), r.impostoPct)
      return {
        tipo: 'consorcio' as const, id: c.id, vendido_por: c.vendido_por, titulo: c.administradora ? `Consórcio · ${c.administradora}` : 'Consórcio',
        valor: c.valor_carta, rotuloValor: 'carta', mensal: c.parcela, inicio: c.inicio, fim: c.fim, observacao: c.observacao,
        comissao: somaParcelas(ps).liquida, comissaoTexto: textoDaComissao(ps), comissaoDica: dicaDaComissao(r.consorcio ? textoRegraConsorcio(r.consorcio) : null, ps, r, parceiroDe(c.vendido_por)),
        campos: { vendido_por: c.vendido_por, administradora: c.administradora ?? '', valor_carta: valorDoForm(c.valor_carta), parcela: valorDoForm(c.parcela), inicio: c.inicio, fim: c.fim ?? '', observacao: c.observacao ?? '' },
      }
    }),
    ...protecoes.seguros.map(s => {
      const r = regras[s.vendido_por], ps = comParceiro(comissaoSeguro(s, r.seguro, r.impostoPct), parceiroDe(s.vendido_por), r.impostoPct)
      const nome = s.tipo ? `Seguro ${s.tipo.toLowerCase()}` : 'Seguro'
      return {
        tipo: 'seguro' as const, id: s.id, vendido_por: s.vendido_por, titulo: s.seguradora ? `${nome} · ${s.seguradora}` : nome,
        valor: s.capital_segurado, rotuloValor: 'capital', mensal: s.premio_mensal, inicio: s.inicio, fim: s.fim, observacao: s.observacao,
        comissao: somaParcelas(ps).liquida, comissaoTexto: textoDaComissao(ps), comissaoDica: dicaDaComissao(r.seguro ? textoRegraSeguro(r.seguro) : null, ps, r, parceiroDe(s.vendido_por)),
        campos: { vendido_por: s.vendido_por, tipo: s.tipo ?? '', seguradora: s.seguradora ?? '', capital_segurado: valorDoForm(s.capital_segurado), premio_mensal: valorDoForm(s.premio_mensal), inicio: s.inicio, fim: s.fim ?? '', observacao: s.observacao ?? '' },
      }
    }),
  ]

  return (
    <div className="grid gap-8">
      {/* no BTG, a explicação das duas planilhas fica no subtítulo no computador e no "i" no celular */}
      <Panel title={<>Posição {ctx.corretora === 'BTG' ? 'no' : 'na'} {CORRETORA_LABEL[ctx.corretora]}{comPosicao && <> <Dica texto={AJUDA_POSICAO} className="md:hidden" /></>}</>}
        subtitle={comPosicao ? <span className="max-md:hidden">{AJUDA_POSICAO}</span> : 'Patrimônio, a data da posição e quanto há em cada classe (ações, renda fixa, fundos…).'}>
        {comPosicao ? <PosicaoCliente valores={posicao} diaDaBase={ultimoDiaDeBase(diasPosicao)} /> : (
          <p className="text-dense text-fg-muted">
            A posição entra quando o arquivo da corretora for importado ({ctx.corretora === 'GENIAL' ? 'o DIVERSIFICADOR de cada dia' : 'o relatório de posição dos clientes'}).
          </p>
        )}
      </Panel>
      {acoes && <AcoesNegociadas acoes={acoes} ctx={ctx} id={id} />}
      <ConsorciosSeguros clienteId={id} corretora={ctx.corretora} itens={itens} admin={admin} disponivel={protecoes.disponivel} />
    </div>
  )
}
