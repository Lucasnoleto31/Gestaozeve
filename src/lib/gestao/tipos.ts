// Tipos das linhas devolvidas pelas funções do banco (supabase-s19) e das tabelas de parâmetros.
import type { Corretora } from '@/lib/corretoras'

export type StatusConta = 'Migrado' | 'Em processamento' | 'Recusou'
export type Situacao = 'Ativo' | 'Inativo' | 'Nunca girou' | 'Em processamento' | 'Recusou'

export type ClienteRow = {
  cliente_id: string
  nome: string
  documento: string | null
  telefone: string | null
  email: string | null
  uf: string | null
  perfil: string | null
  tipo_pessoa: string | null
  n_contas: number
  conta_principal: string | null
  status: StatusConta
  situacao_conta: string | null
  assessor_nome: string | null
  responsavel: string | null
  tarifa: number
  data_migracao: string | null
  data_entrada: string | null
  dias_ate_migrar: number | null
  lotes_total: number
  lotes_mes: number
  zerados_mes: number
  receita_mes: number
  receita_corretagem_mes: number
  receita_zeragem_mes: number
  lotes_12m: number
  receita_12m: number
  ultimo_giro: string | null
  ultimo_mes_giro: string | null
  meses_sem_giro: number | null
  situacao: Situacao
  alertas: string[]
  parceiro: string | null
  observacoes: string | null
  motivo_recusa: string | null
  grupo_corretagem: GrupoCorretagem | null   // situação no grupo de corretagem da corretora (null = não informado)
  // Valor do cliente (S44): todo o histórico na corretora
  receita_total: number
  primeiro_mes_giro: string | null
  meses_ativos: number                       // meses com lote operado
  // Sinais de risco (S44): antes de virar Inativo
  lotes_mes_anterior: number
  lotes_media_3m: number                     // média dos 3 meses anteriores ao de referência
  dias_sem_giro: number | null               // contados até o último dia lançado na corretora
  risco: Risco | null
  nivel: Nivel | null                        // pela média de lotes dos 3 meses anteriores (S46)
  ativador: string | null                    // atendente da campanha de ativação (S52); fora do responsável e da comissão
  contatos: number                           // contatos registrados com o cliente nesta corretora (cliente_contatos, S52)
  ultimo_contato: string | null              // data do último contato registrado
  // Posição do BTG (S68; a tela Clientes mistura a leitura da carteira, carteira.ts › camposDaCarteira): o saldo em
  // conta do último dia, a variação contra o dia anterior e o patrimônio do último dia com PL (Base BTG ou PL Total).
  // Sem posição, ficam de fora.
  saldo_conta?: number | null
  saldo_variacao?: number | null
  patrimonio?: number | null
}
// Risco de inativação (S44, corrigido na S46): vale para quem girou nos 3 meses anteriores ou no mês.
// parou = sem giro há N dias; em queda = no ritmo atual fecha o mês bem abaixo da média dos 3 meses
// anteriores (parâmetros risco_* da corretora)
export const RISCOS = ['parou', 'em queda'] as const
export type Risco = (typeof RISCOS)[number]
export const risco = (v: unknown): Risco | null => ((RISCOS as readonly string[]).includes(String(v)) ? (v as Risco) : null)
// Nível do cliente (S46) pela média de lotes/mês dos 3 meses anteriores ao de referência:
// Alto ≥ nivel_alto_lotes (1.000), Médio ≥ nivel_medio_lotes (100), Baixo abaixo disso; sem giro = null
export const NIVEIS = ['Alto', 'Médio', 'Baixo'] as const
export type Nivel = (typeof NIVEIS)[number]
export const nivel = (v: unknown): Nivel | null => ((NIVEIS as readonly string[]).includes(String(v)) ? (v as Nivel) : null)
export const NIVEL_ALTO_PADRAO = 1000
export const NIVEL_MEDIO_PADRAO = 100
// Nível pela média com os limites padrão: só para quando o banco ainda não devolve o nível (antes da S46)
export const nivelPelaMedia = (media: number): Nivel | null =>
  media <= 0 ? null : media >= NIVEL_ALTO_PADRAO ? 'Alto' : media >= NIVEL_MEDIO_PADRAO ? 'Médio' : 'Baixo'
