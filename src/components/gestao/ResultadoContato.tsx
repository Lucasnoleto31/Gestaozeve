'use client'

// O resultado do contato com o cliente (S69). Lucas, 29/11/2026: "Ao registrar contato, um campo opcional
// 'Resultado' com lista fechada [...]. Começa em 'não informado'; o registro com um clique continua
// funcionando." Duas peças, usadas pela lista da Ativação e pela ficha do cliente:
//  - OpcoesDeResultado: as opções do seletor nativo (a primeira é o "não informado");
//  - JanelaDoResultado: informar depois, com um toque. Os sete resultados como botões (um toque grava e a
//    janela fecha), "tirar o resultado" quando há um e, na Ativação, os atalhos de "Chamar de novo", que
//    gravam o retorno combinado (o mesmo da ficha).
// É uma janela da casa: nada aqui abre diálogo do navegador, e nenhum texto repete o nome de um botão da
// linha da Ativação (a rotina automática acha os botões pelo texto).
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Alert } from '@/components/ui/Alert'
import { resultadosParaEscolher, type ResultadoDoContato } from '@/lib/gestao/origens'
import { atalhosDeRetorno } from '@/lib/gestao/chamarHoje'
import { diaComSemana } from '@/lib/gestao/contatos'

// O que está sendo gravado na janela (para o botão certo girar): o código do resultado, o dia do retorno ou um destes dois
export const TIRANDO_RESULTADO = 'tirar-resultado'
export const TIRANDO_RETORNO = 'tirar-retorno'

const LINK = 'link mt-3 text-label disabled:opacity-60 max-md:inline-flex max-md:min-h-11 max-md:items-center'

// `comRespondeu`: o código "Respondeu" (S73) já está no banco
export function OpcoesDeResultado({ vazio, comRespondeu = false }: { vazio: string; comRespondeu?: boolean }) {
  return (
    <>
      <option value="">{vazio}</option>
      {resultadosParaEscolher(comRespondeu).map(r => <option key={r.codigo} value={r.codigo}>{r.rotulo}</option>)}
    </>
  )
}

export function JanelaDoResultado({ aberta, nome, contato, atual, gravando, erro, onEscolher, onFechar, retorno, comRespondeu = false }: {
  aberta: boolean
  nome?: string                        // o cliente (subtítulo)
  contato?: string | null              // o dia do contato que recebe o resultado
  atual: ResultadoDoContato | null     // o resultado que esse contato tem agora
  gravando: string | null              // o que está indo para o servidor (o botão gira e os outros esperam)
  erro: string | null
  onEscolher: (resultado: ResultadoDoContato | null) => void   // null = tirar o resultado
  onFechar: () => void
  // "Chamar de novo": só na lista da Ativação. `atual` = o retorno combinado que está valendo
  retorno?: { atual: string | null; hoje: string; onEscolher: (dia: string | null) => void }
  comRespondeu?: boolean               // o código "Respondeu" (S73) já está no banco
}) {
  const ocupada = gravando != null
  return (
    // enquanto grava a janela não fecha: se o servidor recusar, a mensagem tem de ter onde aparecer
    <Modal open={aberta} onClose={() => { if (!ocupada) onFechar() }} title="Resultado do contato" subtitle={nome} size="sm">
      {erro && <Alert tone="danger" className="mb-3">{erro}</Alert>}
      {contato && <p className="mb-3 text-label text-fg-muted">Contato de {diaComSemana(contato)}. Um toque grava.</p>}
      <div className="flex flex-col gap-2">
        {resultadosParaEscolher(comRespondeu, atual).map(r => {
          const escolhido = atual === r.codigo
          return (
            // o resultado que o contato já tem fica na tinta; tocar nele só fecha a janela
            <Button key={r.codigo} variant={escolhido ? 'primary' : 'secondary'} size="sm" aria-pressed={escolhido}
              className="h-auto min-h-9 w-full justify-start whitespace-normal py-1.5 text-left max-md:min-h-11"
              loading={gravando === r.codigo} disabled={ocupada} onClick={() => (escolhido ? onFechar() : onEscolher(r.codigo))}>
              {r.rotulo}
            </Button>
          )
        })}
      </div>
      {atual && <button type="button" className={LINK} disabled={ocupada} onClick={() => onEscolher(null)}>tirar o resultado</button>}

      {retorno && (
        <div className="mt-5 border-t border-line pt-4">
          <p className="label">Chamar de novo</p>
          <p className="mt-1 text-label text-fg-muted">
            {retorno.atual ? `Retorno combinado para ${diaComSemana(retorno.atual)}.` : 'Grava o retorno combinado, o mesmo da ficha.'}
          </p>
          <div className="mt-2 flex flex-col gap-2">
            {atalhosDeRetorno(retorno.hoje).map(a => (
              <Button key={a.rotulo} variant="secondary" size="sm" className="w-full justify-start max-md:h-11"
                loading={gravando === a.dia} disabled={ocupada} onClick={() => retorno.onEscolher(a.dia)}>
                <span>{a.rotulo}</span><span className="ml-auto font-normal tabular-nums text-fg-muted">{diaComSemana(a.dia)}</span>
              </Button>
            ))}
          </div>
          {retorno.atual && <button type="button" className={LINK} disabled={ocupada} onClick={() => retorno.onEscolher(null)}>tirar o retorno</button>}
        </div>
      )}
    </Modal>
  )
}
