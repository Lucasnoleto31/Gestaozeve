// Que tipo de ativo é um código de negociação. Hoje só a regra de futuro, que o banco repete em
// eh_futuro() (S65) e o Fechamento do BTG usa para separar BMF de BOLSA. Só funções puras (ativos.test.ts).
//
// Futuro = 3 letras + mês de vencimento (F G H J K M N Q U V X Z) + ano com 2 dígitos, com ou sem o "F"
// que o BTG põe no meio (WINFZ26). Lucas, 27/11/2026: corrigir a regra "para FII e BDR nunca virarem lote".
// Pela forma, FII, ETF e BDR também passavam: MXRF11 = MXR + F + 11, HGLG11, KLBN11, BITH11, BERK34. O que
// separa é o ano: um contrato vence no ano do negócio ou nos próximos (ano − 1 até ano + 4), e os fundos e
// BDRs terminam em 11 e 3x. Sem a data, vale só a forma, como era antes.
// PRAZO: a janela só separa os BDRs até 2029. Em 2030 ela vai de 29 a 34 e pega o final 34 (BERK34, NFLX34);
// em 2031, o 35. Antes disso a regra precisa de uma lista das raízes de futuro (WIN, WDO, IND, DOL, BIT…),
// que depende do OK do Lucas. Mudar sempre junto com eh_futuro (S65).
const FORMA_DE_FUTURO = /^[A-Z]{3}F?[FGHJKMNQUVXZ](\d{2})$/

export function ehFuturo(ativo: string | null | undefined, data?: string | null): boolean {
  const m = FORMA_DE_FUTURO.exec((ativo ?? '').toUpperCase().trim())
  if (!m) return false
  const ano = data && /^\d{4}/.test(data) ? Number(data.slice(2, 4)) : null
  if (ano == null) return true
  const vence = Number(m[1])
  return vence >= ano - 1 && vence <= ano + 4
}

// Bolsa (Bovespa) = ação, unit, FII, ETF e BDR (PETR4, B3SA3, MXRF11, BERK34; o F no fim é o fracionário) e
// opção de ação (ITUBL350, WEGEK305E), sem ser futuro. O banco repete em eh_bolsa() (S66). Fica de fora o
// futuro com dígito na raiz (DI1F27) e o que não é código da B3 (cripto à vista, XRPBRL). É a régua do "giro
// em ações" (Lucas, 27/11/2026: quem só opera ações conta como ativação "em tudo", desde novembro).
const DI_COM_DIGITO = /^[A-Z]{2}\d[FGHJKMNQUVXZ]\d{2}$/
const ACAO_OU_FUNDO = /^[A-Z][A-Z0-9]{3}\d{1,2}F?$/
const OPCAO = /^[A-Z]{4}[A-X]\d{2,3}E?$/
export function ehBolsa(ativo: string | null | undefined, data?: string | null): boolean {
  const a = (ativo ?? '').toUpperCase().trim()
  if (!a || ehFuturo(a, data) || DI_COM_DIGITO.test(a)) return false
  return ACAO_OU_FUNDO.test(a) || OPCAO.test(a)
}

// Família do ativo = as 3 primeiras letras do código, sem o vencimento (WINZ26 e WINFG27 são WIN). É o `produto`
// que o banco grava em cada lançamento (produto_de, S19). Lucas, 29/11/2026: na ficha, o giro do cliente se
// reparte em WIN, WDO e Outros (o resto: DOL, BIT, IND…).
export const FAMILIAS = ['WIN', 'WDO', 'Outros'] as const
export type Familia = (typeof FAMILIAS)[number]
export const produtoDoAtivo = (ativo: string | null | undefined) => (ativo ?? '').trim().slice(0, 3).toUpperCase()
// aceita o ativo inteiro ou o produto já cortado
export function familiaDoAtivo(ativo: string | null | undefined): Familia {
  const p = produtoDoAtivo(ativo)
  return p === 'WIN' ? 'WIN' : p === 'WDO' ? 'WDO' : 'Outros'
}
