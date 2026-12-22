'use server'

// Escritas do controle (server actions chamadas pelos componentes de cliente).
// Importações vão em blocos (o Vercel limita o corpo da requisição a 4,5 MB).
import { revalidatePath } from 'next/cache'
import { corretoraValida, equipe, equipeDoLead, equipeLeads, falha, num, responsavelDoUsuario, somenteAdmin, type Admin } from './guard'
import { dataBR, type ClienteImport, type LeadImport, type LoteImport } from './planilhas'
import { lerFaixas, lerMetas, lerParceirosRepasse, lerParticipacoes, lerPctMes, numeroParam } from './btg'
import { CORRETORA_LABEL, CORRETORA_SLUG, temListaPropria, type Corretora } from '@/lib/corretoras'
import { mesmaPessoa, normTexto } from '@/lib/texto'
import { buscarClientes, clienteContatos, funcaoAusente, leadContatos, lotesNoPeriodo, todasAsLinhas } from './consultas'
import { esquecerMesReferencia } from './pagina'
import { ehIso, parseMes } from './meses'
import { avisosDasMarcas, copiasParaGravar, planoDasMarcas, quemSegueSemContar } from './unificarMarcas'
import { entradasNoModelo } from './consultasNaoConta'
import { faixasValidas } from './comissao'
import { relacaoAusente } from './ativacao'
import { BLOQUEADO, bloqueioAberto, diaParaGravar, primeiroDiaAberto } from './bloqueio'
import { bloqueiosDoCliente } from './consultasBloqueio'
import { fechamentoDoCliente } from './consultasFechamento'
import { fmtDate, hojeBrasil } from '@/lib/periodo'
import { GRUPOS_CORRETAGEM, NIVEL_ALTO_PADRAO, NIVEL_MEDIO_PADRAO, type ClienteDuplicado, type LeadCampos, type NovoClienteCampos, type Resultado } from './tipos'

type Row = Record<string, unknown>
type Db = Awaited<ReturnType<typeof equipe>>['db']

async function tentar<T>(fn: () => Promise<T>): Promise<Resultado<T>> {
  try {
    return { ok: true, dados: await fn() }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Erro inesperado' }
  }
}

function revalidarCorretora(corretora: Corretora) {
  esquecerMesReferencia(corretora)
  revalidatePath(`/${CORRETORA_SLUG[corretora]}`, 'layout')
  revalidatePath('/dashboard')
}

async function recalcular(db: Admin, corretora: Corretora) {
  const { error } = await db.rpc('recalcular_lotes', { p_corretora: corretora, p_importacao_id: null })
  if (error) falha(error, 'recalcular_lotes')
}

// ── Importação de clientes ─────────────────────────────────────────────────
export async function importarClientes(corretoraIn: string, nomeArquivo: string, linhas: ClienteImport[]) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db, profile } = await somenteAdmin()
    const tot = { clientesNovos: 0, contasNovas: 0, contasAtualizadas: 0, semConta: 0, porCpf: 0, porConta: 0, porTelefone: 0, porNome: 0 }
    for (let i = 0; i < linhas.length; i += 1000) {
      const bloco = linhas.slice(i, i + 1000)
      const { data, error } = await db.rpc('importar_clientes', { p_corretora: corretora, p_linhas: bloco })
      if (error) falha(error, 'importar_clientes')
      const r = ((data ?? []) as Row[])[0] ?? {}
      tot.clientesNovos += num(r.clientes_novos); tot.contasNovas += num(r.contas_novas); tot.contasAtualizadas += num(r.contas_atualizadas)
      tot.semConta += num(r.sem_conta); tot.porCpf += num(r.por_cpf); tot.porConta += num(r.por_conta); tot.porTelefone += num(r.por_telefone); tot.porNome += num(r.por_nome)
    }
    const { error } = await db.from('importacoes').insert({
      corretora, tipo: 'clientes', nome_arquivo: nomeArquivo, linhas: linhas.length, linhas_novas: tot.contasNovas, linhas_ignoradas: 0,
      detalhes: {
        clientes_novos: tot.clientesNovos, contas_atualizadas: tot.contasAtualizadas, sem_conta: tot.semConta,
        por_cpf: tot.porCpf, por_conta: tot.porConta, por_telefone: tot.porTelefone, por_nome: tot.porNome,
      },
      criado_por: profile.user_id, criado_por_nome: profile.nome,
    })
    if (error) falha(error, 'importacoes')
    revalidarCorretora(corretora)
    return { linhas: linhas.length, ...tot }
  })
}

// ── Importação de lotes (em blocos) ────────────────────────────────────────
// Antes de importar: o que já existe no período do arquivo
export async function prepararLotes(corretoraIn: string, dataMin: string, dataMax: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    await somenteAdmin()
    return lotesNoPeriodo(corretora, dataMin, dataMax)
  })
}

export type ModoImportacao = 'completar' | 'substituir' | 'acrescentar'

// Dias que já têm lançamento no período (dias_com_lotes, S32; antes dela, lê a tabela)
async function diasComLotes(db: Admin, corretora: Corretora, dataMin: string, dataMax: string): Promise<string[]> {
  const { data, error } = await db.rpc('dias_com_lotes', { p_corretora: corretora, p_inicio: dataMin, p_fim: dataMax })
  if (!error) return ((data ?? []) as Row[]).map(r => String(r.dia))
  if (!funcaoAusente(error)) falha(error, 'dias_com_lotes')
  const linhas = await todasAsLinhas<{ data: string }>((de, ate) => db.from('lotes').select('data').eq('corretora', corretora).gte('data', dataMin).lte('data', dataMax).range(de, ate), 'lotes')
  return [...new Set(linhas.map(l => String(l.data)))].sort()
}

// Modos: completar grava só os dias que ainda não têm lançamento (o resto do arquivo é ignorado);
// substituir apaga o período e grava o arquivo (menos os dias de importações protegidas, os ajustes
// de fechamento); acrescentar grava tudo por cima. Devolve os dias que o importador deve pular.
export async function iniciarImportacaoLotes(corretoraIn: string, nomeArquivo: string, dataMin: string, dataMax: string, modo: ModoImportacao) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db, profile } = await somenteAdmin()
    let removidas = 0
    const diasExistentes = modo === 'completar' ? await diasComLotes(db, corretora, dataMin, dataMax) : []
    // importações protegidas (ajustes de fechamento) nunca são apagadas nem duplicadas
    const { data: prot } = await db.from('importacoes').select('id').eq('corretora', corretora).eq('protegida', true)
    const protegidas = ((prot ?? []) as Row[]).map(p => String(p.id))
    let diasProtegidos: string[] = []
    if (protegidas.length) {
      const { data: lp } = await db.from('lotes').select('data').eq('corretora', corretora).gte('data', dataMin).lte('data', dataMax).in('importacao_id', protegidas).range(0, 9999)
      diasProtegidos = [...new Set(((lp ?? []) as Row[]).map(r => String(r.data)))].sort()
    }
    let diasAntes: string[] = []
    if (modo === 'substituir') {
      diasAntes = await diasComLotes(db, corretora, dataMin, dataMax)
      let q = db.from('lotes').delete({ count: 'exact' }).eq('corretora', corretora).gte('data', dataMin).lte('data', dataMax)
      if (protegidas.length) q = q.not('importacao_id', 'in', `(${protegidas.join(',')})`)
      const { count, error } = await q
      if (error) falha(error, 'lotes')
      removidas = count ?? 0
    }
    const { data, error } = await db.from('importacoes').insert({
      corretora, tipo: 'lotes', nome_arquivo: nomeArquivo, data_min: dataMin, data_max: dataMax,
      detalhes: { modo, removidas, status: 'em andamento', dias_antes: diasAntes, dias_protegidos: diasProtegidos }, criado_por: profile.user_id, criado_por_nome: profile.nome,
    }).select('id').single()
    if (error) falha(error, 'importacoes')
    return { importacaoId: String((data as Row).id), removidas, diasExistentes, diasProtegidos }
  })
}

export async function enviarLotes(corretoraIn: string, importacaoId: string, linhas: LoteImport[]) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const { data, error } = await db.rpc('importar_lotes', { p_corretora: corretora, p_importacao_id: importacaoId, p_linhas: linhas })
    if (error) falha(error, 'importar_lotes')
    return { inseridas: num(data) }
  })
}

