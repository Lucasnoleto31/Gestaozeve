'use client'

// As linhas da aba Ativados: um giro que tirou o cliente da lista por linha, do mais novo para o mais
// antigo. É do navegador só por causa do "mostrar mais"; tudo o que aparece já vem calculado do servidor.
// Celular: o nome abre a ficha, a linha de apoio diz o que foi e em que dia, quem era o responsável, os
// contatos até ali e a comissão; os lotes do giro ficam à direita.
import Link from 'next/link'
import { useMemo, useState, type CSSProperties } from 'react'
import { Dica } from '@/components/ui/Dica'
import { LinhaVazia, dataCurta, n0 } from '@/components/gestao/Celulas'
import { oQueFoi, textoComissao, textoResponsavelNaData, type LinhaAtivado } from '@/lib/gestao/ativacao'
import { expandir, type Compacto } from '@/lib/compacto'
import { fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'
import { BotaoMostrarMais, PASSO } from './partes'

const DICA_RESPONSAVEL = 'Quem estava no campo Campanha de ativação no dia do giro. “Sem data de entrada”: a pessoa está no campo, mas sem a data em que entrou. “Não registrado”: quem está no campo hoje entrou depois do giro e não há registro de quem estava antes.'
const DICA_CONTATOS = 'Contatos registrados até o dia do giro: todos, na primeira operação; na volta, os de depois do giro anterior.'
const DICA_COMISSAO = 'O evento que o motor de comissões tem para este giro (ativação ou reativação) e para quem foi, como aparece em Comissões. “Sem evento”: pelas regras de hoje, este giro não gerou comissão.'

export function TabelaAtivados({ linhas: compacto, base, vazio }: {
  linhas: Compacto<LinhaAtivado>   // já no filtro de responsável
  base: string
  vazio: string                    // o que dizer quando não há ninguém (com o que fazer)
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
              <th className="num">Giro</th>
              <th className="num">Lotes</th>
              <th>O que foi</th>
              <th><span className="inline-flex items-center gap-1">Responsável na data<Dica texto={DICA_RESPONSAVEL} /></span></th>
              {/* abaixo de 1280 px o nome curto, para as sete colunas caberem num notebook (o "i" diz até quando contam) */}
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
                  <td className="cel-titulo md:truncate md:max-xl:max-w-[180px] xl:max-w-[240px]">
                    <Link href={`${base}/clientes/${l.cliente_id}`} className="link font-medium">{l.nome}</Link>
                  </td>
                  {/* no celular o dia do giro vai junto do que foi ("Primeira operação em 18/11/26") */}
                  <td className="num whitespace-nowrap">{dataCurta(l.dia)}</td>
                  <td className="num cel-valor font-medium" data-rotulo={l.lotes === 1 ? 'lote' : 'lotes'}>{n0(l.lotes)}</td>
                  <td className="cel-sub whitespace-nowrap"><span className="max-md:font-medium max-md:text-fg">{oQueFoi(l)}</span><span className="md:hidden"> em {dataCurta(l.dia)}</span></td>
                  <td className={cn('cel-sub whitespace-nowrap', !nome && 'muted')} data-rotulo={nome ? 'ativação' : undefined}>{textoResponsavelNaData(l.responsavel)}</td>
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