// Grupo de corretagem: Bloqueado = o banco travou a alteração por um período; pede-se o desbloqueio
export const GRUPOS_CORRETAGEM = ['Vinculado', 'Não vinculado', 'Bloqueado'] as const
export type GrupoCorretagem = (typeof GRUPOS_CORRETAGEM)[number]
export const grupoCorretagem = (v: unknown): GrupoCorretagem | null =>
  v === true ? 'Vinculado' : v === false ? 'Não vinculado' : (GRUPOS_CORRETAGEM as readonly string[]).includes(String(v)) ? (v as GrupoCorretagem) : null
// Campos que a tabela da tela Clientes usa (o resto fica no servidor): é só isso que trafega
export const CAMPOS_CLIENTE_LINHA = [
  'cliente_id', 'nome', 'documento', 'telefone', 'email', 'n_contas', 'conta_principal', 'status', 'assessor_nome', 'responsavel', 'tarifa',
  'data_migracao', 'data_entrada', 'lotes_mes', 'receita_mes', 'lotes_12m', 'receita_12m', 'ultimo_giro', 'meses_sem_giro', 'situacao', 'alertas', 'parceiro', 'grupo_corretagem',
  'receita_total', 'lotes_mes_anterior', 'lotes_media_3m', 'dias_sem_giro', 'risco', 'nivel', 'ativador', 'contatos', 'ultimo_contato',
  'saldo_conta', 'saldo_variacao', 'patrimonio',
] as const satisfies readonly (keyof ClienteRow)[]
// os campos da posição (S68): sem posição na corretora, a página não manda essas colunas vazias para o navegador
export const CAMPOS_CARTEIRA_LINHA: readonly string[] = ['saldo_conta', 'saldo_variacao', 'patrimonio']
export type ClienteLinha = Pick<ClienteRow, (typeof CAMPOS_CLIENTE_LINHA)[number]>
// Bovespa de cada cliente (S67; receitaBovespa.ts › comBovespa): na Genial a receita do mês, de 12 meses e do
// histórico já trazem o Bovespa; no BTG ele está dentro da receita dos lotes e aparece só à parte.
// receita_lotes_mes = a receita dos lotes do mês, sem o Bovespa da Genial (a do R$ por lote).
export type CamposBovespa = { bovespa_mes: number; bovespa_12m: number; bovespa_total: number; volume_bovespa_mes: number; receita_lotes_mes: number }
export type ClienteComBovespa = ClienteRow & CamposBovespa
// Idem para a tabela da tela Receita
export const CAMPOS_RECEITA_LINHA = [
  'cliente_id', 'nome', 'situacao', 'responsavel', 'tarifa', 'data_migracao', 'lotes_mes', 'zerados_mes', 'receita_mes',
  'receita_corretagem_mes', 'receita_zeragem_mes', 'lotes_12m', 'receita_12m', 'ultimo_mes_giro', 'meses_sem_giro',
  'receita_total', 'meses_ativos', 'risco', 'dias_sem_giro', 'nivel', 'lotes_media_3m', 'bovespa_mes', 'volume_bovespa_mes', 'grupo_corretagem',
] as const satisfies readonly (keyof ClienteComBovespa)[]
export type ReceitaLinha = Pick<ClienteComBovespa, (typeof CAMPOS_RECEITA_LINHA)[number]>

export type ContaRow = {
  conta_id: string
  conta: string
  conta_digito: string | null
  situacao_conta: string | null
  status: StatusConta
  assessor_nome: string | null
  filial: string | null
  data_habilitacao: string | null
  principal: boolean
  lotes: number              // desde sempre
  lotes_12m: number
  zerados: number
  receita: number            // desde sempre
  ultimo_giro: string | null
  lotes_mes: number          // no mês de referência da ficha
  receita_mes: number
  receita_12m: number
}

export type ClienteMensalRow = { mes_ref: string; lotes: number; zerados: number; receita: number; pontos: number }

export type ExtratoRow = {
  id: string
  data: string
  conta: string | null
  ativo: string | null
  produto: string | null
  plataforma: string | null
  modo: string | null
  lotes_operados: number
  lotes_zerados: number
  tarifa: number
  zeragem_rs: number
  receita_corretagem: number
  receita_zeragem: number
  pontos: number
  nome_cliente: string | null
}