export async function concluirImportacaoLotes(corretoraIn: string, importacaoId: string, totais: { linhas: number; inseridas: number; ignoradas?: number; operados: number; zerados: number; diasIgnorados?: string[] }) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const { data: atual } = await db.from('importacoes').select('detalhes').eq('id', importacaoId).maybeSingle()
    const anteriores = ((atual as Row | null)?.detalhes as Row | null) ?? {}
    // substituir: dias que existiam antes e o arquivo não trouxe (sumiram com a substituição)
    const diasAntes = Array.isArray(anteriores.dias_antes) ? (anteriores.dias_antes as string[]) : []
    let diasFaltando: string[] = []
    if (diasAntes.length) {
      const novos = await todasAsLinhas<{ data: string }>((de, ate) => db.from('lotes').select('data').eq('importacao_id', importacaoId).range(de, ate), 'lotes')
      const temDia = new Set(novos.map(r => String(r.data)))
      const protegidos = new Set(Array.isArray(anteriores.dias_protegidos) ? (anteriores.dias_protegidos as string[]) : [])
      diasFaltando = diasAntes.filter(d => !temDia.has(d) && !protegidos.has(d)).sort()
    }
    const detalhes = { ...anteriores, status: 'concluída', operados: totais.operados, zerados: totais.zerados, dias_faltando: diasFaltando, dias_ignorados: totais.diasIgnorados ?? [] }
    const { error } = await db.from('importacoes').update({ linhas: totais.linhas, linhas_novas: totais.inseridas, linhas_ignoradas: totais.ignoradas ?? 0, detalhes }).eq('id', importacaoId)
    if (error) falha(error, 'importacoes')
    revalidarCorretora(corretora)
    return { diasFaltando }
  })
}

export async function cancelarImportacaoLotes(corretoraIn: string, importacaoId: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    // ON DELETE CASCADE apaga os lotes do bloco que já tinha entrado
    const { error } = await db.from('importacoes').delete().eq('id', importacaoId)
    if (error) falha(error, 'importacoes')
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

// Desfaz uma importação de lotes concluída (apaga os lotes dela), de posição (S68: apaga o saldo e o patrimônio
// que ela gravou) ou um dia de Bovespa (S65: apaga os negócios em ações daquele dia). Em todos basta apagar a
// importação: o que ela gravou sai junto (ON DELETE CASCADE).
export async function desfazerImportacao(corretoraIn: string, importacaoId: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const { data, error: e1 } = await db.from('importacoes').select('tipo, corretora').eq('id', importacaoId).maybeSingle()
    if (e1) falha(e1, 'importacoes')
    const imp = data as Row | null
    if (!imp || imp.corretora !== corretora) throw new Error('Importação não encontrada')
    if (imp.tipo !== 'lotes' && imp.tipo !== 'carteira' && imp.tipo !== 'bovespa') throw new Error('Só importações de lotes, de posição e de Bovespa podem ser desfeitas (clientes e leads são atualizações de cadastro)')
    const { error } = await db.from('importacoes').delete().eq('id', importacaoId)
    if (error) falha(error, 'importacoes')
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

// ── Importação de leads ────────────────────────────────────────────────────
export async function importarLeads(nomeArquivo: string, linhas: LeadImport[]) {
  return tentar(async () => {
    const { db, profile } = await somenteAdmin()
    const { data: imp, error: e0 } = await db.from('importacoes').insert({
      corretora: 'GERAL', tipo: 'leads', nome_arquivo: nomeArquivo, linhas: linhas.length, criado_por: profile.user_id, criado_por_nome: profile.nome,
    }).select('id').single()
    if (e0) falha(e0, 'importacoes')
    const id = String((imp as Row).id)
    let novos = 0, atualizados = 0, reentradas = 0
    for (let i = 0; i < linhas.length; i += 1000) {
      const { data, error } = await db.rpc('importar_leads', { p_importacao_id: id, p_linhas: linhas.slice(i, i + 1000) })
      if (error) falha(error, 'importar_leads')
      const r = ((data ?? []) as Row[])[0] ?? {}
      novos += num(r.novos); atualizados += num(r.atualizados); reentradas += num(r.reentradas)   // reentradas só depois da S44
    }
    await db.from('importacoes').update({ linhas_novas: novos, linhas_ignoradas: linhas.length - novos, detalhes: { atualizados, reentradas } }).eq('id', id)
    revalidatePath('/leads', 'layout')
    revalidatePath('/funil')
    return { linhas: linhas.length, novos, atualizados, reentradas }
  })
}

// ── Cliente: campos manuais, tarifas, cadastro ─────────────────────────────
// Os dias do bloqueio do grupo de corretagem mudam com o que a ficha mandou? null = não (ou a S74 ainda não rodou): o
// grupo é gravado só na ficha, como sempre foi. Quem não está nem fica bloqueado sai logo, sem depender da leitura dos
// fechamentos. Data que não serve (mês já fechado, depois de hoje) vira erro na tela.
async function diasDoBloqueio(corretora: Corretora, clienteId: string, novo: { grupo: string | null; dia: string | null; migracao: string | null }): Promise<{ grupo: string | null; dia: string } | null> {
  const bloqueios = await bloqueiosDoCliente(corretora, clienteId)
  if (!bloqueios) return null
  const aberto = bloqueioAberto(bloqueios)
  if (novo.grupo !== BLOQUEADO && !aberto) return null
  const fechamento = await fechamentoDoCliente(corretora, clienteId)
  if (!fechamento) throw new Error('Não foi possível conferir os meses já fechados; tente de novo')
  const dia = diaParaGravar({ ...novo, aberto, limite: primeiroDiaAberto(fechamento.fechados), hoje: hojeIso(), corretora: CORRETORA_LABEL[corretora] })
  return dia ? { grupo: novo.grupo, dia } : null
}

// Campos manuais do cliente na corretora. Status manual vale sobre o status da conta
// (vazio = automático); responsável muda também o "assessor" dos lotes que herdaram o anterior.
export async function salvarCamposCliente(corretoraIn: string, clienteId: string, campos: {
  data_entrada: string | null; parceiro: string | null; observacoes: string | null; motivo_recusa: string | null
  status?: string | null; responsavel?: string | null; data_migracao?: string | null; assessor?: string | null
  grupo_corretagem?: string | null    // Vinculado / Não vinculado / Bloqueado (vazio = não informado)
  grupo_dia?: string | null           // Bloqueado: o primeiro dia sem receita; saindo dele: o primeiro em que ela volta (S74)
  ativador?: string | null            // atendente da campanha de ativação (S52); vazio = fora da campanha
}) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await equipe()
    const limpo = (v: string | null | undefined) => (v && v.trim() !== '' ? v.trim() : null)
    const status = limpo(campos.status)
    if (status && !['Migrado', 'Em processamento', 'Recusou'].includes(status)) throw new Error('Status inválido')
    const dataMigracao = limpo(campos.data_migracao)
    if (dataMigracao && !/^\d{4}-\d{2}-\d{2}$/.test(dataMigracao)) throw new Error('Data de migração inválida')
    const responsavel = limpo(campos.responsavel)

    const { data: atual } = await db.from('cliente_corretora').select('responsavel').eq('cliente_id', clienteId).eq('corretora', corretora).maybeSingle()
    const responsavelAntigo = ((atual as Row | null)?.responsavel as string | null) ?? null

    const registro: Record<string, unknown> = {
      cliente_id: clienteId, corretora,
      data_entrada: limpo(campos.data_entrada), parceiro: limpo(campos.parceiro), observacoes: limpo(campos.observacoes), motivo_recusa: limpo(campos.motivo_recusa),
      status, responsavel, data_migracao: dataMigracao,
      updated_at: new Date().toISOString(),
    }
    if (campos.assessor !== undefined) registro.assessor = limpo(campos.assessor)
    if (campos.grupo_corretagem !== undefined) {
      const g = limpo(campos.grupo_corretagem)
      if (g && !(GRUPOS_CORRETAGEM as readonly string[]).includes(g)) throw new Error('Grupo de corretagem inválido')
      registro.grupo_corretagem = g
    }
    if (campos.ativador !== undefined) registro.ativador = limpo(campos.ativador)
    // Com o grupo bloqueado o cliente não conta receita (S74): quando os dias do bloqueio mudam, o grupo é gravado pela
    // função do banco, junto com os dias e o recálculo dos lotes, depois dos outros campos (a migração entra na conta)
    const bloqueio = campos.grupo_corretagem === undefined ? null
      : await diasDoBloqueio(corretora, clienteId, { grupo: registro.grupo_corretagem as string | null, dia: campos.grupo_dia ?? null, migracao: dataMigracao })
    if (bloqueio) delete registro.grupo_corretagem
    let { error } = await db.from('cliente_corretora').upsert(registro, { onConflict: 'cliente_id,corretora' })
    // antes da S25 (assessor), da S33 (grupo_corretagem) e da S52 (ativador) a coluna não existe: grava o resto mesmo assim
    for (const col of ['assessor', 'grupo_corretagem', 'ativador'] as const) {
      if (error && col in registro && new RegExp(col, 'i').test(error.message)) {
        delete registro[col]
        ;({ error } = await db.from('cliente_corretora').upsert(registro, { onConflict: 'cliente_id,corretora' }))
      }
    }
    if (error) falha(error, 'cliente_corretora')
    if (bloqueio) {
      const { error: eGrupo } = await db.rpc('definir_grupo_corretagem', { p_corretora: corretora, p_cliente_id: clienteId, p_grupo: bloqueio.grupo, p_data: bloqueio.dia })
      if (eGrupo) falha(eGrupo, 'definir_grupo_corretagem')
    }

    // Lotes sem assessor da corretora (BTG) seguem o responsável: troca quem herdou o antigo
    if (responsavel && responsavel !== responsavelAntigo) {
      const novo = { assessor_nome: responsavel, assessor_norm: normTexto(responsavel) }
      const base = () => db.from('lotes').update(novo).eq('corretora', corretora).eq('cliente_id', clienteId)
      const r1 = await base().is('assessor_nome', null)
      if (r1.error) falha(r1.error, 'lotes')
      if (responsavelAntigo) {
        const r2 = await base().eq('assessor_nome', responsavelAntigo)
        if (r2.error) falha(r2.error, 'lotes')
      }
      await recalcular(db, corretora)
    }
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

const hojeIso = () => fmtDate(hojeBrasil())

// Cadastro manual de um cliente na corretora. Passa pela mesma rotina da importação: quem já
// existe (CPF, conta, telefone ou nome único) é completado, não duplicado. Devolve o id da ficha.
async function cadastrarCliente(db: Admin, corretora: Corretora, campos: NovoClienteCampos) {
  const limpo = (v: string | null | undefined) => (v && v.trim() !== '' ? v.trim() : null)
  const nome = limpo(campos.nome)
  if (!nome) throw new Error('Informe o nome do cliente')
  const documento = limpo(campos.documento)?.replace(/\D/g, '') || null
  if (documento && documento.length !== 11 && documento.length !== 14) throw new Error('CPF tem 11 dígitos e CNPJ tem 14')
  const status = limpo(campos.status) ?? 'Em processamento'
  if (!['Migrado', 'Em processamento', 'Recusou'].includes(status)) throw new Error('Status inválido')
  const data = (v: string | null | undefined, rotulo: string) => {
    const d = limpo(v)
    if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error(`${rotulo} inválida`)
    return d
  }
  const dataEntrada = data(campos.data_entrada, 'Data de entrada')
  const dataMigracao = data(campos.data_migracao, 'Data de migração')
  if (campos.corretagem != null && (!Number.isFinite(campos.corretagem) || campos.corretagem < 0)) throw new Error('Corretagem inválida')
  const conta = limpo(campos.conta)?.replace(/\D/g, '') || null

  const linha: ClienteImport = {
    conta: conta ?? '', conta_digito: '', id_conta: '', id_cliente: '', nome, documento: documento ?? '', assessor: limpo(campos.assessor) ?? '', filial: '', situacao_conta: '',
    tipo_pessoa: documento ? (documento.length === 14 ? 'J' : 'F') : '', sexo: '', estado_civil: '', uf: '', profissao: '', rendimentos: null, patrimonio: null,
    email: limpo(campos.email)?.toLowerCase() ?? '', telefone: limpo(campos.telefone) ?? '', perfil: '', perfil_suitability: '', dt_nascimento: null,
    data_habilitacao: dataMigracao, soma_total: null, id_assessor: '', dt_partition: null,
    data_entrada: dataEntrada, parceiro: limpo(campos.parceiro) ?? '', observacoes: limpo(campos.observacoes) ?? '', motivo_recusa: limpo(campos.motivo_recusa) ?? '',
    status, responsavel: limpo(campos.responsavel) ?? '', corretagem: campos.corretagem,
  }
  const { data: res, error } = await db.rpc('importar_clientes', { p_corretora: corretora, p_linhas: [linha] })
  if (error) falha(error, 'importar_clientes')
  const r = ((res ?? []) as Row[])[0] ?? {}
  const novo = num(r.clientes_novos) > 0
  const casadoPor = num(r.por_cpf) ? 'CPF/CNPJ' : num(r.por_conta) ? 'conta' : num(r.por_telefone) ? 'telefone' : num(r.por_nome) ? 'nome' : null

  // Acha o cliente para abrir a ficha: pelo CPF ou pelo nome (preferindo quem tem ficha nesta corretora)
  let clienteId: string | null = null
  if (documento) {
    const { data: c } = await db.from('clientes').select('id').eq('documento', documento).maybeSingle()
    clienteId = c ? String((c as Row).id) : null
  }
  if (!clienteId) {
    const { data: cs } = await db.from('clientes').select('id').eq('nome_norm', normTexto(nome)).limit(20)
    const ids = ((cs ?? []) as Row[]).map(x => String(x.id))
    if (ids.length) {
      const { data: cc } = await db.from('cliente_corretora').select('cliente_id').eq('corretora', corretora).in('cliente_id', ids).limit(1)
      clienteId = cc && cc.length ? String((cc[0] as Row).cliente_id) : ids[0]
    }
  }
  return { clienteId, novo, casadoPor }
}

export async function criarCliente(corretoraIn: string, campos: NovoClienteCampos) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await equipe()
    const r = await cadastrarCliente(db, corretora, campos)
    revalidarCorretora(corretora)
    return r
  })
}

