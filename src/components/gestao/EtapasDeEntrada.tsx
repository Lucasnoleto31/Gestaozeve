'use client'

// As etapas de entrada do cliente novo (S70), na ordem: Conta aberta e Vínculo confirmado (automáticas, só
// mostradas), as manuais de Parâmetros e o Primeiro giro (automática, pendente enquanto o cliente não opera).
// Duas peças, usadas pela lista da Ativação e pela ficha do cliente:
//  - ListaDeEtapas: as etapas com as ações das manuais: "marcar" (com o dia em que foi cumprida, padrão hoje e
//    nunca futuro), "não se aplica" (nas que aceitam), "mudar a data" e "desmarcar";
//  - JanelaDasEtapas: a mesma lista numa janela da casa ("Etapas de entrada", com o nome do cliente embaixo).
// Quem chama grava e devolve as marcas novas; aqui não há estado do servidor, só o dia escrito em cada etapa.
// Nada aqui abre diálogo do navegador, e nenhum texto repete o nome de um botão da linha da Ativação (a rotina
// automática acha os botões pelo texto).
import { useState } from 'react'
import { Check, Circle, Minus } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Alert } from '@/components/ui/Alert'
import {
  NOME_CONTA_ABERTA, NOME_PRIMEIRO_GIRO, NOME_VINCULO, erroNaData, etapaAtual, type EstadoDaMarca, type EtapaDeEntrada, type MarcaDeEtapa,
} from '@/lib/gestao/etapas'
import { DATA_MINIMA_DO_CONTATO } from '@/lib/gestao/contatos'
import { cn } from '@/lib/utils'

// O que o sistema já sabe do cliente (as automáticas): a conta no export e o status Migrado com a data de migração
export type EtapasAutomaticas = { contaAberta: boolean; migrado: boolean; recusou?: boolean; migracao: string | null }
export type AcaoDaEtapa = EstadoDaMarca | 'desmarcar'
// O que está sendo gravado (o botão gira e os outros esperam): a etapa e a ação
export const gravandoEtapa = (etapaId: string, acao: AcaoDaEtapa): string => `${etapaId}:${acao}`

export type PropsDaLista = {
  etapas: readonly EtapaDeEntrada[]       // as manuais que valem na corretora, na ordem (etapasDaCorretora)
  marcas: readonly MarcaDeEtapa[]         // as marcas do cliente
  automaticas: EtapasAutomaticas
  hoje: string
  gravando: string | null
  onGravar: (etapaId: string, acao: AcaoDaEtapa, data: string | null) => void
}

