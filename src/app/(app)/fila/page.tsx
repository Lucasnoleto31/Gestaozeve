import { redirect } from 'next/navigation'

// A tela Minha fila saiu em 27/11/2026 (Lucas: "Podemos excluir a página fila. Não usamos ela para nada").
// Quem chamar está na Ativação de cada corretora. O endereço antigo leva ao Início, que manda cada pessoa
// para a primeira tela dela (a atendente vai para Meus leads).
export default function FilaPage() {
  redirect('/dashboard')
}