// Lead ganho: cria (ou completa) a ficha do cliente na corretora escolhida, fecha o lead como
// Ganho hoje e liga os dois. Daí em diante os imports de lotes e clientes cruzam pelo CPF,
// telefone ou nome.
export async function converterLeadEmCliente(leadId: string, corretoraIn: string, campos: NovoClienteCampos) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await equipeDoLead(leadId)
    const { data: lead, error: e0 } = await db.from('leads').select('id, data_fechamento').eq('id', leadId).maybeSingle()
    if (e0) falha(e0, 'leads')
    if (!lead) throw new Error('Lead não encontrado')
    const r = await cadastrarCliente(db, corretora, campos)
    const patch: Record<string, unknown> = {
      status: 'Ganho', data_fechamento: (lead as Row).data_fechamento ?? hojeIso(), cliente_id: r.clienteId,
      motivo_perda: null, updated_at: new Date().toISOString(),
    }
    if (campos.responsavel?.trim()) patch.responsavel = campos.responsavel.trim()
    const { error } = await db.from('leads').update(patch).eq('id', leadId)
    if (error) falha(error, 'leads')
    revalidarCorretora(corretora)
    revalidatePath('/leads', 'layout')
    revalidatePath('/funil')
    return { ...r, corretora }
  })
}

// Lead perdido: fecha hoje com o motivo
export async function marcarLeadPerdido(leadId: string, motivo: string | null) {
  return tentar(async () => {
    const { db } = await equipeDoLead(leadId)
    const { data: lead, error: e0 } = await db.from('leads').select('id, data_fechamento').eq('id', leadId).maybeSingle()
    if (e0) falha(e0, 'leads')
    if (!lead) throw new Error('Lead não encontrado')
    const { error } = await db.from('leads').update({
      status: 'Perdido', data_fechamento: (lead as Row).data_fechamento ?? hojeIso(), motivo_perda: motivo?.trim() || null, updated_at: new Date().toISOString(),
    }).eq('id', leadId)
    if (error) falha(error, 'leads')
    revalidatePath('/leads', 'layout')
    revalidatePath('/funil')
    return { ok: true }
  })
}

