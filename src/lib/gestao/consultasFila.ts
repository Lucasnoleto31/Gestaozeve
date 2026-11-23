// Leituras da fila do dia (só servidor). Os leads vêm direto da tabela (poucas colunas); os clientes,
// da clientes_lista de cada corretora que o usuário vê (risco, nível, campanha, contatos); o próximo
// contato (S59) vem das colunas novas — antes da S59 a fila funciona sem ele e avisa. As marcas de Perdido
// da tela Ativação (S63) tiram o cliente da fila; antes da S63 não há marca e a fila fica como sempre foi.
import { corretorasDoPerfil, type Corretora } from '@/lib/corretoras'
import { fmtDate, hojeBrasil } from '@/lib/periodo'
import { mesmaPessoa } from '@/lib/texto'
import { clientesLista, contatosClientesResumo, parametroGeral, responsaveisAtivos, statusLeadLista } from './consultas'
import { equipeLeads, falha, str } from './guard'
import { relacaoAusente } from './ativacao'
import { comContatos, comPerdidos, type ClienteFila, type ContatoDeHoje, type LeadFila } from './fila'
import { mediaAtiva } from './oportunidades'
import { atendenteDoContato } from './contatos'

type Row = Record<string, unknown>
type Erro = { code?: string; message: string } | null

export type DadosFila = {
  leads: LeadFila[]
  clientes: ClienteFila[]
  semS59: boolean          // colunas proximo_contato ainda não existem
  restrito: boolean        // atendente: só os próprios leads, sem clientes
  usuario: string
  responsaveis: string[]   // nomes da equipe (filtro "tarefas de")
  diasAlerta: number
  hoje: string
  corretoras: Corretora[]
  contatosHoje: ContatoDeHoje[]   // contatos registrados com a data de hoje (o "já feitas" do topo da fila)
}

const colunaAusente = (e: Erro) => !!e && (e.code === '42703' || /proximo_contato/i.test(e.message))

// Páginas de 1.000 (limite por chamada da API); devolve o erro em vez de lançar para o chamador decidir
async function lerTudo(consulta: (de: number, ate: number) => PromiseLike<{ data: unknown; error: Erro }>): Promise<{ rows: Row[]; error: Erro }> {
  const out: Row[] = []
  for (let de = 0; ; de += 1000) {
    const { data, error } = await consulta(de, de + 999)
    if (error) return { rows: out, error }
    const pagina = (data ?? []) as Row[]
    out.push(...pagina)
    if (pagina.length < 1000) break
  }
  return { rows: out, error: null }
}

