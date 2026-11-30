'use client'

// As linhas da aba Ativados: um giro que tirou o cliente da lista por linha, do mais novo para o mais
// antigo. É do navegador só por causa do "mostrar mais"; tudo o que aparece já vem calculado do servidor.
// Celular: o nome abre a ficha, a linha de apoio diz o que foi e em que dia, quem era o responsável, os
// dias e os contatos até ali e a comissão; os lotes do giro ficam à direita.
// Dias até o giro (Lucas, 29/11/2026): para caber nas sete colunas, o dia do giro e "o que foi" viraram uma coluna
// só ("Giro", com o dia na segunda linha), e a coluna nova fica ao lado dos contatos até o giro.
import Link from 'next/link'
import { useMemo, useState, type CSSProperties } from 'react'
import { Dica } from '@/components/ui/Dica'
import { LinhaVazia, TRACO, dataCurta, n0 } from '@/components/gestao/Celulas'
import { oQueFoi, textoComissao, textoResponsavelNaData, type LinhaAtivado } from '@/lib/gestao/ativacao'
import { motivoDoFora, type DiasAteOGiro } from '@/lib/gestao/diasAteOGiro'
import { expandir, type Compacto } from '@/lib/compacto'
import { fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'
import { BotaoMostrarMais, PASSO } from './partes'

const DICA_RESPONSAVEL = 'Quem estava no campo Campanha de ativação no dia do giro. “Sem data de entrada”: a pessoa está no campo, mas sem a data em que entrou. “Não registrado”: quem está no campo hoje entrou depois do giro e não há registro de quem estava antes.'
const DICA_CONTATOS = 'Contatos registrados até o dia do giro: todos, na primeira operação; na volta, os de depois do giro anterior.'
const DICA_COMISSAO = 'O evento que o motor de comissões tem para este giro (ativação ou reativação) e para quem foi, como aparece em Comissões. “Sem evento”: pelas regras de hoje, este giro não gerou comissão.'

// Os dias até o giro de uma linha: o número (no celular, por extenso), o traço com o motivo no "i" quando a primeira
// operação fica fora da conta, ou nada na volta de quem parou (a célula some do celular)
function CelulaDias({ d }: { d: DiasAteOGiro | null }) {
  if (!d) return <td className="num cel-sub vazio" />
  if (!('dias' in d)) {
    return (
      <td className="num cel-sub subtle">
        <span className="inline-flex items-center gap-1"><span className="md:hidden">dias até o giro</span>{TRACO}<Dica texto={motivoDoFora(d)} /></span>
      </td>
    )
  }
  return (
    <td className="num cel-sub">
      <span className="max-md:hidden">{fmtNum(d.dias)}</span>
      <span className="md:hidden">{d.dias === 0 ? 'giro no dia da migração' : `${fmtNum(d.dias)} ${d.dias === 1 ? 'dia' : 'dias'} até o giro`}</span>
    </td>
  )
}

export function TabelaAtivados({ linhas: compacto, base, vazio, dicaDias }: {
  linhas: Compacto<LinhaAtivado>   // já no filtro de responsável
  base: string
  vazio: string                    // o que dizer quando não há ninguém (com o que fazer)
  dicaDias: string                 // o "i" da coluna Dias até o giro (dicaDosDias): a regra e, sem a S71, o que ainda falta conferir
}) {
  const linhas = useMemo(() => expandir(compacto), [compacto])
  // volta para o primeiro passo quando o servidor manda outra lista (outro mês, outro responsável)
  const [limiteDe, setLimiteDe] = useState<{ base: unknown; n: number }>(() => ({ base: compacto, n: PASSO }))
  const limite = limiteDe.base === compacto ? limiteDe.n : PASSO
  const visiveis = linhas.slice(0, limite)

  return (
    <>
      <div className="tbl-wrap max-h-[70vh]">
        {/* celular: o lugar dos lotes à direita, justo para o nome e a linha de apoio ficarem com o resto */}
        <table className="tbl tbl-dense tbl-lista lista-abre" style={{ '--lista-direita': '4.25rem' } as CSSProperties}>
          <thead>
            <tr>
              <th>Cliente</th>
              <th>Giro</th>
              <th className="num">Lotes</th>
              {/* tablet em pé (768 a 1023 px): o cabeçalho e as células desta coluna e de Giro quebram a linha, e o
                  nome fica mais curto, para as sete colunas caberem sem a tabela rolar de lado (medido em 770 e 834 px) */}
              <th className="md:max-lg:whitespace-normal"><span className="inline-flex items-center gap-1">Responsável na data<Dica texto={DICA_RESPONSAVEL} /></span></th>
              {/* abaixo de 1280 px os nomes curtos, para as sete colunas caberem num notebook (o "i" diz o que contam) */}
              <th className="num"><span className="inline-flex items-center gap-1"><span className="xl:hidden">Dias</span><span className="max-xl:hidden">Dias até o giro</span><Dica texto={dicaDias} /></span></th>
              <th className="num"><span className="inline-flex items-center gap-1"><span className="xl:hidden">Contatos</span><span className="max-xl:hidden">Contatos até o giro</span><Dica texto={DICA_CONTATOS} /></span></th>
              <th><span className="inline-flex items-center gap-1">Comissão<Dica texto={DICA_COMISSAO} /></span></th>
            </tr>
          </thead>
          <tbody>
            {visiveis.length === 0 && <LinhaVazia colunas={7}>{vazio}</LinhaVazia>}
            {visiveis.map(l => {
              const nome = l.responsavel != null && 'nome' in l.responsavel
              return (
                // o mesmo cliente pode ter mais de um giro no mês (operou, parou e voltou): a chave leva o dia
                <tr key={`${l.cliente_id}|${l.dia}`}>
                  <td className="cel-titulo md:truncate md:max-lg:max-w-[140px] lg:max-xl:max-w-[180px] xl:max-w-[240px]">
                    <Link href={`${base}/clientes/${l.cliente_id}`} className="link font-medium">{l.nome}</Link>
                  </td>
                  {/* o que foi e, embaixo, o dia do giro; no celular os dois vão juntos ("Primeira operação em 18/11/26") */}
                  <td className="cel-sub max-md:whitespace-nowrap lg:whitespace-nowrap">
                    <span className="max-md:font-medium max-md:text-fg">{oQueFoi(l)}</span><span className="md:hidden"> em {dataCurta(l.dia)}</span>
                    <span className="block text-micro tabular-nums text-fg-muted max-md:hidden">{dataCurta(l.dia)}</span>
                  </td>
                  <td className="num cel-valor font-medium" data-rotulo={l.lotes === 1 ? 'lote' : 'lotes'}>{n0(l.lotes)}</td>
                  <td className={cn('cel-sub max-md:whitespace-nowrap lg:whitespace-nowrap', !nome && 'muted')} data-rotulo={nome ? 'ativação' : undefined}>{textoResponsavelNaData(l.responsavel)}</td>
                  <CelulaDias d={l.diasAteGiro} />
                  <td className="num cel-sub">
                    <span className="max-md:hidden">{n0(l.contatos)}</span>
                    <span className="md:hidden">{l.contatos ? `${fmtNum(l.contatos)} ${l.contatos === 1 ? 'contato' : 'contatos'}` : 'nenhum contato'}</span>
                  </td>
                  <td className={cn('cel-sub', !l.comissao.length && 'subtle')}>
                    {l.comissao.length > 0 && <span className="md:hidden">comissão: </span>}{textoComissao(l.comissao)}{l.comissao.length === 0 && <span className="md:hidden"> de comissão</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <BotaoMostrarMais restantes={linhas.length - visiveis.length} onClick={() => setLimiteDe({ base: compacto, n: limite + PASSO })} />
    </>
  )
}