// Remove o cliente da corretora (só onde a lista é nossa, ex.: BTG): ficha, contas, tarifas e o
// vínculo dos lotes, que ficam como "não cadastrados". Se ele não existir em outra corretora,
// o cadastro básico também sai (leads ligados a ele ficam sem vínculo).
export async function excluirClienteDaCorretora(corretoraIn: string, clienteId: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    if (!temListaPropria(corretora)) throw new Error(`Na ${CORRETORA_LABEL[corretora]} o cadastro vem do export da corretora e não pode ser excluído à mão`)
    if (!/^[0-9a-f-]{36}$/i.test(clienteId)) throw new Error('Cliente inválido')
    const passo = async (p: PromiseLike<{ error: { message: string } | null }>, contexto: string) => {
      const { error } = await p
      if (error) falha(error, contexto)
    }
    await passo(db.from('lotes').update({ cliente_id: null, conta_id: null }).eq('corretora', corretora).eq('cliente_id', clienteId), 'lotes')
    await passo(db.from('contas').delete().eq('corretora', corretora).eq('cliente_id', clienteId), 'contas')
    await passo(db.from('tarifas_cliente').delete().eq('corretora', corretora).eq('cliente_id', clienteId), 'tarifas_cliente')
    await passo(db.from('cliente_corretora').delete().eq('corretora', corretora).eq('cliente_id', clienteId), 'cliente_corretora')
    // os dias de bloqueio do grupo de corretagem saem junto (S74; sem ela a tabela não existe)
    const { error: eBloqueio } = await db.from('corretagem_bloqueios').delete().eq('corretora', corretora).eq('cliente_id', clienteId)
    if (eBloqueio && !relacaoAusente(eBloqueio)) falha(eBloqueio, 'corretagem_bloqueios')

    // Ainda existe em outra corretora, ou tem consórcio ou seguro (S65: são do cliente, não da corretora, e
    // sairiam junto com o cadastro)? Senão, sai do cadastro básico também
    const [c1, c2, c3, c4, c5] = await Promise.all([
      db.from('contas').select('id', { count: 'exact', head: true }).eq('cliente_id', clienteId),
      db.from('cliente_corretora').select('cliente_id', { count: 'exact', head: true }).eq('cliente_id', clienteId),
      db.from('lotes').select('id', { count: 'exact', head: true }).eq('cliente_id', clienteId),
      db.from('cliente_consorcios').select('id', { count: 'exact', head: true }).eq('cliente_id', clienteId),
      db.from('cliente_seguros').select('id', { count: 'exact', head: true }).eq('cliente_id', clienteId),
    ])
    // sem a S65 as duas tabelas não existem: contam zero; qualquer outro erro para antes de apagar
    for (const [r, tabela] of [[c4, 'cliente_consorcios'], [c5, 'cliente_seguros']] as const) if (r.error && !relacaoAusente(r.error)) falha(r.error, tabela)
    const emOutras = (c1.count ?? 0) + (c2.count ?? 0) + (c3.count ?? 0) + (c4.error ? 0 : c4.count ?? 0) + (c5.error ? 0 : c5.count ?? 0)
    if (emOutras === 0) await passo(db.from('clientes').delete().eq('id', clienteId), 'clientes')

    await recalcular(db, corretora)
    revalidarCorretora(corretora)
    return { cadastroRemovido: emOutras === 0 }
  })
}

// Outro cadastro que já usa este CPF/CNPJ (a constraint clientes_documento_key impede repetir)
async function clienteComDocumento(db: Admin, documento: string, exceto: string): Promise<ClienteDuplicado | null> {
  const { data } = await db.from('clientes').select('id, nome').eq('documento', documento).neq('id', exceto).limit(1).maybeSingle()
  if (!data) return null
  const { data: vc } = await db.from('v_cliente_corretora').select('corretora').eq('cliente_id', data.id).order('corretora').limit(1).maybeSingle()
  return { id: String(data.id), nome: String(data.nome ?? ''), corretora: vc ? String(vc.corretora) : null }
}

export type ResultadoCadastro = Resultado<undefined> | { ok: false; erro: string; duplicado: ClienteDuplicado }

export async function salvarCadastroCliente(clienteId: string, campos: { nome: string; documento: string | null; telefone: string | null; email: string | null }): Promise<ResultadoCadastro> {
  const achado: { duplicado: ClienteDuplicado | null } = { duplicado: null }
  const r = await tentar(async () => {
    const { db } = await somenteAdmin()
    const nome = campos.nome.trim()
    if (!nome) throw new Error('Informe o nome')
    const documento = campos.documento ? campos.documento.replace(/\D/g, '') || null : null
    const telefone = campos.telefone?.trim() || null
    if (documento) {
      achado.duplicado = await clienteComDocumento(db, documento, clienteId)
      if (achado.duplicado) throw new Error(`Já existe outro cadastro com esse CPF/CNPJ: ${achado.duplicado.nome}. Unifique os dois cadastros ou corrija o documento.`)
    }
    const { error } = await db.from('clientes').update({
      nome, nome_norm: normTexto(nome), documento, telefone, telefone_digits: telefone ? telefone.replace(/\D/g, '') || null : null,
      email: campos.email?.trim().toLowerCase() || null, updated_at: new Date().toISOString(),
    }).eq('id', clienteId)
    if (error) {
      if (error.code === '23505') throw new Error('Já existe outro cadastro com esse CPF/CNPJ. Unifique os dois cadastros ou corrija o documento.')
      falha(error, 'clientes')
    }
    for (const c of ['GENIAL', 'XP', 'BTG'] as Corretora[]) revalidarCorretora(c)
    return undefined
  })
  return !r.ok && achado.duplicado ? { ok: false, erro: r.erro, duplicado: achado.duplicado } : r
}

// Contas do cliente na corretora, mantidas à mão na ficha (além das que os lotes e as listas criam):
// inclui as novas (ou liga as que já existiam sem dono), tira as que saíram da lista (os lotes
// delas voltam a "não cadastrados") e refaz conta principal, vínculos e tarifas dos lotes.
export async function salvarContasCliente(corretoraIn: string, clienteId: string, contas: string[]) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await equipe()
    const desejadas = [...new Set(contas.map(c => c.replace(/\D/g, '')).filter(Boolean))]
    if (desejadas.length > 10) throw new Error('No máximo 10 contas por cliente')
    const passo = async (p: PromiseLike<{ error: { message: string } | null }>, contexto: string) => {
      const { error } = await p
      if (error) falha(error, contexto)
    }
    const { data: atuaisRes, error: e1 } = await db.from('contas').select('id, conta, conta_digito').eq('corretora', corretora).eq('cliente_id', clienteId)
    if (e1) falha(e1, 'contas')
    const atuais = (atuaisRes ?? []) as { id: string; conta: string; conta_digito: string | null }[]
    const novas = desejadas.filter(n => !atuais.some(a => a.conta === n || a.conta_digito === n))
    const removidas = atuais.filter(a => !desejadas.includes(a.conta) && !(a.conta_digito && desejadas.includes(a.conta_digito)))
    if (!novas.length && !removidas.length) return { adicionadas: 0, removidas: 0 }
    // conta nova herda o assessor informado à mão ou o responsável (lista própria)
    const { data: m } = await db.from('cliente_corretora').select('assessor, responsavel').eq('cliente_id', clienteId).eq('corretora', corretora).maybeSingle()
    const mm = (m ?? {}) as Row
    const assessor = (mm.assessor ?? mm.responsavel ?? null) as string | null
    for (const n of novas) {
      const { data: ex } = await db.from('contas').select('id, cliente_id, clientes(nome)').eq('corretora', corretora).or(`conta.eq.${n},conta_digito.eq.${n}`).limit(1).maybeSingle()
      const e = ex as Row | null
      if (e && e.cliente_id && e.cliente_id !== clienteId) {
        const dono = ((e.clientes as Row | null)?.nome as string | undefined) ?? 'outro cliente'
        throw new Error(`A conta ${n} já pertence a ${dono}`)
      }
      if (e) await passo(db.from('contas').update({ cliente_id: clienteId, updated_at: new Date().toISOString() }).eq('id', e.id), 'contas')
      else await passo(db.from('contas').insert({ corretora, cliente_id: clienteId, conta: n, assessor_nome: assessor, assessor_norm: assessor ? normTexto(assessor) : null }), 'contas')
    }
    for (const a of removidas) {
      await passo(db.from('lotes').update({ cliente_id: null, conta_id: null }).eq('conta_id', a.id), 'lotes')
      await passo(db.from('contas').delete().eq('id', a.id), 'contas')
    }
    for (const [fn, args] of [
      ['marcar_contas_principais', { p_corretora: corretora }],
      ['vincular_lotes', { p_corretora: corretora, p_importacao_id: null }],
      ['recalcular_lotes', { p_corretora: corretora, p_importacao_id: null }],
    ] as [string, Record<string, unknown>][]) {
      const { error } = await db.rpc(fn, args)
      if (error) falha(error, fn)
    }
    revalidarCorretora(corretora)
    return { adicionadas: novas.length, removidas: removidas.length }
  })
}

// As marcas de "não conta" de um cliente (S75, Comissões › Extrato), as que valem e as desfeitas; null = sem a S75
async function marcasNaoContaDe(db: Admin, clienteId: string): Promise<Row[] | null> {
  const { data, error } = await db.from('comissao_nao_conta')
    .select('pessoa, motivo, desde, marcado_em, marcado_por, marcado_por_nome, desfeito_em, desfeito_por, desfeito_por_nome, created_at')
    .eq('cliente_id', clienteId)
  if (error) {
    if (relacaoAusente(error)) return null
    falha(error, 'comissao_nao_conta')
  }
  return (data ?? []) as Row[]
}

