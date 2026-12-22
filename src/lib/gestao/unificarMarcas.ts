// S75: o que a unificação de dois cadastros faz com as marcas de "não conta" (sem banco, para testar).
// A S29 apaga o cadastro que sai e, com ele, as marcas dele; por isso as dos dois cadastros são lidas antes e as do
// que sai são gravadas no que fica:
//   · marca valendo só no que sai: passa valendo (do mesmo mês) e agora vale também para o que o que fica já tinha;
//   · marca valendo só no que fica: fica, e agora vale também para o que vem do outro;
//   · valendo nos dois: vale a de mês mais antigo, inteira (mês, motivo e quem marcou), e a outra fica como histórico,
//     desfeita na unificação por quem unificou. Se a mais antiga é a do que sai, a linha do que fica recebe os dados
//     dela (um update só) e a do que fica, como era, vai para o histórico;
//   · as desfeitas passam como histórico.
// A marca vale para o cliente inteiro (cliente e pessoa, nas duas corretoras). Os avisos seguem o que a remuneração
// lê (lerNaoContam): só quem está no modelo de níveis, com o mês que vale de fato (nunca antes da entrada no modelo);
// dizem a pessoa e o mês em todo caso que muda o que conta. As falhas de gravação saem à parte, para a ficha mostrar
// um aviso que não some sozinho: a unificação vale e o aviso diz quem marcar e de que mês.
import { normTexto } from '@/lib/texto'
import { mesCurto } from './meses'

type Linha = Record<string, unknown>

export type MarcaCopiada = {
  cliente_id: string; pessoa: unknown; motivo: unknown; desde: unknown; marcado_em: unknown; marcado_por: unknown
  marcado_por_nome: unknown; desfeito_em: unknown; desfeito_por: unknown; desfeito_por_nome: unknown; created_at: unknown
}
// desde = o mês gravado; vale = o mês em que vale de fato (null: a pessoa não está no modelo e a marca não vale hoje)
type PessoaMes = { pessoa: string; desde: string; vale: string | null }
export type Recuo = {
  pessoa: string                                  // texto gravado no que fica: o update procura por ele
  dados: Pick<MarcaCopiada, 'desde' | 'motivo' | 'marcado_em' | 'marcado_por' | 'marcado_por_nome'>  // os da do que sai
  seGravar: MarcaCopiada                          // histórico se o update passar: a do que fica, como era
  seFalhar: MarcaCopiada                          // histórico se o update falhar: a do que sai
}
export type PlanoDasMarcas = {
  copias: MarcaCopiada[]                          // gravadas sempre (não dependem do recuo)
  recuos: Recuo[]
  valem: PessoaMes[]                              // valendo só no que sai: passam valendo
  soNeste: PessoaMes[]                            // valendo só no que fica
  mesesDiferentes: { pessoa: string; sai: string | null; fica: string | null; recua: boolean }[]  // nos dois, meses que valem de fato
  seguem: PessoaMes[]                             // valendo no que fica
}
export type AvisosDaUnificacao = { avisos: string[]; falhas: string[] }

const chave = (m: Linha) => normTexto(String(m.pessoa ?? ''))
const mesDe = (m: Linha) => String(m.desde ?? '').slice(0, 10)
const mesTxt = (d: string | null) => (d && /^\d{4}-\d{2}/.test(d) ? mesCurto(d) : '–')

// `entradas`: nome normalizado → mês de entrada no modelo (1º dia), como em lerNaoContam
export function planoDasMarcas(manterId: string, sai: readonly Linha[], fica: readonly Linha[],
  quem: { id: string; nome: string }, agora: string, entradas: ReadonlyMap<string, string>): PlanoDasMarcas {
  const vale = (m: Linha): string | null => {
    const entrada = entradas.get(chave(m))
    if (!entrada) return null
    const escolhido = /^\d{4}-\d{2}/.test(mesDe(m)) ? `${mesDe(m).slice(0, 7)}-01` : entrada
    return escolhido > entrada ? escolhido : entrada
  }
  const pessoaMes = (m: Linha): PessoaMes => ({ pessoa: String(m.pessoa), desde: mesDe(m), vale: vale(m) })
  const copia = (m: Linha, desfeitaAgora = false): MarcaCopiada => ({
    cliente_id: manterId, pessoa: m.pessoa, motivo: m.motivo, desde: m.desde, marcado_em: m.marcado_em, marcado_por: m.marcado_por ?? null,
    marcado_por_nome: m.marcado_por_nome ?? null,
    desfeito_em: desfeitaAgora ? agora : m.desfeito_em ?? null,
    desfeito_por: desfeitaAgora ? quem.id : m.desfeito_por ?? null,
    desfeito_por_nome: desfeitaAgora ? quem.nome : m.desfeito_por_nome ?? null,
    created_at: m.created_at ?? undefined,
  })
  const vigenteQueFica = new Map(fica.filter(m => m.desfeito_em == null).map(m => [chave(m), m]))
  const copias: MarcaCopiada[] = [], recuos: Recuo[] = [], valem: PessoaMes[] = []
  const casadas = new Set<string>()
  const mesesDiferentes: PlanoDasMarcas['mesesDiferentes'] = []
  for (const m of sai) {
    const doQueFica = m.desfeito_em == null ? vigenteQueFica.get(chave(m)) : undefined
    if (!doQueFica) {
      copias.push(copia(m))
      if (m.desfeito_em == null) valem.push(pessoaMes(m))
      continue
    }
    casadas.add(chave(m))
    const mesSai = mesDe(m), mesFica = mesDe(doQueFica)
    const recua = !!mesSai && !!mesFica && mesSai < mesFica
    if (recua) {
      recuos.push({
        pessoa: String(doQueFica.pessoa),
        dados: { desde: m.desde, motivo: m.motivo, marcado_em: m.marcado_em, marcado_por: m.marcado_por ?? null, marcado_por_nome: m.marcado_por_nome ?? null },
        seGravar: copia(doQueFica, true), seFalhar: copia(m, true),
      })
    } else copias.push(copia(m, true))
    const valeSai = vale(m), valeFica = vale(doQueFica)
    if (valeSai !== valeFica) mesesDiferentes.push({ pessoa: String(doQueFica.pessoa), sai: valeSai, fica: valeFica, recua })
  }
  const soNeste = [...vigenteQueFica].filter(([k]) => !casadas.has(k)).map(([, m]) => pessoaMes(m))
  return { copias, recuos, valem, soNeste, mesesDiferentes, seguem: [...vigenteQueFica.values()].map(pessoaMes) }
}