export async function dadosDaFila(): Promise<DadosFila> {
  const { db, profile, restrito } = await equipeLeads()
  const hoje = fmtDate(hojeBrasil())
  const corretoras = corretorasDoPerfil(profile)
  const [status, responsaveis, diasAlertaTxt] = await Promise.all([statusLeadLista(), responsaveisAtivos(), parametroGeral('dias_alerta_lead', '7')])
  const diasAlerta = Math.max(1, Number(diasAlertaTxt) || 7)
  const abertoPorStatus = new Map(status.map(s => [s.status, s.tipo === 'Aberto']))
  let semS59 = false

  // Leads: as colunas da fila; sem a S59, sem proximo_contato
  const COLS = 'id, nome, whatsapp, responsavel, status, data_hora, ultimo_contato, corretora, origem'
  const consultaLeads = (cols: string) => lerTudo((de, ate) => db.from('leads').select(cols).order('id').range(de, ate))
  let r = await consultaLeads(`${COLS}, proximo_contato`)
  if (r.error && colunaAusente(r.error)) { semS59 = true; r = await consultaLeads(COLS) }
  if (r.error) falha(r.error, 'leads')
  const leads: LeadFila[] = r.rows
    .map(l => {
      const st = String(l.status ?? 'Novo')
      return {
        id: String(l.id), nome: String(l.nome ?? ''), whatsapp: str(l.whatsapp), responsavel: str(l.responsavel), status: st,
        aberto: abertoPorStatus.get(st) ?? !['Ganho', 'Perdido'].includes(st), data_hora: String(l.data_hora),
        ultimo_contato: str(l.ultimo_contato), proximo_contato: str(l.proximo_contato), corretora: str(l.corretora), origem: str(l.origem),
      }
    })
    .filter(l => (l.aberto || l.proximo_contato) && (!restrito || mesmaPessoa(l.responsavel, profile.nome)))

  // Clientes (não para o atendente): risco, campanha e retorno marcado, em cada corretora visível
  let clientes: ClienteFila[] = []
  if (!restrito) {
    const proximos = new Map<string, string>()
    if (!semS59) {
      const { data, error } = await db.from('cliente_corretora').select('cliente_id, corretora, proximo_contato').not('proximo_contato', 'is', null).range(0, 9999)
      if (error) { if (colunaAusente(error)) semS59 = true; else falha(error, 'cliente_corretora') }
      for (const p of (data ?? []) as Row[]) proximos.set(`${p.corretora}:${p.cliente_id}`, String(p.proximo_contato))
    }
    // a lista do banco vem sem os contatos com o cliente: junta o resumo de cliente_contatos de cada corretora.
    // Junto, as marcas de Perdido da tela Ativação (S63), só as colunas que a regra de validade lê. Tabela
    // ausente (antes da S63) = nenhuma marca: a fila funciona como hoje. "Tabela ausente" é a mesma pergunta
    // da página Ativação (relacaoAusente): qualquer outro erro, como uma coluna que falta, derruba a fila em
    // vez de devolver calado os Perdidos para ela.
    const [listas, marcas] = await Promise.all([
      Promise.all(corretoras.map(async c => {
        const [lista, contatos] = await Promise.all([clientesLista(c, null), contatosClientesResumo(c)])
        return comContatos(lista, contatos)
      })),
      corretoras.length === 0
        ? Promise.resolve({ rows: [] as Row[], error: null as Erro })
        : lerTudo((de, ate) => db.from('ativacao_perdidos').select('cliente_id, corretora, giro_ref').in('corretora', corretoras).order('cliente_id').order('corretora').range(de, ate)),
    ])
    if (marcas.error && !relacaoAusente(marcas.error)) falha(marcas.error, 'ativacao_perdidos')
    // a marca é do cliente em uma corretora: cada lista confere só as marcas da própria corretora
    const marcasDe = (c: Corretora) => (marcas.error ? [] : marcas.rows).filter(m => m.corretora === c).map(m => ({ cliente_id: String(m.cliente_id), giro_ref: str(m.giro_ref) }))
    clientes = listas.flatMap((lista, i) => comPerdidos(lista, marcasDe(corretoras[i])).map<ClienteFila>(c => ({
      cliente_id: c.cliente_id, corretora: corretoras[i], nome: c.nome, telefone: c.telefone, responsavel: c.responsavel, ativador: c.ativador,
      situacao: c.situacao, risco: c.risco, nivel: c.nivel, dias_sem_giro: c.dias_sem_giro, lotes_media_3m: c.lotes_media_3m,
      rendia: c.meses_ativos > 0 ? mediaAtiva(c) : 0,
      contatos: c.contatos, ultimo_contato: c.ultimo_contato, proximo_contato: proximos.get(`${corretoras[i]}:${c.cliente_id}`) ?? null,
      // "Quem está como Perdido também não deve aparecer como tarefa na Fila": montarFila pula quem vem marcado
      ...(c.perdido ? { perdido: true } : {}),
    }))).filter(c => c.risco || c.ativador || c.proximo_contato)
  }

  // O que já foi feito hoje: contatos com a data de hoje, de leads e de clientes, creditados pela mesma regra
  // do Funil › Equipe. Contato com lead conta para o responsável do lead (a tarefa era dele, mesmo que outro
  // login tenha registrado); contato com cliente conta para quem atendeu: o nome entre parênteses na nota
  // ("WhatsApp (Milena)") ou, sem ele, o login. O atendente vê só os dele.
  // Tabela ausente (antes da S47/S52) não derruba a fila: o contador fica em zero.
  const [cl, cc] = await Promise.all([
    db.from('lead_contatos').select('lead_id').eq('data', hoje).range(0, 9999),
    restrito ? Promise.resolve({ data: [], error: null }) : db.from('cliente_contatos').select('cliente_id, corretora, nota, criado_por_nome').eq('data', hoje).range(0, 9999),
  ])
  const responsavelDoLead = new Map(r.rows.map(l => [String(l.id), str(l.responsavel)]))
  const equipe = responsaveis.map(x => x.nome)
  const contatosHoje: ContatoDeHoje[] = [
    ...((cl.error ? [] : cl.data ?? []) as Row[]).map(c => ({ autor: responsavelDoLead.get(String(c.lead_id)) ?? null, alvo: `lead:${c.lead_id}` })),
    ...((cc.error ? [] : cc.data ?? []) as Row[]).map(c => ({ autor: atendenteDoContato({ nota: str(c.nota), criado_por_nome: str(c.criado_por_nome) }, equipe), alvo: `cliente:${c.corretora}:${c.cliente_id}` })),
  ].filter(c => !restrito || mesmaPessoa(c.autor, profile.nome))

  return {
    leads, clientes, semS59, restrito, usuario: profile.nome, hoje, diasAlerta, corretoras, contatosHoje,
    responsaveis: restrito ? responsaveis.filter(x => mesmaPessoa(x.nome, profile.nome)).map(x => x.nome) : responsaveis.map(x => x.nome),
  }
}