// Junta dois cadastros da mesma pessoa (CPF/CNPJ repetido): mantém `manterId` e passa para ele
// contas, lotes, leads, campos por corretora e tarifas do outro cadastro, que é apagado (S29).
// S75: a S29 apaga o cadastro e, com ele, as marcas de "não conta": as dos dois são lidas antes e as do que sai passam
// para o que fica pela regra de unificarMarcas.ts. Depois da unificação só falta gravar (primeiro o recuo do mês, depois
// as cópias, que dependem dele): se isso falhar, a unificação vale e `falha` diz quem marcar e de que mês.
export async function unificarClientes(manterId: string, removerId: string) {
  return tentar(async () => {
    const { db, profile } = await somenteAdmin()
    if (!manterId || !removerId || manterId === removerId) throw new Error('Escolha dois cadastros diferentes')
    const [marcas, doQueFica] = await Promise.all([marcasNaoContaDe(db, removerId), marcasNaoContaDe(db, manterId)])
    const entradas = marcas?.length || doQueFica?.length ? await entradasNoModelo(db) : new Map<string, string>()
    const agora = new Date().toISOString()
    const plano = planoDasMarcas(manterId, marcas ?? [], doQueFica ?? [], { id: profile.user_id, nome: profile.nome }, agora, entradas)
    const { data, error } = await db.rpc('unificar_clientes', { p_manter: manterId, p_remover: removerId })
    if (error) {
      if (funcaoAusente(error)) throw new Error('Rode o script S29 no Supabase para liberar a unificação de cadastros')
      falha(error, 'unificar_clientes')
    }
    for (const c of ['GENIAL', 'XP', 'BTG'] as Corretora[]) revalidarCorretora(c)
    revalidatePath('/leads', 'layout'); revalidatePath('/funil')
    // a marca do que fica recebe a do que sai, mais antiga (mês, motivo e quem marcou), num update só
    const falhasRecuo = new Map<string, string>()
    for (const r of plano.recuos) {
      const { error: e } = await db.from('comissao_nao_conta').update({ ...r.dados, updated_at: agora })
        .eq('cliente_id', manterId).eq('pessoa', r.pessoa).is('desfeito_em', null)
      revalidatePath('/comissoes')
      if (e) falhasRecuo.set(r.pessoa, e.message)
    }
    let erroCopia: string | null = null
    const copias = copiasParaGravar(plano, falhasRecuo)
    if (copias.length) {
      const { error: e } = await db.from('comissao_nao_conta').insert(copias)
      revalidatePath('/comissoes')
      if (e) erroCopia = e.message
    }
    const { avisos, falhas } = avisosDasMarcas(plano, erroCopia, falhasRecuo)
    const j = (data ?? {}) as Row
    const naoConta = quemSegueSemContar(plano, erroCopia == null)
    return {
      contas: num(j.contas), lotes: num(j.lotes), leads: num(j.leads), naoConta,
      aviso: avisos.length ? avisos.join(' ') : null, falha: falhas.length ? falhas.join(' ') : null,
    }
  })
}

export async function salvarTarifa(corretoraIn: string, clienteId: string, tarifa: { id?: string | null; vigencia: string; corretagem: number; observacao: string | null }) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tarifa.vigencia)) throw new Error('Vigência inválida')
    if (!Number.isFinite(tarifa.corretagem) || tarifa.corretagem < 0) throw new Error('Corretagem inválida')
    const registro = { corretora, cliente_id: clienteId, vigencia: tarifa.vigencia, corretagem: tarifa.corretagem, observacao: tarifa.observacao?.trim() || null }
    const { error } = tarifa.id
      ? await db.from('tarifas_cliente').update(registro).eq('id', tarifa.id)
      : await db.from('tarifas_cliente').upsert(registro, { onConflict: 'corretora,cliente_id,vigencia' })
    if (error) falha(error, 'tarifas_cliente')
    await recalcular(db, corretora)
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

export async function excluirTarifa(corretoraIn: string, tarifaId: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const { error } = await db.from('tarifas_cliente').delete().eq('id', tarifaId).eq('corretora', corretora)
    if (error) falha(error, 'tarifas_cliente')
    await recalcular(db, corretora)
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

// Liga uma conta de lotes não cadastrada a um cliente existente (cria a conta no cadastro)
export async function vincularContaNaoCadastrada(corretoraIn: string, conta: string, clienteId: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const { data: l } = await db.from('lotes').select('assessor_nome, assessor_norm, id_assessor, filial, id_cliente').eq('corretora', corretora).eq('conta', conta).limit(1).maybeSingle()
    const lote = (l as Row | null) ?? {}
    const { error } = await db.from('contas').upsert({
      corretora, conta, cliente_id: clienteId, assessor_nome: lote.assessor_nome ?? null, assessor_norm: lote.assessor_norm ?? null,
      id_assessor: lote.id_assessor ?? null, filial: lote.filial ?? null, id_cliente: lote.id_cliente ?? null, updated_at: new Date().toISOString(),
    }, { onConflict: 'corretora,conta' })
    if (error) falha(error, 'contas')
    for (const fn of ['marcar_contas_principais', 'vincular_lotes', 'recalcular_lotes'] as const) {
      const args: Record<string, unknown> = fn === 'marcar_contas_principais' ? { p_corretora: corretora } : { p_corretora: corretora, p_importacao_id: null }
      const { error: e } = await db.rpc(fn, args)
      if (e) falha(e, fn)
    }
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

// ── Leads ──────────────────────────────────────────────────────────────────
function leadRegistro(c: LeadCampos) {
  const limpo = (v: string | null | undefined) => (v && v.trim() !== '' ? v.trim() : null)
  const whatsapp = limpo(c.whatsapp), cpf = limpo(c.cpf)
  return {
    nome: c.nome.trim(), whatsapp, whatsapp_digits: whatsapp ? whatsapp.replace(/\D/g, '') || null : null,
    cpf, cpf_digits: cpf ? cpf.replace(/\D/g, '') || null : null, email: limpo(c.email)?.toLowerCase() ?? null,
    ja_opera: limpo(c.ja_opera), corretora: limpo(c.corretora), origem: limpo(c.origem), responsavel: limpo(c.responsavel),
    status: limpo(c.status) ?? 'Novo', ultimo_contato: limpo(c.ultimo_contato), data_fechamento: limpo(c.data_fechamento),
    motivo_perda: limpo(c.motivo_perda), observacoes: limpo(c.observacoes), updated_at: new Date().toISOString(),
  }
}

// A mesma pessoa já cadastrada como lead? CPF igual, ou WhatsApp igual (8 últimos dígitos) com o mesmo nome
// e CPF compatível. Mesma regra da S44 (importação e unificação).
async function leadDaMesmaPessoa(db: Db, cpfDigits: string | null, whatsappDigits: string | null, nome: string, ignorarId: string | null) {
  if (cpfDigits && cpfDigits.length >= 11) {
    const { data } = await db.from('leads').select('id, nome, data_hora').eq('cpf_digits', cpfDigits).order('data_hora').limit(5)
    const l = ((data ?? []) as Row[]).find(r => String(r.id) !== ignorarId)
    if (l) return { nome: String(l.nome), data_hora: String(l.data_hora), por: 'CPF' }
  }
  if (whatsappDigits && whatsappDigits.length >= 10) {
    const { data } = await db.from('leads').select('id, nome, data_hora, cpf_digits').like('whatsapp_digits', `%${whatsappDigits.slice(-8)}`).order('data_hora').limit(20)
    const l = ((data ?? []) as Row[]).find(r => String(r.id) !== ignorarId && mesmaPessoa(nome, String(r.nome ?? ''))
      && (!r.cpf_digits || !cpfDigits || String(r.cpf_digits) === cpfDigits))
    if (l) return { nome: String(l.nome), data_hora: String(l.data_hora), por: 'WhatsApp' }
  }
  return null
}

export async function salvarLead(leadId: string | null, campos: LeadCampos) {
  return tentar(async () => {
    const { db, profile, restrito } = leadId ? await equipeDoLead(leadId) : await equipeLeads()
    if (!campos.nome.trim()) throw new Error('Informe o nome do lead')
    const registro = leadRegistro(campos)
    // Atendente: o lead é sempre dele (não repassa para outra pessoa nem cria em nome de outra)
    if (restrito) registro.responsavel = await responsavelDoUsuario(db, profile.nome)
    // Ganho só pelo troféu da lista (cadastra o cliente e liga ao lead), a não ser que o cliente já exista
    if (registro.status === 'Ganho') {
      let ligado = false
      if (leadId) {
        const { data } = await db.from('leads').select('cliente_id').eq('id', leadId).maybeSingle()
        ligado = !!(data as Row | null)?.cliente_id
      }
      if (!ligado && registro.cpf_digits) {
        const { data } = await db.from('clientes').select('id').eq('documento', registro.cpf_digits).limit(1)
        ligado = ((data ?? []) as Row[]).length > 0
      }
      if (!ligado) throw new Error('Para marcar Ganho use o troféu na lista: ele cadastra o cliente e liga ao lead. Salve com outro status.')
    }
    if (leadId) {
      const { error } = await db.from('leads').update(registro).eq('id', leadId)
      if (error) falha(error, 'leads')
    } else {
      const igual = await leadDaMesmaPessoa(db, registro.cpf_digits, registro.whatsapp_digits, registro.nome, null)
      if (igual) {
        const quando = new Date(igual.data_hora).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
        throw new Error(`Já existe o lead "${igual.nome}" (recebido em ${quando}) com esse ${igual.por}. Edite o existente em vez de criar outro.`)
      }
      const { error } = await db.from('leads').insert({ ...registro, criado_por: profile.user_id, ultima_entrada: new Date().toISOString() })
      if (error && /ultima_entrada/i.test(error.message)) {
        // antes da S44 a coluna não existe
        const { error: e2 } = await db.from('leads').insert({ ...registro, criado_por: profile.user_id })
        if (e2) falha(e2, 'leads')
      } else if (error) falha(error, 'leads')
    }
    const { error: e2 } = await db.rpc('vincular_leads')
    if (e2) falha(e2, 'vincular_leads')
    revalidatePath('/leads', 'layout')
    revalidatePath('/funil')
    return { ok: true }
  })
}

export async function excluirLead(leadId: string) {
  return tentar(async () => {
    const { db } = await somenteAdmin()
    const { error } = await db.from('leads').delete().eq('id', leadId)
    if (error) falha(error, 'leads')
    revalidatePath('/leads', 'layout')
    revalidatePath('/funil')
    return { ok: true }
  })
}

// Registra um contato com o lead (telefone da lista: hoje; histórico da ficha: data e nota).
// Entra no histórico (lead_contatos) e atualiza o último contato; devolve quantos contatos o lead tem.
// Antes da S47 (função ausente) só grava a data do último contato.
export async function registrarContatoLead(leadId: string, status?: string, data?: string | null, nota?: string | null) {
  return tentar(async () => {
    const { db, profile } = await equipeDoLead(leadId)
    const hoje = hojeIso()
    const dia = data && ehIso(data) ? data : hoje
    if (dia > hoje) throw new Error('A data do contato não pode ser futura')
    const { data: n, error } = await db.rpc('registrar_contato_lead', {
      p_lead_id: leadId, p_data: dia, p_nota: nota?.trim() || null, p_status: status ?? null, p_criado_por: profile.user_id, p_criado_por_nome: profile.nome,
    })
    if (error) {
      if (!funcaoAusente(error)) falha(error, 'registrar_contato_lead')
      const patch: Record<string, unknown> = { ultimo_contato: dia, updated_at: new Date().toISOString() }
      if (status) patch.status = status
      const { error: e2 } = await db.from('leads').update(patch).eq('id', leadId)
      if (e2) falha(e2, 'leads')
    }
    revalidatePath('/leads', 'layout')
    revalidatePath('/funil')
    return { contatos: error ? null : num(n) }
  })
}

// Histórico de contatos de um lead (ficha)
export async function listarContatosLead(leadId: string) {
  return tentar(async () => { await equipeDoLead(leadId); return leadContatos(leadId) })
}

// Apaga um contato registrado por engano; o último contato do lead volta a ser o mais recente que sobrou
export async function excluirContatoLead(id: string) {
  return tentar(async () => {
    const { db, restrito } = await equipeLeads()
    if (restrito) {   // atendente só apaga contato de lead que é dele
      const { data: c } = await db.from('lead_contatos').select('lead_id').eq('id', id).maybeSingle()
      if (!c) throw new Error('Contato não encontrado')
      await equipeDoLead(String((c as Row).lead_id))
    }
    const { data: n, error } = await db.rpc('excluir_contato_lead', { p_id: id })
    if (error) falha(error, 'excluir_contato_lead')
    revalidatePath('/leads', 'layout')
    revalidatePath('/funil')
    return { contatos: num(n) }
  })
}

// ── Campanha de ativação (S52) ─────────────────────────────────────────────
const semS52 = (e: { code?: string; message: string } | null) =>
  !!e && (funcaoAusente(e) || /cliente_contatos|ativador/i.test(e.message))
const SEM_S52 = 'Campanha de ativação ainda não ativada no banco: rode a S52 no Supabase'

// Marca o atendente da campanha nas contas escolhidas (lista de Clientes, em lote); vazio tira da campanha.
// Não mexe no responsável nem na comissão. Devolve quantas contas mudaram.
export async function atribuirAtivador(corretoraIn: string, clienteIds: string[], ativador: string | null) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await equipe()
    const ids = [...new Set(clienteIds.filter(id => /^[0-9a-f-]{36}$/i.test(id)))]
    if (ids.length === 0) throw new Error('Selecione pelo menos um cliente')
    if (ids.length > 5000) throw new Error('Selecione até 5.000 clientes por vez')
    const nome = ativador?.trim() || null
    const { data: n, error } = await db.rpc('atribuir_ativador', { p_corretora: corretora, p_cliente_ids: ids, p_ativador: nome })
    if (error) { if (semS52(error)) throw new Error(SEM_S52); falha(error, 'atribuir_ativador') }
    revalidarCorretora(corretora)
    revalidatePath('/funil')
    return { contas: num(n) }
  })
}