// as linhas a gravar depois dos recuos: em cada recuo, o histórico é a do que fica (se o update passou) ou a do que
// sai (se falhou), para nenhuma das duas sumir. `falhasRecuo`: pessoa (texto do que fica) → erro
export function copiasParaGravar(p: PlanoDasMarcas, falhasRecuo: ReadonlyMap<string, string>): MarcaCopiada[] {
  return [...p.copias, ...p.recuos.map(r => (falhasRecuo.has(r.pessoa) ? r.seFalhar : r.seGravar))]
}

// os avisos depois de gravar: `erroCopia` é o erro ao gravar as cópias (null se gravou)
export function avisosDasMarcas(p: PlanoDasMarcas, erroCopia: string | null, falhasRecuo: ReadonlyMap<string, string>): AvisosDaUnificacao {
  const avisos: string[] = [], falhas: string[] = []
  const noModelo = (x: PessoaMes) => x.vale != null
  if (erroCopia != null) {
    const perdidas = p.valem.filter(noModelo)
    for (const v of perdidas) falhas.push(`A conta que não contava na comissão de ${v.pessoa} desde ${mesTxt(v.vale)} voltou a contar (${erroCopia}). Marque de novo em Comissões › Extrato, a partir de ${mesTxt(v.vale)}.`)
    if (p.copias.length + p.recuos.length > perdidas.length) falhas.push(`O histórico das marcas de "não conta" não foi guardado${perdidas.length ? '' : ` (${erroCopia})`}.`)
  } else {
    for (const v of p.valem.filter(noModelo)) avisos.push(`Na comissão de ${v.pessoa}, o cadastro juntado não contava desde ${mesTxt(v.vale)}, e isso agora vale também para o que este cliente já tinha. Confira em Comissões › Extrato.`)
  }
  for (const s of p.soNeste.filter(noModelo)) avisos.push(`Na comissão de ${s.pessoa}, este cliente não conta desde ${mesTxt(s.vale)}, e isso agora vale também para o que veio do cadastro juntado. Confira em Comissões › Extrato.`)
  for (const d of p.mesesDiferentes) {
    const falha = d.recua ? falhasRecuo.get(d.pessoa) : undefined
    if (falha != null) falhas.push(`Na comissão de ${d.pessoa}, ficou o mês deste cliente (${mesTxt(d.fica)}), não o do cadastro juntado (${mesTxt(d.sai)}) (${falha}). Para valer de ${mesTxt(d.sai)}, use "Volta a contar" e marque de novo a partir de ${mesTxt(d.sai)} em Comissões › Extrato.`)
    else avisos.push(`Na comissão de ${d.pessoa}, os dois cadastros não contavam a partir de meses diferentes (${mesTxt(d.sai)} no juntado e ${mesTxt(d.fica)} neste): ficou ${mesTxt(d.recua ? d.sai : d.fica)}, o mais antigo. Confira em Comissões › Extrato.`)
  }
  return { avisos, falhas }
}

// quem segue sem contar no cliente que fica (só quem está no modelo): toda marca que valia nele e a do que sai que
// passou valendo
export function quemSegueSemContar(p: PlanoDasMarcas, copiou: boolean): string[] {
  const noModelo = (x: PessoaMes) => x.vale != null
  return [...new Set([...(copiou ? p.valem.filter(noModelo).map(v => v.pessoa) : []), ...p.seguem.filter(noModelo).map(s => s.pessoa)])]
}