export type PorAtivoRow = { ativo: string; lotes: number; zerados: number; receita: number; operacoes: number }

export type TarifaCliente = { id: string; vigencia: string; corretagem: number; observacao: string | null }

export type ClienteCadastro = {
  id: string
  nome: string
  documento: string | null
  tipo_pessoa: string | null
  sexo: string | null
  estado_civil: string | null
  uf: string | null
  profissao: string | null
  rendimentos: number | null
  patrimonio: number | null
  email: string | null
  telefone: string | null
  perfil: string | null
  perfil_suitability: string | null
  dt_nascimento: string | null
}

export type PainelKpis = {
  mes_ref: string
  clientes_levados: number
  total_contas: number
  migrados: number
  em_processamento: number
  recusaram: number
  ativos_mes: number
  lotes_mes: number
  zerados_mes: number
  receita_mes: number
  incentivo_mes: number
  clientes_com_faixa: number
  migrados_sem_giro: number
  inativos: number
  com_alertas: number
  migrados_sem_data: number
  multi_conta: number
  linhas_nao_cadastradas: number
  lotes_nao_cadastrados: number
  ultima_data: string | null
  lotes_12m: number
  receita_12m: number
  posicao_mes: number        // contratos/ações carregados (não day trade), fora dos lotes e da receita
  acoes_operacoes_mes: number // operações de day trade em ações/cripto (corretagem fixa, fora dos lotes)
  receita_acoes_mes: number   // corretagem fixa (ações + posições com corretagem informada), já dentro de receita_mes
  em_risco: number            // clientes em risco de inativação: giraram nos 3 meses anteriores ou no mês (S44/S46)
}

// Cliente em risco (painel_resumo.em_risco, S44): os maiores primeiro
export type ClienteRiscoRow = {
  cliente_id: string
  nome: string
  responsavel: string | null
  telefone: string | null
  risco: Risco
  lotes_mes: number
  lotes_mes_anterior: number
  lotes_media_3m: number
  receita_12m: number
  ultimo_giro: string | null
  dias_sem_giro: number | null
  nivel: Nivel | null
}

// Giro de um dia (giro_diario, S44): base da projeção de fechamento do mês
export type GiroDiaRow = { dia: string; lotes: number; receita: number }

// Resumo do Painel calculado no banco (painel_resumo): totais, grupos e migrados sem giro
export type GrupoPainel = {
  tipo: 'assessor' | 'responsavel'
  grupo: string
  responsavel: string | null
  levados: number
  migrados: number
  em_processamento: number
  recusaram: number
  ativos: number
  lotes_mes: number
  receita_mes: number
  lotes_12m: number
  receita_12m: number
  com_receita: number
}
export type PainelResumo = {
  resumo: {
    levados: number; contas: number; migrados: number; em_processamento: number; recusaram: number; ativos: number
    lotes_mes: number; zerados_mes: number; receita_mes: number; lotes_12m: number; receita_12m: number
    nunca_giraram: number; inativos: number; ativos_sit: number; com_alertas: number; migrados_sem_data: number; multi_conta: number
    com_receita: number; media_dias_migrar: number | null
    nivel_alto: number; nivel_medio: number; nivel_baixo: number; em_risco_alto: number   // clientes por nível (S46)
    em_risco: number                                   // clientes em risco de inativação: giraram nos 3 meses anteriores ou no mês (S44/S46)
  }
  grupos: GrupoPainel[]
  sem_giro: { cliente_id: string; nome: string; responsavel: string | null; data_migracao: string | null; telefone: string | null }[]
  em_risco: ClienteRiscoRow[]                          // os 12 maiores em risco (S44)
}
// Posição do cliente entre os demais (ficha)
export type ClienteContexto = { posicao: number | null; com_giro: number; receita_total_mes: number; media_lotes_ativos: number }

// Cadastro manual de um cliente numa corretora (botão Novo cliente e lead ganho)
export type NovoClienteCampos = {
  nome: string
  documento: string | null
  telefone: string | null
  email: string | null
  status: string | null          // Migrado / Em processamento / Recusou (vazio = Em processamento)
  responsavel: string | null     // responsável interno (Artur, Lucas…)
  assessor: string | null        // assessor da corretora (Genial/XP), quando já se sabe
  parceiro: string | null
  corretagem: number | null      // R$/lote → tarifa inicial do cliente
  data_entrada: string | null
  data_migracao: string | null
  conta: string | null
  observacoes: string | null
  motivo_recusa: string | null
}
// Nomes dos assessores cadastrados, por corretora (para os selects de cadastro)
export type AssessoresPorCorretora = Record<Corretora, string[]>

