// Clientes › Mapa: de que estado são os clientes da corretora (ou só os de um parceiro, escolhido no
// cabeçalho). Abre pela frase com a conclusão; depois o mapa do Brasil em 3D (a altura de cada estado é o
// número de clientes) e a mesma conta em tabela.
// Lucas, 22/11/2026: "Quero criar em clientes uma aba com um mapa 3D de clientes por estado" e, no mesmo
// dia, "Coloca também filtro por parceiro, exemplo o parceiro Fábio Ferron tem x clientes em cada estado".
// O estado é o campo UF do cadastro; quem está sem ele aparece numa linha à parte, com o caminho para a
// lista (é o que falta completar). A conta e as frases ficam em lib/gestao/estados.ts; de quem é cada
// cliente, em lib/gestao/parceiroDoCliente.ts; a leitura, em dadosMapa.ts.
import Link from 'next/link'
import type { Contexto } from '@/lib/gestao/pagina'
import { SEM_UF, frasesDoMapa } from '@/lib/gestao/estados'
import { mesCurto } from '@/lib/gestao/meses'
import { fmtNum } from '@/lib/format'
import { Resumo } from '@/components/gestao/Resumo'
import { MapaEstados } from './MapaEstados'
import type { DadosDoMapa } from './dadosMapa'

export function AbaMapa({ ctx, dados }: { ctx: Contexto; dados: DadosDoMapa }) {
  const { mesRef, base } = ctx
  const { por, parceiro } = dados
  const mes = mesCurto(mesRef)
  const mesParam = ctx.mesEscolhido ? mesRef.slice(0, 7) : null
  const corretora = `${ctx.label === 'BTG' ? 'o' : 'a'} ${ctx.label}`   // "a Genial", "o BTG"
  const frases = frasesDoMapa({ por, deQuem: parceiro ? `de ${parceiro} n${corretora}` : `d${corretora}`, mes })
  const sem = por.semEstado.clientes
  const hrefSem = `${base}/clientes?uf=${SEM_UF}${parceiro ? `&parceiro=${encodeURIComponent(parceiro)}` : ''}${mesParam ? `&mes=${mesParam}` : ''}`
  // só no computador: no celular a frase já ocupa a primeira tela, e a linha "Sem estado no cadastro" da
  // lista de estados diz o mesmo e leva ao mesmo lugar
  const nota = sem > 0 && por.comCliente > 0 && (
    <span className="max-md:hidden">
      {fmtNum(sem)} {sem === 1 ? 'cliente está' : 'clientes estão'} sem estado no cadastro e não {sem === 1 ? 'aparece' : 'aparecem'} no mapa:{' '}
      <Link href={hrefSem} className="link">ver quem {sem === 1 ? 'é' : 'são'}</Link>.
    </span>
  )

  return (
    <div className="flex flex-col gap-6 md:gap-8">
      <Resumo frase={frases.frase} apoio={frases.apoio} nota={nota || undefined} />
      {por.comCliente > 0 && <MapaEstados estados={por.estados} total={por.total} semEstado={por.semEstado} base={base} mes={mes} mesParam={mesParam} parceiro={parceiro} />}
    </div>
  )
}
