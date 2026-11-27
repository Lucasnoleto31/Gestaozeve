'use client'

// Consórcio e seguro do cliente (aba Carteira): a lista, com a comissão de cada um já calculada no servidor,
// e o cadastro com editar e excluir (só o administrador). Os botões têm nomes próprios ("Salvar consórcio",
// "Salvar seguro"): a ficha já tem outros "Salvar" e uma rotina automática do Lucas procura botões pelo nome.
// No celular (DESIGN.md §8) cada item é uma linha da tbl-lista: o produto em cima, quem vendeu, o valor, a
// parcela ou o prêmio e o período embaixo, a comissão à direita (para o administrador, à esquerda dos botões).
import { useState, type CSSProperties } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Panel } from '@/components/ui/Panel'
import { Button, IconButton } from '@/components/ui/Button'
import { Alert } from '@/components/ui/Alert'
import { Input, Select } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'
import { LinhaVazia, TRACO, dataCurta, r0 } from '@/components/gestao/Celulas'
import { excluirConsorcio, excluirSeguro, salvarConsorcio, salvarSeguro } from '@/lib/gestao/acoesCarteira'
import { numeroBR } from '@/lib/gestao/planilhas'
import { CORRETORA_LABEL, type Corretora } from '@/lib/corretoras'
import { cn } from '@/lib/utils'

export type ItemProtecao = {
  tipo: 'consorcio' | 'seguro'
  id: string
  vendido_por: Corretora
  titulo: string                  // "Consórcio · Porto" · "Seguro de vida · Prudential"
  valor: number | null            // carta ou capital segurado
  rotuloValor: string             // "carta" · "capital"
  mensal: number | null           // parcela do consórcio ou prêmio do seguro
  inicio: string
  fim: string | null
  observacao: string | null
  comissao: number                // a parte da Zeve depois do imposto do escritório (BTG), somando todas as parcelas
  comissaoTexto: string           // "R$ 3.000,00 em nov/26" · "R$ 100,00 por mês, de nov/26 a out/28"
  comissaoDica: string            // a regra e, no BTG, quanto era antes do imposto
  campos: Record<string, string>  // o que o formulário precisa para editar
}

const VENDEDORAS: Corretora[] = ['GENIAL', 'BTG']
const TIPOS_DE_SEGURO = ['Vida', 'Residencial', 'Auto', 'Empresarial', 'Viagem']
const VAZIO_CONSORCIO = { vendido_por: 'GENIAL', administradora: '', valor_carta: '', parcela: '', inicio: '', fim: '', observacao: '' }
const VAZIO_SEGURO = { vendido_por: 'GENIAL', tipo: '', seguradora: '', capital_segurado: '', premio_mensal: '', inicio: '', fim: '', observacao: '' }
const numero = (s: string) => (s.trim() === '' ? null : numeroBR(s))

