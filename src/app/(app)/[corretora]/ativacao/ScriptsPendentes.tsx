// Ativação: o aviso de script que ainda não rodou no banco. Só o administrador vê, no fim da página, e é um
// aviso só para todos os scripts que faltam: cada parte nova da tela acrescenta o seu em SCRIPTS_DA_ATIVACAO
// e a página diz quais faltam. Sem o script a parte nova fica desligada e o resto da tela não muda; por
// isso o aviso é curto e fica embaixo, fora do caminho de quem está trabalhando na lista.
// (O aviso da S63, mais antigo, continua no alto da página, como sempre foi.)
import { Alert } from '@/components/ui/Alert'

export type ScriptDaAtivacao = { nome: string; arquivo: string; liga: string }

// O que cada script liga, em poucas palavras (completa a frase "S69 (arquivo): liga …")
export const SCRIPTS_DA_ATIVACAO = {
  s69: { nome: 'S69', arquivo: 'supabase-s69-resultado-do-contato.sql', liga: 'o resultado do contato (o campo Resultado, o que ele muda na lista e o quadro de respostas em Ativados)' },
  s70: { nome: 'S70', arquivo: 'supabase-s70-etapas-de-entrada.sql', liga: 'as etapas de entrada (a coluna Etapa e o filtro por etapa em Para chamar, as etapas na ficha do cliente, o cartão em Parâmetros e o quadro Onde estão parados em Ativados)' },
  s71: { nome: 'S71', arquivo: 'supabase-s71-primeiros-giros.sql', liga: 'os primeiros giros (o bloco Por safra de migração e a comparação da mediana com o mês anterior em Ativados, e a conferência do lote de antes da migração nos dias até o giro)' },
  s73: { nome: 'S73', arquivo: 'supabase-s73-fila-do-dia.sql', liga: 'a Fila do dia e os Retornos agendados, a cadência de não resposta, o resultado “Respondeu” e os clientes em queda na lista' },
} as const satisfies Record<string, ScriptDaAtivacao>

export function ScriptsPendentes({ faltam }: { faltam: readonly ScriptDaAtivacao[] }) {
  if (faltam.length === 0) return null
  const titulo = faltam.length === 1 ? `Falta rodar a ${faltam[0].nome} no Supabase` : `Faltam ${faltam.length} scripts no Supabase: ${faltam.map(s => s.nome).join(', ')}`
  return (
    <Alert tone="warn" title={titulo}>
      <ul className="space-y-0.5">
        {faltam.map(s => <li key={s.nome}>{s.nome} ({s.arquivo}): liga {s.liga}.</li>)}
      </ul>
      <p>Até lá só isso fica desligado; o resto da tela funciona como antes.</p>
    </Alert>
  )
}
