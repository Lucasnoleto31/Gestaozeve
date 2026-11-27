// Que tipo de ativo é um código de negociação. Hoje só a regra de futuro, que o banco repete em
// eh_futuro() (S65) e o Fechamento do BTG usa para separar BMF de BOLSA. Só funções puras (ativos.test.ts).
//
// Futuro = 3 letras + mês de vencimento (F G H J K M N Q U V X Z) + ano com 2 dígitos, com ou sem o "F"
// que o BTG põe no meio (WINFZ26). Lucas, 27/11/2026: corrigir a regra "para FII e BDR nunca virarem lote".
// Pela forma, FII, ETF e BDR também passavam: MXRF11 = MXR + F + 11, HGLG11, KLBN11, BITH11, BERK34. O que
// separa é o ano: um contrato vence no ano do negócio ou nos próximos (ano − 1 até ano + 4), e os fundos e
// BDRs terminam em 11 e 3x. Sem a data, vale só a forma, como era antes.
const FORMA_DE_FUTURO = /^[A-Z]{3}F?[FGHJKMNQUVXZ](\d{2})$/

export function ehFuturo(ativo: string | null | undefined, data?: string | null): boolean {
  const m = FORMA_DE_FUTURO.exec((ativo ?? '').toUpperCase().trim())
  if (!m) return false
  const ano = data && /^\d{4}/.test(data) ? Number(data.slice(2, 4)) : null
  if (ano == null) return true
  const vence = Number(m[1])
  return vence >= ano - 1 && vence <= ano + 4
}