// Registra um contato com o cliente (ficha: data e nota). Devolve quantos contatos a conta tem nesta corretora.
export async function registrarContatoCliente(corretoraIn: string, clienteId: string, data?: string | null, nota?: string | null) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db, profile } = await equipe()
    const hoje = hojeIso()
    const dia = data && ehIso(data) ? data : hoje
    if (dia > hoje) throw new Error('A data do contato não pode ser futura')
    const { data: n, error } = await db.rpc('registrar_contato_cliente', {
      p_cliente_id: clienteId, p_corretora: corretora, p_data: dia, p_nota: nota?.trim() || null, p_criado_por: profile.user_id, p_criado_por_nome: profile.nome,
    })
    if (error) { if (semS52(error)) throw new Error(SEM_S52); falha(error, 'registrar_contato_cliente') }
    revalidarCorretora(corretora)
    revalidatePath('/funil')
    return { contatos: num(n) }
  })
}

// Histórico de contatos de um cliente na corretora (ficha)
export async function listarContatosCliente(corretoraIn: string, clienteId: string) {
  return tentar(async () => clienteContatos(await corretoraValida(corretoraIn), clienteId))
}

// Apaga um contato registrado por engano
export async function excluirContatoCliente(corretoraIn: string, id: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await equipe()
    const { data: n, error } = await db.rpc('excluir_contato_cliente', { p_id: id })
    if (error) { if (semS52(error)) throw new Error(SEM_S52); falha(error, 'excluir_contato_cliente') }
    revalidarCorretora(corretora)
    revalidatePath('/funil')
    return { contatos: num(n) }
  })
}

// ── Parâmetros ─────────────────────────────────────────────────────────────
// Valida e normaliza o valor de cada parâmetro (nomes da aba Premissas e da economia do BTG)
function validarParametro(chave: string, valor: string): string {
  const v = valor.trim()
  const numero = () => {
    const n = numeroParam(v)
    if (n == null || n < 0) throw new Error('Informe um número')
    return String(n)
  }
  switch (chave) {
    case 'zeragem_padrao': case 'meses_inativo': case 'dias_alerta_lead': case 'imposto_pct': case 'delta_pct':
    case 'impostos_embutidos_pct': case 'imposto_btg_pct': case 'tarifa_acoes_daytrade':
    case 'risco_dias_parado': case 'risco_queda_pct': case 'risco_minimo_lotes': case 'nivel_alto_lotes': case 'nivel_medio_lotes':
      return numero()
    case 'receita_desde_migracao': case 'lotes_apenas_futuros': {
      const s = v.toUpperCase()
      if (s !== 'SIM' && s !== 'NAO' && s !== 'NÃO') throw new Error('Informe SIM ou NAO')
      return s === 'NÃO' ? 'NAO' : s
    }
    case 'atp_base': {
      const b = v.toLowerCase()
      if (!['receita', 'bruta', 'liquida', 'comissao'].includes(b)) throw new Error('Base: receita, bruta, liquida ou comissao')
      return b
    }
    case 'modo_zeragem':
      if (!v) throw new Error('Informe o texto que marca a zeragem')
      return v.toUpperCase()
    case 'modo_daytrade':
      return v.toUpperCase()
    case 'modelo_incentivo': {
      const m = v.toUpperCase()
      if (m !== 'PONTOS' && m !== 'ATP') throw new Error('Modelo: PONTOS ou ATP')
      return m
    }
    case 'repasse_faixas':
      if (v && lerFaixas(v).length === 0) throw new Error('Faixas no formato "a partir de:%; …", ex.: 0:75;100000:80;250000:85')
      return v
    case 'repasse_pct_mes': {
      // percentual que o BTG pagou em cada mês fechado; grava na forma canônica, em ordem de mês
      const meses = lerPctMes(v)
      if (v && Object.keys(meses).length === 0) throw new Error('Meses no formato "AAAA-MM:%; …", ex.: 2026-09:75;2026-10:80')
      return Object.entries(meses).sort(([a], [b]) => a.localeCompare(b)).map(([m, p]) => `${m}:${p}`).join(';')
    }
    case 'repasse_parceiros':
      if (v && lerParceirosRepasse(v).length === 0) throw new Error('Parceiros no formato "nome:% do parceiro:% do escritório; …", ex.: Atual Capital:50:70')
      return v
    case 'zeragem_faixas':
      // mesmo formato "a partir de:valor; …" das faixas de repasse (contratos operados no mês:R$ por contrato zerado)
      if (v && lerFaixas(v).length === 0) throw new Error('Faixas no formato "contratos no mês:R$; …", ex.: 1:24,50;20:23,25;500:22;1000:20,75;5000:19,50')
      return v
    case 'zeragem_faixas_desde': {
      if (!v) return ''
      const d = dataBR(v)
      if (!d) throw new Error('Data no formato dd/mm/aaaa (ou deixe vazio para todo o histórico)')
      return d
    }
    case 'participacoes':
      if (v && lerParticipacoes(v).length === 0) throw new Error('Participações no formato "nome:%; …", ex.: Lucas:50;Artur:50')
      return v
    case 'atp_assinatura': {
      if (!v) return ''
      const d = dataBR(v)
      if (!d) throw new Error('Data no formato dd/mm/aaaa')
      return d
    }
    case 'atp_metas':
      if (v && lerMetas(v).length === 0) throw new Error('Metas no formato "prazo em meses:comissão:prêmio[:observação]; …"')
      return v
    default:
      throw new Error('Parâmetro desconhecido')
  }
}

