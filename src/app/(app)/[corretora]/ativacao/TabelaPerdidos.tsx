'use client'

// As linhas da aba Perdidos, com o "Desfazer" de cada uma (Lucas, 23/11/2026: "Dá pra desfazer"). O botão
// se chama exatamente "Desfazer": texto à vista, sem aria-label por linha; o link do nome diz de quem é.
// Quem é desfeito sai da tabela na hora (vale enquanto os dados do servidor são os mesmos, como na Fila).
import Link from 'next/link'
import { useMemo, useState, type CSSProperties } from 'react'
import { Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Dica } from '@/components/ui/Dica'
import { useToast } from '@/components/ui/Toast'
import { LinhaVazia, TRACO, dataCurta } from '@/components/gestao/Celulas'
import { desfazerPerdido } from '@/lib/gestao/acoesAtivacao'
import { textoContatos, textoResponsavel, type LinhaPerdido } from '@/lib/gestao/ativacao'
import type { Corretora } from '@/lib/corretoras'
import { expandir, type Compacto } from '@/lib/compacto'
import { cn } from '@/lib/utils'
import { BotaoMostrarMais, CelulaSituacao, PASSO, contatosPorExtenso } from './partes'

const DICA_RESPONSAVEL = 'Quem era o responsável pela ativação quando o cliente foi marcado como perdido.'
const DICA_CONTATOS = 'Os contatos da rodada em que o cliente foi marcado: para quem nunca operou, todos os já feitos com ele nesta corretora; para quem parou, só os de depois do último giro.'

type Desfeitos = { base: unknown; ids: Set<string> }

export function TabelaPerdidos({ linhas: compacto, corretora, base, hoje, vazio }: {
  linhas: Compacto<LinhaPerdido>   // as marcas que ainda valem, já no filtro de responsável e de mês
  corretora: Corretora
  base: string
  hoje: string
  vazio: string                    // o que dizer quando não há ninguém (com o que fazer)
}) {
  const { avisar } = useToast()
  const doServidor = useMemo(() => expandir(compacto), [compacto])
  // volta para o primeiro passo quando o servidor manda outra lista (outro mês, outro responsável)
  const [limiteDe, setLimiteDe] = useState<{ base: unknown; n: number }>(() => ({ base: compacto, n: PASSO }))
  const limite = limiteDe.base === compacto ? limiteDe.n : PASSO
  // quem foi desfeito aqui; quando o servidor manda a lista nova (já sem ele), isto é esquecido
  const [desfeitosDe, setDesfeitosDe] = useState<Desfeitos>(() => ({ base: compacto, ids: new Set() }))
  const desfeitos = desfeitosDe.base === compacto ? desfeitosDe.ids : null
  const [salvando, setSalvando] = useState<Set<string>>(() => new Set())

  const linhas = useMemo(() => (desfeitos ? doServidor.filter(l => !desfeitos.has(l.cliente_id)) : doServidor), [doServidor, desfeitos])
  const visiveis = linhas.slice(0, limite)

  const desfazer = async (l: LinhaPerdido) => {
    const id = l.cliente_id
    if (salvando.has(id)) return
    const baseNoClique = compacto
    setSalvando(s => new Set(s).add(id))
    const r = await desfazerPerdido(corretora, id)
    setSalvando(s => { const n = new Set(s); n.delete(id); return n })
    if (!r.ok) { avisar({ titulo: 'Não consegui desfazer', detalhe: r.erro, tom: 'loss' }); return }
    setDesfeitosDe(d => ({ base: baseNoClique, ids: new Set<string>(d.base === baseNoClique ? d.ids : []).add(id) }))
    avisar({ titulo: `Voltou para a lista · ${l.nome}`, detalhe: 'Está de novo na aba Para chamar.', tom: 'gain' })
  }

  return (
    <>
      <div className="tbl-wrap max-h-[70vh]">
        {/* celular: o lugar do botão "Desfazer", à direita da linha, com folga (o botão tem perto de 110 px;
            justo demais, o texto da linha encostava nele) */}
        <table className="tbl tbl-dense tbl-lista" style={{ '--lista-direita': '7.25rem' } as CSSProperties}>
          <thead>
            <tr>
              <th>Cliente</th>
              <th>Situação</th>
              {/* abaixo de 1280 px a coluna leva o nome curto que tem em Clientes ("Ativação"), como em Para chamar;
                  em tablet em pé os contatos saem da tabela, para o "Desfazer" não ir para trás da rolagem */}
              <th><span className="inline-flex items-center gap-1"><span className="xl:hidden">Ativação</span><span className="max-xl:hidden">Responsável pela ativação</span><Dica texto={DICA_RESPONSAVEL} /></span></th>
              <th className="md:max-lg:hidden"><span className="inline-flex items-center gap-1">Contatos<Dica texto={DICA_CONTATOS} /></span></th>
              <th>Motivo</th>
              <th>Marcado em</th>
              <th><span className="sr-only">Desfazer</span></th>
            </tr>
          </thead>
          <tbody>
            {visiveis.length === 0 && <LinhaVazia colunas={7}>{vazio}</LinhaVazia>}
            {visiveis.map(l => {
              const gravando = salvando.has(l.cliente_id)
              return (
                <tr key={l.cliente_id}>
                  <td className="cel-titulo md:truncate md:max-xl:max-w-[170px] xl:max-w-[220px]">
                    <Link href={`${base}/clientes/${l.cliente_id}`} className="link font-medium max-md:inline-flex max-md:min-h-11 max-md:items-center">{l.nome}</Link>
                  </td>
                  {/* em tablet em pé a coluna Contatos sai da tabela e o número vem para cá: nada some */}
                  <CelulaSituacao linha={l} hoje={hoje} tablet={contatosPorExtenso(l, hoje)} />
                  <td className={cn('cel-sub whitespace-nowrap', !l.responsavel && 'muted')} data-rotulo={l.responsavel ? 'ativação' : undefined}>{textoResponsavel(l.responsavel)}</td>
                  <td className={cn('cel-sub whitespace-nowrap md:max-lg:hidden', !l.contatos && 'muted')}>
                    <span className="max-md:hidden">{textoContatos(l, hoje)}</span>
                    <span className="md:hidden">{contatosPorExtenso(l, hoje)}</span>
                  </td>
                  <td className={cn('cel-sub md:max-xl:max-w-[160px] xl:max-w-[220px]', !l.motivo && 'subtle vazio')}>{l.motivo ?? TRACO}</td>
                  <td className="cel-sub whitespace-nowrap" data-rotulo="marcado em">
                    <span className="tabular-nums">{dataCurta(l.marcado_em)}</span>
                    {l.marcado_por_nome && <span className="block text-micro text-fg-muted max-md:inline max-md:text-label"> por {l.marcado_por_nome}</span>}
                  </td>
                  <td className="cel-acoes md:w-px md:text-right">
                    <Button variant="ghost" size="xs" className="max-md:h-11 max-md:border-line max-md:px-3 max-md:text-dense! max-md:text-fg" loading={gravando} onClick={() => desfazer(l)}>
                      {!gravando && <Undo2 className="h-3.5 w-3.5" aria-hidden />}Desfazer
                    </Button>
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
