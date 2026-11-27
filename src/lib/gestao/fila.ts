// Link de WhatsApp a partir do telefone, usado em Leads, Clientes, na ficha do cliente, na Ativação e no Funil.
// O arquivo guarda o nome da tela Minha fila, que saiu em 27/11/2026 (Lucas: "Podemos excluir a página fila.
// Não usamos ela para nada"); da fila só ficou este link. Testes em fila.test.ts.

// Link de WhatsApp a partir do telefone (55 + DDD + número); null quando não dá para ligar
export function linkTelefone(telefone: string | null | undefined): string | null {
  if (!telefone) return null
  const d = telefone.replace(/\D/g, '')
  if (d.length < 10) return null
  return `https://wa.me/${d.startsWith('55') && d.length >= 12 ? d : `55${d}`}`
}