export type PainelMensalRow = {
  mes_ref: string
  migrados_acumulados: number
  novas_migracoes: number
  entradas: number
  clientes_ativos: number
  lotes: number
  zerados: number
  receita_corretagem: number
  receita_zeragem: number
  receita: number
  incentivo: number
  clientes_pontuando: number
  clientes_com_faixa: number
  posicao: number            // posição (não day trade) no mês
  acoes_operacoes: number    // operações de day trade em ações/cripto
  receita_acoes: number      // corretagem fixa (ações + posições com corretagem informada), já dentro de receita
}

export type ClienteMesRow = { cliente_id: string; cliente_nome: string; responsavel: string | null; mes_ref: string; lotes: number; total_clientes: number }

export type LoteNaoCadastradoRow = {
  conta: string | null
  nome_cliente: string | null
  assessor_nome: string | null
  lotes: number
  linhas: number
  primeira: string | null
  ultima: string | null
}

export type MigracaoDiaRow = { dia: string; migrados: number; entradas: number; acumulado: number }

export type AssessorResumoRow = {
  assessor_nome: string
  responsavel: string | null
  tarifa: number | null
  tipo_zeragem: string | null
  clientes_ativos: number
  lotes: number
  zerados: number
  receita_corretagem: number
  receita_zeragem: number
  receita: number
  lotes_mes_anterior: number
  lotes_12m: number
  receita_12m: number
}

export type AssessorMensalRow = { mes_ref: string; assessor_nome: string; lotes: number; receita: number; clientes: number }

export type TopClienteRow = {
  cliente_id: string | null
  cliente_nome: string
  assessor_nome: string | null
  responsavel: string | null
  lotes: number
  zerados: number
  receita: number
  pct_lotes: number
}

export type IncentivoRow = {
  chave: string
  nome: string
  cliente_id: string | null
  contas: number
  lotes: number
  pontos: number
  pontos_win: number
  pontos_wdo: number
  pontos_dol: number
  pontos_outros: number
  faixa_min: number
  valor_incentivo: number
  proxima_faixa: number | null
  pontos_faltantes: number | null
}

export type IncentivoHistRow = { mes_ref: string; pontos: number; clientes_pontuando: number; clientes_com_faixa: number; incentivo: number }

export type DiarioRow = { dia: string; lotes: number; zerados: number; clientes: number; operacoes: number; receita: number }

// Uma linha do relatório num dia (tela Operações do dia), com a corretagem em uso e a do cadastro
export type OperacaoDia = {
  id: string
  conta: string | null
  cliente_id: string | null
  cliente_nome: string
  nao_cadastrado: boolean
  assessor_nome: string | null
  ativo: string | null
  produto: string | null
  modo: string | null
  plataforma: string | null
  tipo: 'lote' | 'acoes' | 'posicao' | 'zeragem'
  qtd: number
  tarifa: number               // em uso: manual, se houver, senão a do cadastro (R$/lote; ações e posição: R$ por operação)
  tarifa_manual: number | null
  tarifa_padrao: number        // o que o cadastro daria (tarifa do cliente/assessor, ou corretagem fixa de ações)
  zeragem_rs: number
  conta_para_receita: boolean  // false antes da migração (receita_desde_migracao)
  bloqueado: boolean           // o grupo de corretagem do cliente estava bloqueado no dia: sem receita, salvo ajuste à mão (S74)
  receita: number
}

export type MixPlataformaRow = { plataforma: string; lotes: number; zerados: number; clientes: number }

export type LeadRow = {
  id: string
  corretora: string | null
  data_hora: string
  nome: string
  whatsapp: string | null
  cpf: string | null
  email: string | null
  ja_opera: string | null
  origem: string | null
  responsavel: string | null
  status: string
  tipo_status: 'Aberto' | 'Fechado'
  ultimo_contato: string | null
  data_fechamento: string | null
  motivo_perda: string | null
  observacoes: string | null
  cliente_id: string | null
  cliente_nome: string | null
  cliente_status: string | null
  cliente_corretora: string | null
  conta: string | null
  girou: boolean
  lotes_12m: number
  dias: number | null
  alerta: boolean
  contatos: number             // contatos registrados no histórico (S47)
}