const ddmmaa = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`
const BOTAO = 'max-md:h-11 max-md:text-dense!'

function Marcador({ estado }: { estado: 'feita' | 'nao_se_aplica' | 'pendente' }) {
  if (estado === 'feita') return <Check className="mt-0.5 h-4 w-4 shrink-0 text-gain" aria-hidden />
  if (estado === 'nao_se_aplica') return <Minus className="mt-0.5 h-4 w-4 shrink-0 text-fg-subtle" aria-hidden />
  return <Circle className="mt-0.5 h-4 w-4 shrink-0 text-fg-subtle" aria-hidden />
}

function Automatica({ nome, feita, detalhe }: { nome: string; feita: boolean; detalhe: string }) {
  return (
    <li className="flex items-start gap-2.5 py-3">
      <Marcador estado={feita ? 'feita' : 'pendente'} />
      <div className="min-w-0">
        <p className="text-dense font-medium text-fg">{nome}</p>
        <p className="text-label text-fg-muted">{detalhe}</p>
      </div>
    </li>
  )
}

// Uma etapa manual. O dia escrito no campo é só da tela: começa em hoje (ou no dia em que foi cumprida) e volta
// a começar quando a marca muda (a chave da linha muda junto)
function Manual({ etapa, marca, deAgora, hoje, gravando, onGravar }: {
  etapa: EtapaDeEntrada; marca: MarcaDeEtapa | undefined; deAgora: boolean; hoje: string; gravando: string | null; onGravar: PropsDaLista['onGravar']
}) {
  const estado = marca?.estado ?? null
  const [dia, setDia] = useState(estado === 'cumprida' && marca?.data ? marca.data : hoje)
  const ocupada = gravando != null
  const erro = erroNaData(dia, hoje)
  const quem = marca?.por ? ` · ${marca.por}` : ''
  const situacao = estado === 'cumprida' ? `cumprida em ${marca?.data ? ddmmaa(marca.data) : 'data não informada'}${quem}`
    : estado === 'nao_se_aplica' ? `não se aplica${quem}` : deAgora ? 'pendente · etapa de agora' : 'pendente'
  const botao = (acao: AcaoDaEtapa, rotulo: string, variant: 'secondary' | 'ghost', desligado = false) => (
    <Button variant={variant} size="xs" className={BOTAO} loading={gravando === gravandoEtapa(etapa.id, acao)} disabled={ocupada || desligado}
      onClick={() => onGravar(etapa.id, acao, acao === 'cumprida' ? dia : null)}>{rotulo}</Button>
  )
  return (
    <li className="flex items-start gap-2.5 py-3">
      <Marcador estado={estado === 'cumprida' ? 'feita' : estado === 'nao_se_aplica' ? 'nao_se_aplica' : 'pendente'} />
      <div className="min-w-0 flex-1">
        <p className="text-dense font-medium text-fg">{etapa.nome}</p>
        <p className={cn('text-label', deAgora && !estado ? 'font-medium text-fg' : 'text-fg-muted')}>{situacao}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {estado !== 'nao_se_aplica' && (
            <input type="date" className="field-sm w-40 max-md:h-11 max-md:min-w-0 max-md:flex-1" value={dia} min={DATA_MINIMA_DO_CONTATO} max={hoje} disabled={ocupada}
              aria-label={`Dia em que ${etapa.nome} foi cumprida`} onChange={e => setDia(e.target.value)} />
          )}
          {estado == null && botao('cumprida', 'marcar', 'secondary', erro != null)}
          {estado === 'cumprida' && botao('cumprida', 'mudar a data', 'secondary', erro != null || dia === marca?.data)}
          {estado == null && etapa.aceita_nao_se_aplica && botao('nao_se_aplica', 'não se aplica', 'ghost')}
          {estado != null && botao('desmarcar', 'desmarcar', 'ghost')}
        </div>
        {erro && dia !== '' && <p className="mt-1 text-label text-warn">{erro}</p>}
      </div>
    </li>
  )
}

export function ListaDeEtapas({ etapas, marcas, automaticas, hoje, gravando, onGravar }: PropsDaLista) {
  const porEtapa = new Map(marcas.map(m => [m.etapa_id, m]))
  // a etapa de agora só faz sentido com a conta migrada e alguma marca (sem nenhuma, a etapa não foi informada)
  const atual = automaticas.migrado ? etapaAtual(etapas, marcas, automaticas.migracao) : null
  const deAgora = atual?.tipo === 'manual' ? atual.etapa.id : null
  const vinculo = automaticas.migrado ? (automaticas.migracao ? `migração em ${ddmmaa(automaticas.migracao)}` : 'migrado sem data')
    : automaticas.recusou ? 'recusou a migração' : 'a conta ainda não migrou'
  return (
    <ol className="divide-y divide-line">
      <Automatica nome={NOME_CONTA_ABERTA} feita={automaticas.contaAberta} detalhe={automaticas.contaAberta ? 'automática: a conta está no export da corretora' : 'automática: ainda sem conta no export'} />
      <Automatica nome={NOME_VINCULO} feita={automaticas.migrado} detalhe={`automática: ${vinculo}`} />
      {etapas.map(e => {
        const m = porEtapa.get(e.id)
        return <Manual key={`${e.id}:${m?.estado ?? ''}:${m?.data ?? ''}`} etapa={e} marca={m} deAgora={deAgora === e.id} hoje={hoje} gravando={gravando} onGravar={onGravar} />
      })}
      <Automatica nome={NOME_PRIMEIRO_GIRO} feita={false} detalhe={atual?.tipo === 'giro' ? 'pendente · etapa de agora: a primeira operação' : 'automática: quando o cliente operar'} />
    </ol>
  )
}

// A janela. Enquanto grava ela não fecha: se o servidor recusar, a mensagem tem de ter onde aparecer.
export function JanelaDasEtapas({ aberta, nome, erro, onFechar, ...lista }: PropsDaLista & { aberta: boolean; nome?: string; erro: string | null; onFechar: () => void }) {
  const ocupada = lista.gravando != null
  return (
    <Modal open={aberta} onClose={() => { if (!ocupada) onFechar() }} title="Etapas de entrada" subtitle={nome}
      footer={<Button variant="secondary" disabled={ocupada} onClick={onFechar}>Fechar</Button>}>
      {erro && <Alert tone="danger" className="mb-3">{erro}</Alert>}
      <p className="text-label text-fg-muted">As automáticas o sistema já sabe. As manuais se marcam aqui, com o dia em que foram cumpridas.</p>
      <ListaDeEtapas {...lista} />
    </Modal>
  )
}
