'use client'

// Ficha › Cadastro › Etapas de entrada (S70): a lista das etapas do cliente com as ações das manuais, a mesma da
// janela da Ativação (ListaDeEtapas). O que foi gravado aqui vale na hora; quando a ficha volta do servidor com
// as marcas novas (a ação revalida a página), vale a do servidor. Nada aqui abre diálogo do navegador, e nenhum
// botão se chama "Salvar" nem "Registrar contato" (os da ficha que a rotina automática procura).
import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { ListaDeEtapas, gravandoEtapa, type AcaoDaEtapa, type EtapasAutomaticas } from '@/components/gestao/EtapasDeEntrada'
import { desmarcarEtapa, marcarEtapa } from '@/lib/gestao/acoesEtapas'
import { aposMarca, type EtapaDeEntrada, type MarcaDeEtapa } from '@/lib/gestao/etapas'

const SEM_RESPOSTA_DO_SERVIDOR = 'Sem resposta do servidor. Atualize a página e confira antes de tentar de novo.'

export function EtapasDoCliente({ corretora, clienteId, etapas, marcas, automaticas, hoje }: {
  corretora: string
  clienteId: string
  etapas: EtapaDeEntrada[]
  marcas: MarcaDeEtapa[]          // como o servidor mandou
  automaticas: EtapasAutomaticas
  hoje: string
}) {
  // o que foi gravado aqui, em cima das marcas que o servidor mandou (`base`); marcas novas do servidor vencem
  const [aqui, setAqui] = useState<{ base: MarcaDeEtapa[]; marcas: MarcaDeEtapa[] }>(() => ({ base: marcas, marcas }))
  const atuais = aqui.base === marcas ? aqui.marcas : marcas
  const [gravando, setGravando] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  const gravar = async (etapaId: string, acao: AcaoDaEtapa, data: string | null) => {
    if (gravando) return
    const baseNoClique = marcas, antes = atuais
    setGravando(gravandoEtapa(etapaId, acao)); setErro(null)
    try {
      let marca: MarcaDeEtapa | null = null
      if (acao === 'desmarcar') {
        const r = await desmarcarEtapa(corretora, clienteId, etapaId)
        if (!r.ok) { setErro(r.erro); return }
      } else {
        const r = await marcarEtapa(corretora, clienteId, etapaId, acao, data)
        if (!r.ok) { setErro(r.erro); return }
        marca = r.dados
      }
      setAqui({ base: baseNoClique, marcas: aposMarca(antes, etapaId, marca) })
    } catch {
      setErro(SEM_RESPOSTA_DO_SERVIDOR)
    } finally {
      setGravando(null)
    }
  }

  return (
    <>
      {erro && <Alert tone="danger" className="mb-3">{erro}</Alert>}
      <ListaDeEtapas etapas={etapas} marcas={atuais} automaticas={automaticas} hoje={hoje} gravando={gravando} onGravar={gravar} />
    </>
  )
}