// Todos os campos do lead (a tela Leads usa quase todos; compactar só tira as chaves repetidas)
export const CAMPOS_LEAD = [
  'id', 'corretora', 'data_hora', 'nome', 'whatsapp', 'cpf', 'email', 'ja_opera', 'origem', 'responsavel', 'status', 'tipo_status',
  'ultimo_contato', 'data_fechamento', 'motivo_perda', 'observacoes', 'cliente_id', 'cliente_nome', 'cliente_status', 'cliente_corretora',
  'conta', 'girou', 'lotes_12m', 'dias', 'alerta', 'contatos',
] as const satisfies readonly (keyof LeadRow)[]

export type FunilMensalRow = {
  mes_ref: string
  recebidos: number
  ja_clientes: number
  ganhos: number
  perdidos: number
  safra_ganhos: number
  safra_perdidos: number
  safra_abertos: number
  abertos_acumulado: number
  dias_fechar: number | null
}

export type FunilPorRow = {
  grupo: string
  leads: number
  ja_clientes: number
  abertos: number
  ganhos: number
  perdidos: number
  taxa_ganho: number
  conversao: number
  dias_fechar: number | null
  com_alerta: number
}

// Safra de leads (funil_safra / funil_safra_por): do que entrou, o que aconteceu até hoje.
// Vocabulário do escritório: tombou = virou cliente (abriu a conta); ativado = operou.
export type FunilSafraBase = {
  recebidos: number
  contatados: number
  perdidos: number
  ganhos: number
  em_aberto: number
  ja_clientes: number       // já eram clientes migrados antes de entrar como lead (ficam fora das etapas)
  viraram_clientes: number  // cadastrados: ganhos ou ligados a um cadastro novo, qualquer status
  ativados: number          // tombaram: abriram a conta (cliente migrado)
  em_processamento: number  // cadastrados com a conta ainda em abertura
  recusaram: number         // cadastrados que recusaram a corretora
  com_giro: number          // ativados de verdade: abriram a conta e operaram
  lotes: number             // lotes operados por quem tombou (todo o histórico)
  receita: number           // receita de quem tombou (todo o histórico)
  contatos: number          // contatos registrados com os leads da safra (S47)
  contatos_ganhos: number   // contatos registrados com os leads ganhos
  ganhos_contatados: number // leads ganhos com pelo menos um contato registrado (base da média)
  // Destino de cada lead, um só por lead (S50); com ja_clientes (conta reativada) somam recebidos
  em_contato: number        // lead aberto, ainda sendo trabalhado
  perdidos_funil: number    // Perdido ou recusou a corretora
  contas_abertas: number    // Ganho, Migrado ou Em processamento (não era cliente antes)
  contas_em_abertura: number // parte de contas_abertas que ainda não migrou
}
export type FunilSafraRow = FunilSafraBase & { mes_ref: string }

// Resultado do mês (funil_resultado, S51): eventos pela data no mês e quem operou, em um tipo só
// (novo = conta migrada no mês; reativado = voltou após N meses; ativado = 1ª operação; carteira = os demais)
export type FunilResultadoRow = {
  mes_ref: string; ganhos: number; perdidos: number
  contas_novas: number; novos_operaram: number; ativados: number; reativados: number; carteira_operou: number
  receita_total: number; receita_novos: number; receita_ativados: number; receita_reativados: number; receita_carteira: number
  lotes_total: number; lotes_novos: number; lotes_ativados: number; lotes_reativados: number; lotes_carteira: number
}
// O mesmo resultado só com as contas de uma corretora (S56); ganhos e perdidos repetem o total do escritório
export type FunilResultadoCorretora = { corretora: Corretora; r: FunilResultadoRow }
export type FunilSafraPorRow = FunilSafraBase & { grupo: string }

