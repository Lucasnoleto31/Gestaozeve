// Os dias em que a B3 negocia: segunda a sexta, menos os feriados da bolsa. É a régua da previsão do mês ("fecha em").
// Lucas, 16/12/2026: a previsão contava 23 dias em dezembro, mas a bolsa não abre em 24, 25 e 31/12: são 20.
//
// Sai de regra, sem lista para alguém atualizar todo ano. Conferida com o calendário oficial da B3 (b3.com.br,
// Calendário de negociação, até 2027) e com os dias com giro da Genial em 2026, os mesmos em todos os meses fechados.
// Não é o "dia útil" do sistema (diasUteis, em btg.ts): lá o feriado conta, e é a régua dos contatos e do ritmo da
// ficha do cliente. Só funções puras (testes em pregoes.test.ts).
import { somarDias, type MesRef } from './meses'

// Sem pregão todo ano, na mesma data ('MM-DD'). Em 24/12 os bancos abrem e a bolsa não. 20/11 é feriado nacional
// desde 2024. Os feriados só de São Paulo (25/01 e 09/07) ficam de fora: desde 2022 têm pregão.
const SEM_PREGAO = new Set(['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-24', '12-25'])

const fimDeSemana = (dia: string) => [0, 6].includes(new Date(`${dia}T12:00:00Z`).getUTCDay())

// Domingo de Páscoa (cálculo de Meeus para o calendário gregoriano)
function pascoa(ano: number): string {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const x = h + l - 7 * m + 114
  return `${ano}-${String(Math.floor(x / 31)).padStart(2, '0')}-${String((x % 31) + 1).padStart(2, '0')}`
}

// Sem pregão em data que muda: segunda e terça de Carnaval, Sexta-feira Santa, Corpus Christi e o último dia útil do
// ano, de expediente interno nos bancos (31/12 ou a sexta antes dele)
function semPregaoMovel(ano: number): string[] {
  const p = pascoa(ano)
  let ultimo = `${ano}-12-31`
  while (fimDeSemana(ultimo)) ultimo = somarDias(ultimo, -1)
  return [somarDias(p, -48), somarDias(p, -47), somarDias(p, -2), somarDias(p, 60), ultimo]
}

const porMes = new Map<MesRef, string[]>()

// Os dias de pregão do mês ('YYYY-MM-DD'), em ordem
export function pregoesDoMes(mes: MesRef): string[] {
  const guardado = porMes.get(mes)
  if (guardado) return guardado
  const moveis = semPregaoMovel(+mes.slice(0, 4)), dias: string[] = []
  for (let d = mes; d.slice(0, 7) === mes.slice(0, 7); d = somarDias(d, 1)) {
    if (!fimDeSemana(d) && !SEM_PREGAO.has(d.slice(5)) && !moveis.includes(d)) dias.push(d)
  }
  porMes.set(mes, dias)
  return dias
}

// Quantos pregões o mês de `dia` já teve até ele, inclusive
export const pregoesAte = (dia: string): number => pregoesDoMes(`${dia.slice(0, 7)}-01`).filter(d => d <= dia).length