export function ConsorciosSeguros({ clienteId, corretora, itens, admin, disponivel }: {
  clienteId: string
  corretora: Corretora
  itens: ItemProtecao[]
  admin: boolean
  disponivel: boolean
}) {
  const router = useRouter()
  const { avisar } = useToast()
  const [aberto, setAberto] = useState<{ tipo: 'consorcio' | 'seguro'; id: string | null } | null>(null)
  const [form, setForm] = useState<Record<string, string>>(VAZIO_CONSORCIO)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const set = (k: string, v: string) => setForm(f => ({ ...f, [k]: v }))

  const abrir = (tipo: 'consorcio' | 'seguro', item?: ItemProtecao) => {
    setErro(null)
    setForm(item ? { ...item.campos } : { ...(tipo === 'consorcio' ? VAZIO_CONSORCIO : VAZIO_SEGURO), vendido_por: VENDEDORAS.includes(corretora) ? corretora : 'GENIAL' })
    setAberto({ tipo, id: item?.id ?? null })
  }
  const salvar = async () => {
    if (!aberto) return
    setSalvando(true); setErro(null)
    const r = aberto.tipo === 'consorcio'
      ? await salvarConsorcio(clienteId, { vendido_por: form.vendido_por, administradora: form.administradora, valor_carta: numero(form.valor_carta) ?? 0, parcela: numero(form.parcela), inicio: form.inicio, fim: form.fim || null, observacao: form.observacao }, aberto.id)
      : await salvarSeguro(clienteId, { vendido_por: form.vendido_por, tipo: form.tipo, seguradora: form.seguradora, capital_segurado: numero(form.capital_segurado), premio_mensal: numero(form.premio_mensal) ?? 0, inicio: form.inicio, fim: form.fim || null, observacao: form.observacao }, aberto.id)
    setSalvando(false)
    if (!r.ok) { setErro(r.erro); return }
    avisar({ titulo: aberto.tipo === 'consorcio' ? 'Consórcio salvo' : 'Seguro salvo', detalhe: 'A comissão foi calculada pela regra de quem vendeu.', tom: 'gain' })
    setAberto(null)
    router.refresh()
  }
  const excluir = async (item: ItemProtecao) => {
    if (!confirm(`Excluir ${item.tipo === 'consorcio' ? 'este consórcio' : 'este seguro'}? A comissão dele sai da conta.`)) return
    const r = item.tipo === 'consorcio' ? await excluirConsorcio(clienteId, item.id) : await excluirSeguro(clienteId, item.id)
    if (!r.ok) { setErro(r.erro); return }
    avisar({ titulo: item.tipo === 'consorcio' ? 'Consórcio excluído' : 'Seguro excluído', tom: 'neutral' })
    router.refresh()
  }

  const titulo = aberto?.tipo === 'consorcio' ? (aberto.id ? 'Editar consórcio' : 'Adicionar consórcio') : aberto?.id ? 'Editar seguro' : 'Adicionar seguro'
  return (
    <Panel title={`Consórcio e seguro · ${itens.length}`}
      subtitle={<span className="max-md:hidden">Cadastro manual. Aparece nas fichas das duas corretoras; a comissão segue a regra de quem vendeu.</span>}
      action={admin && disponivel ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => abrir('consorcio')}><Plus className="h-4 w-4" aria-hidden />Adicionar consórcio</Button>
          <Button variant="secondary" size="sm" onClick={() => abrir('seguro')}><Plus className="h-4 w-4" aria-hidden />Adicionar seguro</Button>
        </div>
      ) : undefined}>
      {!disponivel && <Alert tone="warn" className="mb-3">Consórcio e seguro ainda não estão no banco: falta rodar o script S65 no Supabase.</Alert>}
      {erro && !aberto && <Alert tone="loss" className="mb-3">{erro}</Alert>}
      <div className="tbl-wrap">
        {/* administrador: a comissão fica à esquerda dos dois botões (cerca de 6rem no toque), e a reserva à direita
            cobre os dois */}
        <table className="tbl tbl-dense tbl-lista" style={{ '--lista-direita': admin ? '13rem' : '7.5rem' } as CSSProperties}>
          <thead>
            <tr>
              <th>Produto</th><th>Vendido por</th><th className="num">Valor</th><th className="num col-p2">Parcela ou prêmio</th>
              <th className="col-p2">Período</th><th className="num">Comissão</th>{admin && <th><span className="sr-only">Ações</span></th>}
            </tr>
          </thead>
          <tbody>
            {itens.length === 0 && <LinhaVazia colunas={admin ? 7 : 6}>Nenhum consórcio ou seguro cadastrado.</LinhaVazia>}
            {itens.map(it => (
              <tr key={`${it.tipo}:${it.id}`}>
                <td className="cel-titulo font-medium">{it.titulo}{it.observacao && <span className="block text-micro font-normal text-fg-muted max-md:hidden">{it.observacao}</span>}</td>
                <td className="cel-sub muted">{CORRETORA_LABEL[it.vendido_por]}</td>
                <td className="cel-sub num">{it.valor ? <>{r0(it.valor)}<span className="text-fg-muted md:hidden"> de {it.rotuloValor}</span></> : TRACO}</td>
                <td className={cn('num col-p2 cel-sub', !it.mensal && 'subtle vazio')} data-sufixo="por mês">{it.mensal ? r0(it.mensal) : TRACO}</td>
                <td className="col-p2 cel-sub whitespace-nowrap tabular-nums">{dataCurta(it.inicio)}{it.fim ? ` a ${dataCurta(it.fim)}` : ' em diante'}</td>
                <td className={cn('cel-valor num', admin && 'max-md:right-24!')} title={it.comissaoDica} data-rotulo="comissão">
                  <span className="font-medium">{r0(it.comissao)}</span>
                  <span className="block text-micro font-normal text-fg-muted max-md:hidden">{it.comissaoTexto}</span>
                </td>
                {admin && (
                  <td className="cel-acoes whitespace-nowrap text-right">
                    <IconButton aria-label={it.tipo === 'consorcio' ? 'Editar consórcio' : 'Editar seguro'} onClick={() => abrir(it.tipo, it)}><Pencil className="h-4 w-4" aria-hidden /></IconButton>
                    <IconButton tone="danger" aria-label={it.tipo === 'consorcio' ? 'Excluir consórcio' : 'Excluir seguro'} onClick={() => excluir(it)}><Trash2 className="h-4 w-4" aria-hidden /></IconButton>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={!!aberto} onClose={() => { if (!salvando) setAberto(null) }} title={titulo}
        footer={<><Button variant="secondary" disabled={salvando} onClick={() => setAberto(null)}>Cancelar</Button><Button onClick={salvar} loading={salvando}>{aberto?.tipo === 'consorcio' ? 'Salvar consórcio' : 'Salvar seguro'}</Button></>}>
        {erro && <Alert tone="loss" className="mb-3">{erro}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Select id="prot-vendido" label="Vendido por" value={form.vendido_por} onChange={e => set('vendido_por', e.target.value)}>
            {VENDEDORAS.map(c => <option key={c} value={c}>{CORRETORA_LABEL[c]}</option>)}
          </Select>
          {aberto?.tipo === 'consorcio' ? (
            <>
              <Input id="prot-administradora" label="Administradora" value={form.administradora ?? ''} onChange={e => set('administradora', e.target.value)} />
              <Input id="prot-carta" label="Valor da carta (R$)" inputMode="decimal" placeholder="100.000,00" value={form.valor_carta ?? ''} onChange={e => set('valor_carta', e.target.value)} />
              <Input id="prot-parcela" label="Parcela (R$ por mês)" inputMode="decimal" value={form.parcela ?? ''} onChange={e => set('parcela', e.target.value)} />
            </>
          ) : (
            <>
              <Input id="prot-tipo" label="Tipo" list="prot-tipos" placeholder="Vida, residencial…" value={form.tipo ?? ''} onChange={e => set('tipo', e.target.value)} />
              <datalist id="prot-tipos">{TIPOS_DE_SEGURO.map(t => <option key={t} value={t} />)}</datalist>
              <Input id="prot-seguradora" label="Seguradora" value={form.seguradora ?? ''} onChange={e => set('seguradora', e.target.value)} />
              <Input id="prot-capital" label="Capital segurado (R$)" inputMode="decimal" value={form.capital_segurado ?? ''} onChange={e => set('capital_segurado', e.target.value)} />
              <Input id="prot-premio" label="Prêmio (R$ por mês)" inputMode="decimal" value={form.premio_mensal ?? ''} onChange={e => set('premio_mensal', e.target.value)} />
            </>
          )}
          <Input id="prot-inicio" label="Início" type="date" value={form.inicio} onChange={e => set('inicio', e.target.value)} />
          <Input id="prot-fim" label="Fim" type="date" hint="Vazio = ainda vale" value={form.fim} onChange={e => set('fim', e.target.value)} />
          <div className="sm:col-span-2"><Input id="prot-obs" label="Observação" value={form.observacao ?? ''} onChange={e => set('observacao', e.target.value)} /></div>
        </div>
      </Modal>
    </Panel>
  )
}