// Resumo dos leads para o Início e o Funil (leads_resumo): contagens + leads abertos com alerta
export type LeadAcao = Pick<LeadRow, 'id' | 'nome' | 'whatsapp' | 'responsavel' | 'status' | 'tipo_status' | 'data_hora' | 'ultimo_contato' | 'dias' | 'corretora'>
export type LeadsResumo = { total: number; neste_mes: number; abertos: number; com_alerta: number; ganhos: number; perdidos: number; ja_clientes: number; acao: LeadAcao[] }
// Um contato registrado com o lead (lead_contatos, S47): a "rota" do atendimento
export type LeadContato = { id: string; lead_id: string; data: string; nota: string | null; criado_por_nome: string | null; created_at: string }
// Um dia da série de leads (leads_diario, S47): quantos entraram, contatos feitos, ganhos, perdidos e contas abertas
export type LeadDiaRow = { dia: string; entraram: number; contatos: number; ganhos: number; perdidos: number; contas_abertas: number }
// Um lead ganho num dia: a lista por trás do "+N" de clientes ganhos por dia (quem fechou, telefone e quem atendeu)
export type GanhoDia = { id: string; dia: string; nome: string; whatsapp: string | null; responsavel: string | null }
// Um contato registrado com o cliente numa corretora (cliente_contatos, S52): a rota da campanha de ativação.
// `resultado` e `resultado_em` (S69): o código do resultado do contato e o dia em que foi informado; null =
// não informado. Antes da S69 as duas chaves não vêm (undefined): é assim que a ficha sabe que o campo não existe.
export type ClienteContato = {
  id: string; cliente_id: string; corretora: string; data: string; nota: string | null; criado_por_nome: string | null; created_at: string
  resultado?: string | null; resultado_em?: string | null
}
// Campanha de ativação por atendente no mês (funil_ativacoes_por_atendente, S52): as contas atribuídas a ele
// hoje; contatos e contas contatadas no mês; quantas operaram, quantas fizeram a 1ª operação e quantas voltaram
// a operar (regra da S51: N meses após o último giro, ou após a migração se nunca girou); lotes e receita
// bruta do mês das contas com 1ª operação ou reativação
export type AtivacaoAtendenteRow = {
  ativador: string; contas: number; contatos: number; contas_contatadas: number
  operaram: number; ativados: number; reativados: number; lotes: number; receita: number
}
// Outro cadastro que já tem o CPF/CNPJ informado (para unificar)
export type ClienteDuplicado = { id: string; nome: string; corretora: string | null }
// Grupo de leads com o mesmo nome completo que as regras automáticas não unificam (leads_possiveis_duplicados, S53):
// quantos são, quantos atendentes diferentes, quem atendeu primeiro (fica como responsável ao unificar) e uma linha
// por lead (telefone, e-mail, CPF, responsável, status, contatos, entrada e, no fim, o id)
export type LeadsDuplicadosRow = { nome: string; leads: number; atendentes: number; atendeu_primeiro: string | null; detalhes: string[] }

// Parâmetros
export type Parametro = { chave: string; valor: string; descricao: string | null }
export type ReceitaMensalRow = {
  mes_ref: string
  lotes: number
  zerados: number
  receita_corretagem: number
  receita_zeragem: number
  receita: number
  clientes_ativos: number
}
export type AssessorParam = {
  id: string
  corretora: Corretora
  nome: string
  id_assessor: string | null
  corretagem: number
  tipo_zeragem: 'PADRAO' | 'FIXA'
  zeragem_fixa: number
  responsavel: string | null
  parceiro: string | null        // parceiro comissionado dono dos clientes deste assessor (S40)
  ativo: boolean
}
export type StatusContaMapa = { situacao: string; status: StatusConta }
export type Multiplicador = { produto: string; pontos: number }
export type Faixa = { pontos_min: number; valor: number }
export type Consolidado = { nome: string }
export type StatusLead = { status: string; tipo: 'Aberto' | 'Fechado'; ordem: number }
export type Responsavel = { nome: string; atende_clientes: boolean; atende_leads: boolean; ativo: boolean; comissionado: boolean }
// Parceiro da tela Comissões e do extrato: comissionado (Parâmetros › Responsáveis) ou citado no campo
// Parceiro da ficha dos clientes / dos assessores; clientes = quantas fichas trazem o nome
export type Parceiro = { nome: string; comissionado: boolean; clientes: number }