export async function salvarParametro(corretoraIn: string, chave: string, valor: string) {
  return tentar(async () => {
    const corretora = corretoraIn === 'GERAL' ? 'GERAL' : await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const v = validarParametro(chave, valor)
    // níveis: os dois limites maiores que zero e o médio abaixo do alto
    if (chave === 'nivel_alto_lotes' || chave === 'nivel_medio_lotes') {
      const n = Number(v)
      if (!(n > 0)) throw new Error('Informe uma média de lotes maior que zero')
      const outra = chave === 'nivel_alto_lotes' ? 'nivel_medio_lotes' : 'nivel_alto_lotes'
      const { data } = await db.from('parametros').select('valor').eq('corretora', corretora).eq('chave', outra).maybeSingle()
      const valorOutra = Number((data as Row | null)?.valor ?? (outra === 'nivel_alto_lotes' ? NIVEL_ALTO_PADRAO : NIVEL_MEDIO_PADRAO))
      const [alto, medio] = chave === 'nivel_alto_lotes' ? [n, valorOutra] : [valorOutra, n]
      if (Number.isFinite(alto) && Number.isFinite(medio) && medio >= alto) throw new Error(`O nível médio (${medio}) precisa ficar abaixo do nível alto (${alto})`)
    }
    const { error } = await db.from('parametros').upsert({ corretora, chave, valor: v, updated_at: new Date().toISOString() }, { onConflict: 'corretora,chave' })
    if (error) falha(error, 'parametros')
    // os parâmetros de risco e de nível só mudam a leitura (clientes_lista), não os lotes: sem recálculo
    if (corretora !== 'GERAL') { if (!chave.startsWith('risco_') && !chave.startsWith('nivel_')) await recalcular(db, corretora); revalidarCorretora(corretora) }
    else { revalidatePath('/leads', 'layout'); revalidatePath('/funil') }
    return { ok: true }
  })
}

export async function salvarAssessor(corretoraIn: string, a: { id?: string | null; nome: string; id_assessor: string | null; corretagem: number; tipo_zeragem: 'PADRAO' | 'FIXA'; zeragem_fixa: number; responsavel: string | null; parceiro?: string | null; ativo: boolean }) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const nome = a.nome.trim()
    if (!nome) throw new Error('Informe o nome do assessor')
    if (!Number.isFinite(a.corretagem) || a.corretagem < 0) throw new Error('Corretagem inválida')
    const registro = {
      corretora, nome, nome_norm: normTexto(nome), id_assessor: a.id_assessor?.trim() || null, corretagem: a.corretagem,
      tipo_zeragem: a.tipo_zeragem, zeragem_fixa: a.tipo_zeragem === 'FIXA' ? a.zeragem_fixa : 0, responsavel: a.responsavel?.trim() || null,
      ativo: a.ativo, updated_at: new Date().toISOString(),
      ...(a.parceiro !== undefined ? { parceiro: a.parceiro?.trim() || null } : {}),
    }
    const gravar = (reg: Record<string, unknown>) => (a.id
      ? db.from('assessores').update(reg).eq('id', a.id)
      : db.from('assessores').upsert(reg, { onConflict: 'corretora,nome_norm' }))
    let { error } = await gravar(registro)
    // antes da S40 a coluna parceiro não existe: grava o resto mesmo assim
    if (error && 'parceiro' in registro && /parceiro/i.test(error.message)) {
      const sem: Record<string, unknown> = { ...registro }
      delete sem.parceiro
      ;({ error } = await gravar(sem))
    }
    if (error) falha(error, 'assessores')
    await recalcular(db, corretora)
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

export async function excluirAssessor(corretoraIn: string, id: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const { error } = await db.from('assessores').delete().eq('id', id).eq('corretora', corretora)
    if (error) falha(error, 'assessores')
    await recalcular(db, corretora)
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

export async function salvarStatusConta(corretoraIn: string, situacao: string, status: 'Migrado' | 'Em processamento' | 'Recusou') {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const s = situacao.trim().toUpperCase()
    if (!s) throw new Error('Informe a situação')
    const { error } = await db.from('status_conta_mapa').upsert({ corretora, situacao: s, status }, { onConflict: 'corretora,situacao' })
    if (error) falha(error, 'status_conta_mapa')
    const { error: e2 } = await db.rpc('marcar_contas_principais', { p_corretora: corretora })
    if (e2) falha(e2, 'marcar_contas_principais')
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

export async function excluirStatusConta(corretoraIn: string, situacao: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const { error } = await db.from('status_conta_mapa').delete().eq('corretora', corretora).eq('situacao', situacao)
    if (error) falha(error, 'status_conta_mapa')
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

export async function salvarMultiplicador(corretoraIn: string, produto: string, pontos: number) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const p = produto.trim().toUpperCase()
    if (!p) throw new Error('Informe o produto')
    if (!Number.isFinite(pontos) || pontos < 0) throw new Error('Pontos inválidos')
    const { error } = await db.from('multiplicadores').upsert({ corretora, produto: p, pontos }, { onConflict: 'corretora,produto' })
    if (error) falha(error, 'multiplicadores')
    await recalcular(db, corretora)
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

export async function excluirMultiplicador(corretoraIn: string, produto: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const { error } = await db.from('multiplicadores').delete().eq('corretora', corretora).eq('produto', produto)
    if (error) falha(error, 'multiplicadores')
    await recalcular(db, corretora)
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

export async function salvarFaixa(corretoraIn: string, pontosMin: number, valor: number, pontosMinAnterior?: number | null) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    if (!Number.isFinite(pontosMin) || pontosMin < 0 || !Number.isFinite(valor) || valor < 0) throw new Error('Valores inválidos')
    if (pontosMinAnterior != null && pontosMinAnterior !== pontosMin) {
      await db.from('faixas_incentivo').delete().eq('corretora', corretora).eq('pontos_min', pontosMinAnterior)
    }
    const { error } = await db.from('faixas_incentivo').upsert({ corretora, pontos_min: pontosMin, valor }, { onConflict: 'corretora,pontos_min' })
    if (error) falha(error, 'faixas_incentivo')
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

export async function excluirFaixa(corretoraIn: string, pontosMin: number) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const { error } = await db.from('faixas_incentivo').delete().eq('corretora', corretora).eq('pontos_min', pontosMin)
    if (error) falha(error, 'faixas_incentivo')
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

export async function salvarConsolidado(corretoraIn: string, nome: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const n = nome.trim()
    if (!n) throw new Error('Informe o nome')
    const { error } = await db.from('consolidados').upsert({ corretora, nome: n, nome_norm: normTexto(n) }, { onConflict: 'corretora,nome_norm' })
    if (error) falha(error, 'consolidados')
    await recalcular(db, corretora)
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

export async function excluirConsolidado(corretoraIn: string, nome: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const { error } = await db.from('consolidados').delete().eq('corretora', corretora).eq('nome_norm', normTexto(nome))
    if (error) falha(error, 'consolidados')
    await recalcular(db, corretora)
    revalidarCorretora(corretora)
    return { ok: true }
  })
}

export async function salvarStatusLead(status: string, tipo: 'Aberto' | 'Fechado', ordem: number) {
  return tentar(async () => {
    const { db } = await somenteAdmin()
    const s = status.trim()
    if (!s) throw new Error('Informe o status')
    const { error } = await db.from('status_lead').upsert({ status: s, tipo, ordem }, { onConflict: 'status' })
    if (error) falha(error, 'status_lead')
    revalidatePath('/leads', 'layout'); revalidatePath('/funil')
    return { ok: true }
  })
}

export async function excluirStatusLead(status: string) {
  return tentar(async () => {
    const { db } = await somenteAdmin()
    if (['Novo', 'Ganho', 'Perdido'].includes(status)) throw new Error('Esse status é fixo do funil')
    const { error } = await db.from('status_lead').delete().eq('status', status)
    if (error) falha(error, 'status_lead')
    revalidatePath('/leads', 'layout'); revalidatePath('/funil')
    return { ok: true }
  })
}

export async function salvarResponsavel(r: { nome: string; atende_clientes: boolean; atende_leads: boolean; ativo: boolean; comissionado?: boolean }) {
  return tentar(async () => {
    const { db } = await somenteAdmin()
    const nome = r.nome.trim()
    if (!nome) throw new Error('Informe o nome')
    const registro: Record<string, unknown> = { nome, atende_clientes: r.atende_clientes, atende_leads: r.atende_leads, ativo: r.ativo }
    if (r.comissionado !== undefined) registro.comissionado = r.comissionado
    let { error } = await db.from('responsaveis').upsert(registro, { onConflict: 'nome' })
    // antes da S39 a coluna comissionado não existe
    if (error && 'comissionado' in registro && /comissionado/i.test(error.message)) {
      delete registro.comissionado
      ;({ error } = await db.from('responsaveis').upsert(registro, { onConflict: 'nome' }))
    }
    if (error) falha(error, 'responsaveis')
    revalidatePath('/', 'layout')
    return { ok: true }
  })
}

export async function excluirResponsavel(nome: string) {
  return tentar(async () => {
    const { db } = await somenteAdmin()
    const { error } = await db.from('responsaveis').delete().eq('nome', nome)
    if (error) falha(error, 'responsaveis')
    revalidatePath('/', 'layout')
    return { ok: true }
  })
}

// Recalcula tudo da corretora (botão de manutenção)
export async function recalcularTudo(corretoraIn: string) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    const passos: [string, Record<string, unknown>][] = [
      ['marcar_contas_principais', { p_corretora: corretora }],
      ['vincular_lotes', { p_corretora: corretora, p_importacao_id: null }],
      ['recalcular_lotes', { p_corretora: corretora, p_importacao_id: null }],
      ['vincular_leads', {}],
    ]
    const resultado: Record<string, number> = {}
    for (const [fn, args] of passos) {
      const { data, error } = await db.rpc(fn, args)
      if (error) falha(error, fn)
      resultado[fn] = num(data)
    }
    revalidarCorretora(corretora)
    revalidatePath('/leads', 'layout')
    return resultado
  })
}

