export const dynamic = 'force-dynamic'

import { cookies } from 'next/headers'
import { CHAVES_FILTRO_CLIENTES, cookieFiltrosClientes, filtrosIniciais } from '@/lib/filtrosLista'
import { contexto, type Params, type SearchParams } from '@/lib/gestao/pagina'
import { assessoresPorCorretora, clientesLista, contatosClientesResumo, parceirosDosCodigos, responsaveisAtivos } from '@/lib/gestao/consultas'
import { listaDaCorretora, parceirosDeParticipacao } from '@/lib/gestao/consultasParceirosCliente'
import { parceirosPorCliente } from '@/lib/gestao/parceiroDoCliente'
import { mesCurto, somarDias } from '@/lib/gestao/meses'
import { fmtDate, hojeBrasil } from '@/lib/periodo'
import { fmtNum } from '@/lib/format'
import { temListaPropria } from '@/lib/corretoras'
import { getProfile } from '@/lib/auth/getProfile'
import { compactar } from '@/lib/compacto'
import { CAMPOS_CLIENTE_LINHA } from '@/lib/gestao/tipos'
import { COOKIE_VISAO_CLIENTES, visaoClientes } from '@/lib/gestao/listaClientes'
import { giroNasOutrasCorretoras } from '@/lib/gestao/consultasGiroFora'
import type { GiroFora } from '@/lib/gestao/giroFora'
import { PageBody, PageHeader } from '@/components/ui/PageHeader'
import { MesPicker, SelectParam } from '@/components/gestao/Filtros'
import { Abas } from '@/components/gestao/Abas'
import { TabelaClientes } from './TabelaClientes'
import { NovoClienteButton } from './NovoClienteButton'
import { AbaMapa } from './AbaMapa'
import { dadosDoMapa } from './dadosMapa'
import { opcoesOrigem as lerOpcoesOrigem } from '@/lib/gestao/consultasOrigens'

const ABAS = [
  { valor: 'lista', label: 'Lista' },
  { valor: 'mapa', label: 'Mapa' },
]
// no celular o mês vem na frente e ocupa a linha (na Lista ele a divide com o botão de cliente novo)
const MES_NO_CELULAR = 'max-md:order-first max-md:min-w-0 max-md:flex-1 max-md:flex-nowrap max-md:[&>input]:w-full max-md:[&>input]:min-w-0'