// Comissão de parceiros por abertura e ativação de conta (S39)
export type ComissaoItem = {
  cliente_id: string
  nome: string
  corretora: string
  origem: 'lead' | 'parceiro' | 'assessor' | 'responsavel' | 'campanha'   // responsavel = responsável interno é o parceiro (ficha ou herdado do assessor); campanha = conta atribuída na campanha de ativação (S54)
  data_lead: string | null
  assessor_nome: string | null     // assessor do cliente, quando a origem é o assessor ou o responsável
  status: string
  data_abertura: string | null     // migração que conta como abertura
  data_ativacao: string | null     // primeira operação depois da abertura
  prazo_dias: number
  limite_ativacao: string | null
  ativou_no_prazo: boolean
  mes_abertura: string | null
  mes_ativacao: string | null
  valor_abertura: number
  valor_ativacao: number
  situacao: string                 // Ativado · Reativado · Aberto, no prazo · Prazo vencido · Operou fora do prazo · Conta anterior ao lead · Em processamento · Recusou
  reativacoes: number              // voltas a operar depois de N meses parado (contam como ativação)
  ultima_reativacao: string | null
}
export type ComissaoMensalRow = {
  mes_ref: string; parceiro: string; corretora: string
  aberturas: number; ativacoes: number; reativacoes: number; valor_abertura: number; valor_ativacao: number
  contas_mes: number        // contas distintas com evento no mês
  receita_contas: number    // receita bruta dessas contas no mês (corretagem + zeragem + avulsas, antes de repasse e impostos)
  receita_carteira: number  // receita bruta da carteira inteira do parceiro no mês
}
// Um evento (abertura, ativação ou reativação) de uma conta, com a receita que a conta gerou
export type ComissaoContaMes = {
  mes_ref: string; cliente_id: string; nome: string; corretora: string; origem: ComissaoItem['origem']; assessor_nome: string | null
  tipo: 'abertura' | 'ativacao' | 'reativacao'; data: string; valor: number
  lotes_mes: number; receita_mes: number; receita_desde: number   // no mês do evento · acumulada do mês do evento até hoje
}
export type ComissaoPagamento = { id: string; parceiro: string; corretora: string | null; mes_ref: string; valor: number; data_pagamento: string; observacao: string | null; criado_por_nome: string | null }
export type ComissaoRegra = { id: string; parceiro: string; corretora: string; vigencia: string; prazo_ativacao_dias: number; reativacao_meses: number; metas_abertura: string; metas_ativacao: string }
// Extrato mensal do parceiro (S48): uma conta da carteira com lotes e receita bruta do mês e dos 12 meses
export type ExtratoParceiroRow = {
  cliente_id: string; nome: string; corretora: string; conta: string | null; status: string; origem: ComissaoItem['origem']; assessor_nome: string | null
  data_abertura: string | null; lotes_mes: number; zerados_mes: number; receita_mes: number; lotes_12m: number; receita_12m: number; ultimo_mes_giro: string | null
}
export type SituacaoNaoMapeada = { situacao: string; contas: number }
export type AssessorNaoCadastrado = { assessor_nome: string; contas: number; lotes: number }

export type Importacao = {
  id: string
  corretora: string
  tipo: 'clientes' | 'lotes' | 'leads' | 'bovespa' | 'carteira'   // bovespa e carteira (posição e saldo) desde a S65
  nome_arquivo: string
  linhas: number
  linhas_novas: number
  linhas_ignoradas: number
  data_min: string | null
  data_max: string | null
  detalhes: Record<string, unknown> | null
  criado_por_nome: string | null
  created_at: string
}

// Resultado padrão das server actions
export type Resultado<T = undefined> = { ok: true; dados: T } | { ok: false; erro: string }

// Campos editáveis de um lead (formulário)
// Resultado da busca rápida de cliente (nome, telefone, CPF, e-mail ou conta)
export type ClienteEncontrado = { id: string; nome: string; documento: string | null; conta: string | null; telefone: string | null; email: string | null }

export type LeadCampos = {
  nome: string; whatsapp: string | null; cpf: string | null; email: string | null; ja_opera: string | null; corretora: string | null
  origem: string | null; responsavel: string | null; status: string; ultimo_contato: string | null; data_fechamento: string | null
  motivo_perda: string | null; observacoes: string | null
}