// Busca de clientes pra vincular (usada em modais)
// escopo 'cadastro': todo o cadastro, só para admin (Importar › Vincular conta); padrão: só clientes da corretora
export async function buscarClientesAction(corretoraIn: string, termo: string, escopo?: 'corretora' | 'cadastro') {
  return tentar(async () => {
    if (escopo === 'cadastro') await somenteAdmin()   // vendedor só vê clientes das corretoras dele
    const corretora = await corretoraValida(corretoraIn)
    return buscarClientes(corretora, termo, 12, escopo === 'cadastro' ? 'cadastro' : 'corretora')
  })
}

// ── Corretagem por operação (tela Operações do dia) ───────────────────────────
// tarifa null = volta ao cadastro. Só linhas do dia e da corretora informados; o banco recalcula os lotes.
export async function salvarCorretagensDia(corretoraIn: string, dia: string, itens: { id: string; tarifa: number | null }[]) {
  return tentar(async () => {
    const corretora = await corretoraValida(corretoraIn)
    const { db } = await somenteAdmin()
    if (!ehIso(dia)) throw new Error('Dia inválido')
    const limpos = itens
      .filter(i => typeof i.id === 'string' && /^[0-9a-f-]{36}$/i.test(i.id))
      .map(i => ({ id: i.id, tarifa: i.tarifa == null ? null : Number(i.tarifa) }))
    if (limpos.some(i => i.tarifa != null && (!Number.isFinite(i.tarifa) || i.tarifa < 0 || i.tarifa > 100000))) throw new Error('Corretagem inválida')
    if (!limpos.length) return { alteradas: 0 }
    const { data: doDia, error: e1 } = await db.from('lotes').select('id').eq('corretora', corretora).eq('data', dia).in('id', limpos.map(i => i.id))
    if (e1) falha(e1, 'lotes')
    const validos = new Set(((doDia ?? []) as Row[]).map(r => String(r.id)))
    const envio = limpos.filter(i => validos.has(i.id))
    if (!envio.length) throw new Error('Nenhuma das operações pertence a esse dia')
    const { data, error } = await db.rpc('definir_corretagem_dia', { p_corretora: corretora, p_itens: envio })
    if (error) falha(error, 'definir_corretagem_dia')
    revalidarCorretora(corretora)
    return { alteradas: num(data) }
  })
}

// ── Comissão de parceiros (S39) ───────────────────────────────────────────────
export async function salvarPagamentoComissao(c: { parceiro: string; corretora: string | null; mes: string; valor: number; data_pagamento: string; observacao: string | null }) {
  return tentar(async () => {
    const { db, profile } = await somenteAdmin()
    const parceiro = c.parceiro.trim()
    if (!parceiro) throw new Error('Informe o parceiro')
    const mes = parseMes(c.mes)
    if (!mes) throw new Error('Informe o mês de referência')
    if (!Number.isFinite(c.valor) || c.valor <= 0) throw new Error('Informe o valor pago')
    if (!ehIso(c.data_pagamento)) throw new Error('Informe a data do pagamento')
    const corretora = c.corretora ? await corretoraValida(c.corretora) : null
    const { error } = await db.from('comissao_pagamentos').insert({
      parceiro, corretora, mes_ref: mes, valor: Math.round(c.valor * 100) / 100, data_pagamento: c.data_pagamento,
      observacao: c.observacao?.trim() || null, criado_por_nome: profile.nome,
    })
    if (error) falha(error, 'comissao_pagamentos')
    revalidatePath('/', 'layout')
    return { ok: true }
  })
}

export async function excluirPagamentoComissao(id: string) {
  return tentar(async () => {
    const { db } = await somenteAdmin()
    const { error } = await db.from('comissao_pagamentos').delete().eq('id', id)
    if (error) falha(error, 'comissao_pagamentos')
    revalidatePath('/', 'layout')
    return { ok: true }
  })
}

export async function salvarRegraComissao(r: { parceiro: string; corretora: string; vigencia: string; prazo_ativacao_dias: number; reativacao_meses?: number; metas_abertura: string; metas_ativacao: string }) {
  return tentar(async () => {
    const { db } = await somenteAdmin()
    const parceiro = r.parceiro.trim()
    if (!parceiro) throw new Error('Informe o parceiro')
    const corretora = await corretoraValida(r.corretora)
    if (!ehIso(r.vigencia)) throw new Error('Informe a vigência')
    const prazo = Math.round(Number(r.prazo_ativacao_dias))
    if (!Number.isFinite(prazo) || prazo < 0 || prazo > 3650) throw new Error('Prazo da ativação inválido')
    const reativacao = Math.round(Number(r.reativacao_meses ?? 4))
    if (!Number.isFinite(reativacao) || reativacao < 1 || reativacao > 60) throw new Error('Meses sem operar para contar reativação: de 1 a 60')
    if (!faixasValidas(r.metas_abertura)) throw new Error('Faixas de abertura no formato mínimo:R$ separadas por ponto e vírgula (ex.: 0:20;5:25)')
    if (!faixasValidas(r.metas_ativacao)) throw new Error('Faixas de ativação no formato mínimo:R$ separadas por ponto e vírgula (ex.: 0:100;3:120)')
    const registro: Record<string, unknown> = {
      parceiro, corretora, vigencia: r.vigencia, prazo_ativacao_dias: prazo, reativacao_meses: reativacao, metas_abertura: r.metas_abertura.trim(), metas_ativacao: r.metas_ativacao.trim(),
    }
    let { error } = await db.from('comissao_regras').upsert(registro, { onConflict: 'parceiro,corretora,vigencia' })
    // antes da S41 a coluna reativacao_meses não existe: grava o resto mesmo assim
    if (error && /reativacao_meses/i.test(error.message)) {
      delete registro.reativacao_meses
      ;({ error } = await db.from('comissao_regras').upsert(registro, { onConflict: 'parceiro,corretora,vigencia' }))
    }
    if (error) falha(error, 'comissao_regras')
    revalidatePath('/', 'layout')
    return { ok: true }
  })
}

export async function excluirRegraComissao(id: string) {
  return tentar(async () => {
    const { db } = await somenteAdmin()
    const { error } = await db.from('comissao_regras').delete().eq('id', id)
    if (error) falha(error, 'comissao_regras')
    revalidatePath('/', 'layout')
    return { ok: true }
  })
}