// Clientes: quem são e como cada um está. Duas abas: Lista (a base separada em grupos — Operando, Em
// risco, Inativos, Nunca operaram, Em abertura — que filtram a lista; quem monta os cartões e a tabela é
// a TabelaClientes) e Mapa (de que estado são os clientes: AbaMapa). Cada aba carrega só as consultas
// dela; o mês escolhido vale para as duas. Os números do caminho até o giro (levados, migrados, taxa de
// migração) ficam no Painel › Clientes.
export default async function ClientesPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const ctx = await contexto(params, searchParams)
  const { corretora, mesRef, base, q } = ctx
  const aba = q.aba === 'mapa' ? 'mapa' : 'lista'
  const abas = <Abas caminho={`${base}/clientes`} query={{ mes: ctx.mesEscolhido ? mesRef.slice(0, 7) : null }} valor={aba} opcoes={ABAS} padrao="lista" rotulo="Seções de Clientes" />
  if (aba === 'mapa') {
    const dados = await dadosDoMapa(ctx)
    const deQuem = `${dados.parceiro ? `de ${dados.parceiro} n` : 'd'}${ctx.label === 'BTG' ? 'o' : 'a'} ${ctx.label}`   // "da Genial", "de Fabio Ferron no BTG"
    return (
      <>
        <PageHeader eyebrow={ctx.eyebrow} title="Clientes" description={`De que estado são os clientes ${deQuem}, pelo cadastro de cada um; quem operou e a receita são de ${mesCurto(mesRef)}.`}
          actions={<>
            {/* o filtro por parceiro: só quem tem participação cadastrada e algum cliente nesta corretora */}
            {dados.parceiros.length > 0 && (
              <SelectParam param="parceiro" valor={dados.parceiro ?? ''} todos="Parceiro: todos" rotulo="Parceiro"
                opcoes={dados.parceiros.map(p => ({ valor: p.nome, label: `${p.nome} (${fmtNum(p.clientes)})` }))}
                // no celular o parceiro ocupa a linha de baixo inteira: ao lado do mês, os dois textos ficavam cortados
                className="max-md:basis-full max-md:flex-nowrap max-md:[&>select]:w-full max-md:[&>select]:max-w-none" />
            )}
            <MesPicker valor={mesRef} className={MES_NO_CELULAR} />
          </>}>
          {abas}
        </PageHeader>
        <PageBody><AbaMapa ctx={ctx} dados={dados} /></PageBody>
      </>
    )
  }
  // filtros da tabela: os do endereço; sem nenhum no endereço (seta da ficha, menu), os últimos usados
  const guardados = await cookies()
  const fi = filtrosIniciais(q, guardados.get(cookieFiltrosClientes(corretora))?.value, CHAVES_FILTRO_CLIENTES)
  // colunas à mostra: a visão que a pessoa escolheu da última vez
  const visao = visaoClientes(guardados.get(COOKIE_VISAO_CLIENTES)?.value)
  const listaPropria = temListaPropria(corretora)
  const [lista, responsaveis, assessores, profile, contatos, giroFora, opcoesOrigem, doCodigo, listasDeParceiros, comParticipacao] = await Promise.all([
    clientesLista(corretora, mesRef), responsaveisAtivos(), assessoresPorCorretora(), getProfile(), contatosClientesResumo(corretora), giroNasOutrasCorretoras(corretora), lerOpcoesOrigem(),
    parceirosDosCodigos(corretora), listaDaCorretora(corretora), parceirosDeParticipacao(corretora),
  ])
  // de qual parceiro é cada cliente (filtro "Parceiro" da lista; a mesma regra do mapa): só quem tem algum
  const parceiros = parceirosPorCliente(lista, { doCodigo, listas: listasDeParceiros, mes: mesRef }, comParticipacao)
  // contatos registrados com cada cliente (campanha de ativação, S52): quantos e o último
  const clientes = lista.map(c => { const x = contatos.get(c.cliente_id); return x ? { ...c, contatos: x.contatos, ultimo_contato: x.ultimo_contato } : c })
  // giro em outra corretora do escritório: só dos clientes desta lista (poucas dezenas)
  const fora: Record<string, GiroFora> = {}
  for (const c of clientes) { const g = giroFora.get(c.cliente_id); if (g) fora[c.cliente_id] = g }
  const admin = profile?.role === 'admin'
  const hoje = fmtDate(hojeBrasil())
  // o movimento recente da base, em uma linha
  const d7 = somarDias(hoje, -7), d30 = somarDias(hoje, -30)
  const migraram7d = clientes.filter(c => c.status === 'Migrado' && c.data_migracao && c.data_migracao >= d7).length
  const entraram30d = clientes.filter(c => c.data_entrada && c.data_entrada >= d30).length
  const contas = clientes.reduce((s, c) => s + c.n_contas, 0)
  const recente = [
    entraram30d ? `${fmtNum(entraram30d)} ${entraram30d === 1 ? 'entrou' : 'entraram'} nos últimos 30 dias` : null,
    migraram7d ? `${fmtNum(migraram7d)} ${migraram7d === 1 ? 'conta migrou' : 'contas migraram'} nos últimos 7` : null,
  ].filter(Boolean).join(' e ')
  // no celular a descrição do cabeçalho não aparece: este movimento vai na segunda linha da frase da lista
  const movimento = `${fmtNum(contas)} ${contas === 1 ? 'conta' : 'contas'}${recente ? `; ${recente}` : ''}.`

  return (
    <>
      <PageHeader
        eyebrow={ctx.eyebrow}
        title="Clientes"
        description={`Como está cada cliente em ${mesCurto(mesRef)}. São ${fmtNum(clientes.length)} clientes em ${fmtNum(contas)} contas${recente ? `; ${recente}` : ''}.`}
        actions={<>
          <NovoClienteButton corretora={corretora} base={base} responsaveis={responsaveis.filter(x => x.atende_clientes).map(x => x.nome)} assessores={assessores[corretora]} hoje={hoje} opcoesOrigem={opcoesOrigem} />
          {/* no celular o mês vem na frente e divide uma linha só com o botão */}
          <MesPicker valor={mesRef} className={MES_NO_CELULAR} />
        </>}
      >
        {abas}
      </PageHeader>
      <PageBody>
        <TabelaClientes
          clientes={compactar(clientes, CAMPOS_CLIENTE_LINHA)} base={base} mesRef={mesRef} corretora={corretora}
          comAcoes podeExcluir={listaPropria && admin}
          atendentes={responsaveis.filter(x => x.atende_clientes).map(x => x.nome)}
          filtrosSalvos={fi} visaoInicial={visao} fora={fora} parceiros={parceiros} mesParam={ctx.mesEscolhido ? mesRef.slice(0, 7) : null} movimento={movimento}
        />
      </PageBody>
    </>
  )
}
