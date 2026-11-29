// Ficha › Contatos: decide, no servidor, se o resultado do contato (S69) já existe no banco e entrega isso
// ao bloco de contatos (ContatosCliente, que é do navegador). Quando o cliente tem contato, a leitura que a
// página já fez responde sozinha: com a S69 cada contato traz a chave do resultado; sem ela, não traz. Só
// para quem ainda não tem contato nenhum é que se pergunta ao banco. Sem a S69, ou se a pergunta falhar, o
// bloco fica exatamente como sempre foi: o campo Resultado só aparece quando há onde gravar.
import type { ComponentProps } from 'react'
import { resultadoDoContatoNoBanco } from '@/lib/gestao/consultas'
import { ContatosCliente } from './ContatosCliente'

async function temResultado(contatos: ComponentProps<typeof ContatosCliente>['contatos']): Promise<boolean> {
  if (contatos.length > 0) return contatos.some(c => c.resultado !== undefined)
  try {
    return await resultadoDoContatoNoBanco()
  } catch {
    return false
  }
}

export async function ContatosDaFicha(props: Omit<ComponentProps<typeof ContatosCliente>, 'comResultado'>) {
  return <ContatosCliente {...props} comResultado={await temResultado(props.contatos)} />
}
