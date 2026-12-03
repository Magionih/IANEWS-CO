/* Agentes que montam a fila de aprovação: Follow-up, Copiloto e Pós-venda.
   Nenhum deles envia nada: todos gravam propostas em crm_acoes_propostas, que a Renata aprova,
   edita ou descarta no CRM (tela Aprovações). Especificação: seções dos agentes. */

import { redigir } from "./redator.server";
import { type Categoria, saudacao, verificarMensagens } from "./regras";
import { type CodigoScript, primeiroNome, SCRIPTS } from "./scripts";

type Db = any;

async function db(): Promise<Db> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as Db;
}

/** Conversa recente do lead, mais antiga primeiro, para dar contexto ao redator. */
async function conversa(d: Db, pessoaId: string, limite = 15): Promise<string> {
  const { data } = await d
    .from("crm_atividades")
    .select("tipo, canal, texto, created_at")
    .eq("pessoa_id", pessoaId)
    .in("tipo", ["mensagem_recebida", "mensagem_enviada", "email"])
    .order("created_at", { ascending: false })
    .limit(limite);
  return ((data ?? []) as { tipo: string; canal: string | null; texto: string | null; created_at: string }[])
    .reverse()
    .map((a) => {
      const quem = a.tipo === "mensagem_recebida" ? "Lead" : "Renata";
      const dia = a.created_at.slice(0, 10).split("-").reverse().join("/");
      const texto = (a.texto ?? "").replace(/\s*\[(wa|agente):[^\]]*\]/g, "").slice(0, 600);
      return `[${dia} · ${a.canal ?? "?"}] ${quem}: ${texto}`;
    })
    .join("\n");
}

function destino(canal: string | null, c: { whatsapp?: string | null; instagram?: string | null; email?: string | null }) {
  if (canal === "whatsapp") return c.whatsapp ?? null;
  if (canal === "instagram") return c.instagram ? `@${c.instagram.replace(/^@/, "")}` : null;
  if (canal === "email") return c.email ?? null;
  return null;
}

/* Chave geral da operação comercial (auto_config.operacao_comercial):
   - "teste": os agentes só trabalham para os contatos de teste (auto_config.teste_pessoas); ninguém mais
     recebe proposta nem mensagem;
   - "ativa": todos os leads, como combinado (sempre com aprovação humana);
   - "desligada": nenhum agente roda.
   Só o Henrique muda, em Aprovações. */
export type ModoOperacao = "desligada" | "teste" | "ativa";

export async function operacaoComercial(d: Db): Promise<{ modo: ModoOperacao; permite: (pessoaId: string | null | undefined) => boolean }> {
  const { data } = await d.from("auto_config").select("chave, valor").in("chave", ["operacao_comercial", "teste_pessoas"]);
  const rows = (data ?? []) as { chave: string; valor: unknown }[];
  const v = rows.find((r) => r.chave === "operacao_comercial")?.valor;
  const modo: ModoOperacao = v === "ativa" || v === "desligada" ? v : "teste";
  const teste = new Set(((rows.find((r) => r.chave === "teste_pessoas")?.valor as string[] | null) ?? []).map(String));
  return { modo, permite: (id) => modo === "ativa" || (modo === "teste" && !!id && teste.has(id)) };
}

async function gravar(d: Db, linha: Record<string, unknown>): Promise<boolean> {
  const { error } = await d.from("crm_acoes_propostas").insert(linha);
  if (error) {
    if (String(error.code) === "23505") return false; // chave repetida: já proposto
    throw new Error(error.message);
  }
  return true;
}

/* ───────────── Follow-up ───────────── */

type Candidato = {
  negocio_id: string;
  pessoa_id: string;
  nome: string | null;
  empresa: string | null;
  etapa_oficial: string;
  categoria: Categoria | null;
  toques: number;
  canal: string | null;
  whatsapp: string | null;
  instagram: string | null;
  email: string | null;
  dias_parado: number;
  dias_desde_inicio: number;
  retomar_em: string | null;
  cliente: boolean;
};

/** Escolhe o toque pela etapa e pelo número de toques já feitos (tabela de toques da especificação). */
export function escolherToque(c: Pick<Candidato, "etapa_oficial" | "toques" | "dias_desde_inicio" | "dias_parado" | "categoria" | "cliente">): CodigoScript | null {
  const pago = c.categoria !== "cortesia";
  switch (c.etapa_oficial) {
    case "E01":
      if (c.cliente) return null; // V05: quem já comprou não recebe convite de novo
      if (c.toques === 0) return "FU-C1";
      if (c.toques === 1) return "FU-C2";
      return c.dias_desde_inicio >= 20 ? "FU-99" : null;
    case "E03":
      if (!pago || c.cliente) return null;
      if (c.toques === 0) return "FU-P1";
      if (c.toques === 1 && c.dias_parado >= 4) return "FU-P2";
      if (c.toques === 2 && c.dias_desde_inicio >= 15) return "FU-P3";
      return c.toques >= 3 && c.dias_desde_inicio >= 20 ? "FU-99" : null;
    case "E04":
      return pago && c.toques < 2 ? "FU-F1" : null;
    case "E05":
      return pago && c.toques < 2 ? "FE-03" : null;
    case "E07":
      return c.toques < 2 ? "FU-M1" : null;
    case "E08":
      return c.toques < 2 ? "PR-02" : null;
    case "E10":
      return c.toques < 2 ? "FU-V1" : null;
    case "L1":
      return "FU-R1";
    default:
      return null;
  }
}

const DIAS_SEMANA = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

/** Prazo de pagamento do contrato enviado (FE-03), ex.: "segunda-feira (07/12)". */
async function prazoContrato(d: Db, negocioId: string): Promise<string | null> {
  const { data } = await d
    .from("crm_contratos")
    .select("vence_em")
    .eq("negocio_id", negocioId)
    .in("status", ["enviado", "assinado"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const v = data?.vence_em as string | undefined;
  if (!v) return null;
  const [a, m, dia] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(a, m - 1, dia, 12));
  return `${DIAS_SEMANA[dt.getUTCDay()]} (${String(dia).padStart(2, "0")}/${String(m).padStart(2, "0")})`;
}

const LIMITE_DIA: Record<string, number> = { whatsapp: 30, instagram: 14, email: 20 };

export async function agenteFollowup(opts: { lote?: number } = {}) {
  const d = await db();
  const op = await operacaoComercial(d);
  if (op.modo === "desligada") return { propostos: 0, pulados: 0, candidatos: 0, desligada: true };
  const lote = Math.min(Math.max(opts.lote ?? 6, 1), 15);

  // Quantos toques já foram propostos hoje por canal (respeita os limites diários)
  const hojeIso = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const { data: hoje } = await d
    .from("crm_acoes_propostas")
    .select("canal")
    .eq("tipo", "followup")
    .gte("created_at", `${hojeIso}T03:00:00Z`);
  const usados: Record<string, number> = {};
  for (const r of (hoje ?? []) as { canal: string }[]) usados[r.canal] = (usados[r.canal] ?? 0) + 1;

  const { data, error } = await d.rpc("agente_followup_candidatos", { p_limite: 80 });
  if (error) throw new Error(error.message);

  // Matérias recentes de empresários para o toque FU-C2 (gerar valor)
  const { data: recentes } = await d
    .from("articles")
    .select("slug")
    .eq("status", "published")
    .eq("origin", "instagram")
    .lte("published_at", new Date().toISOString())
    .order("published_at", { ascending: false })
    .limit(5);
  const linkRecente = recentes?.[0]?.slug ? `https://ianewsbr.com/materia/${recentes[0].slug}` : null;

  const resultado = { propostos: 0, pulados: 0, candidatos: (data ?? []).length };
  for (const c of (data ?? []) as Candidato[]) {
    if (!op.permite(c.pessoa_id)) continue;
    if (resultado.propostos >= lote) break;
    const canal = c.canal ?? "whatsapp";
    if ((usados[canal] ?? 0) >= (LIMITE_DIA[canal] ?? 20)) {
      resultado.pulados++;
      continue;
    }
    const codigo = escolherToque(c);
    const para = destino(canal, c);
    if (!codigo || !para) {
      resultado.pulados++;
      continue;
    }
    const script = SCRIPTS[codigo];
    if (script.soPago && c.categoria === "cortesia") {
      resultado.pulados++;
      continue;
    }
    const nome = primeiroNome(c.nome);
    const red = await redigir({
      script,
      categoria: c.categoria,
      conversa: await conversa(d, c.pessoa_id),
      vars: { nome, empresa: c.empresa, link_materia: linkRecente, prazo: codigo === "FE-03" ? await prazoContrato(d, c.negocio_id) : null },
    });
    const ok = await gravar(d, {
      agente: "followup",
      tipo: "followup",
      chave: `followup:${c.negocio_id}:${c.toques}:${codigo}`,
      negocio_id: c.negocio_id,
      pessoa_id: c.pessoa_id,
      canal,
      destino: para,
      mensagens: red.mensagens,
      script: codigo,
      contexto: `${c.etapa_oficial} · ${c.categoria ?? "?"} · ${c.toques} toque(s) · parado há ${c.dias_parado} dia(s) · ${script.objetivo}`,
      regras_verificadas: red.conferidas,
      bloqueios: red.violacoes.map((v) => `${v.codigo}: ${v.detalhe}`),
      prioridade: ["E04", "E05", "E10"].includes(c.etapa_oficial) ? 80 : c.etapa_oficial === "E03" ? 60 : 40,
      validade: new Date(Date.now() + 24 * 3600_000).toISOString(),
    });
    if (ok) {
      resultado.propostos++;
      usados[canal] = (usados[canal] ?? 0) + 1;
    }
  }
  return resultado;
}

/* ───────────── Copiloto ───────────── */

type Pendente = {
  pessoa_id: string;
  negocio_id: string | null;
  nome: string | null;
  empresa: string | null;
  etapa_oficial: string | null;
  categoria: Categoria | null;
  canal: string | null;
  ultima: string | null;
  recebida_em: string;
  whatsapp: string | null;
  instagram: string | null;
  email: string | null;
};

const SCHEMA_COPILOTO = {
  type: "object",
  additionalProperties: false,
  required: ["intencao", "mensagens", "arquivo", "nova_etapa", "precisa_humano", "confianca"],
  properties: {
    intencao: { type: "string" },
    mensagens: { type: "array", maxItems: 4, items: { type: "string" } },
    arquivo: { type: ["string", "null"], description: "apresentacao, planos, briefing, briefing_cortesia, previa ou null" },
    nova_etapa: { type: ["string", "null"], description: "Código E00 a E14 ou L1 a L5, ou null se não muda" },
    precisa_humano: { type: ["string", "null"], description: "Motivo quando a equipe deve responder, senão null" },
    confianca: { type: "number" },
  },
};

const INSTRUCOES_COPILOTO = `Antes de escrever:
1. Leia a conversa inteira. Identifique a categoria (pago ou cortesia), a etapa e onde parou.
2. Identifique a intenção da última mensagem do lead.
3. Escolha UM próximo passo: PDF da apresentação ou planos, PDF de briefing (só depois que o lead topou), dados do contrato (só pago que escolheu o plano), aprovação da prévia, data de publicação (só cortesia ou pago já quitado), ou relacionamento sem venda.

Intenções e o que fazer:
- Interesse (pago): enviar a apresentação (arquivo "apresentacao"). Interesse (cortesia): briefing de cortesia (arquivo "briefing_cortesia").
- Pergunta o valor: arquivo "planos", com uma frase curta; o valor está no PDF.
- Pede exemplos: diga que vai mandar duas matérias de empresários grandes e marque precisa_humano para a equipe escolher os links.
- Pede os canais: mande https://ianewsbr.com numa mensagem e https://www.instagram.com/ianews.co/ em outra.
- Escolheu o plano (pago): peça nome completo ou razão social, CPF ou CNPJ, endereço com CEP e e-mail, diga que o financeiro envia contrato e link; arquivo "briefing".
- Sem verba: ofereça a matéria de destaque sozinha (está no PDF), sem valor no texto.
- Mandou material: agradeça e diga que foi para a redação ("Que material bacana..."). nova_etapa E09.
- Aprovou a prévia: cortesia ou pago quitado → precisa_humano "propor data" (a agenda escolhe o horário). Pago não quitado → fechamento.
- Pediu ajuste: confirme e diga que manda a nova versão em até 24 horas.
- Pediu para falar depois: confirme a data. nova_etapa L1.
- Não é o momento ou recusou: agradeça, sem vender, e convide para o canal das 7h. nova_etapa L3.
- Pediu para falar com o Henrique: diga que vai falar com ele e marque precisa_humano.
- Reclamação, dúvida jurídica, fiscal, desconto, reembolso ou assunto fora do escopo: mensagens vazias e precisa_humano com o motivo.
Se não tiver certeza, confiança baixa e precisa_humano.`;

export async function agenteCopiloto(opts: { lote?: number } = {}) {
  const d = await db();
  const op = await operacaoComercial(d);
  if (op.modo === "desligada") return { propostos: 0, humano: 0, desligada: true };
  const lote = Math.min(Math.max(opts.lote ?? 5, 1), 10);
  const { data, error } = await d.rpc("agente_copiloto_pendentes", { p_limite: lote });
  if (error) throw new Error(error.message);
  const { iaEstruturada } = await import("@/lib/automacao/ia.server");
  const { TOM_RENATA } = await import("./redator.server");

  const resultado: { propostos: number; humano: number; ia_falhou?: number } = { propostos: 0, humano: 0 };
  for (const p of (data ?? []) as Pendente[]) {
    if (!op.permite(p.pessoa_id)) continue;
    const nome = primeiroNome(p.nome);
    const agora = new Date();
    const hist = await conversa(d, p.pessoa_id, 30);
    const out = await iaEstruturada<{
      intencao: string;
      mensagens: string[];
      arquivo: string | null;
      nova_etapa: string | null;
      precisa_humano: string | null;
      confianca: number;
    }>(
      `${TOM_RENATA.replace("{saudacao}", saudacao(agora)).replace("{nome}", nome || "[nome]")}\n\n${INSTRUCOES_COPILOTO}`,
      [
        `Lead: ${nome || "(sem nome)"}${p.empresa ? `, ${p.empresa}` : ""}. Categoria: ${p.categoria ?? "não definida"}. Etapa oficial: ${p.etapa_oficial ?? "?"}. Canal: ${p.canal ?? "?"}.`,
        `Conversa (mais antiga primeiro):\n${hist}`,
        `Última mensagem do lead:\n${(p.ultima ?? "").replace(/\s*\[(wa|agente):[^\]]*\]/g, "")}`,
        "Se for a primeira resposta do dia a este lead, abra com o cumprimento do horário, \"tudo bem?\" e o nome.",
      ].join("\n\n"),
      SCHEMA_COPILOTO,
      "resposta_copiloto",
      false,
    ).catch((err: unknown) => {
      console.error("[agentes/copiloto] IA falhou", err instanceof Error ? err.message : err);
      return null;
    });

    // IA fora do ar: não grava proposta vazia (ela travaria o lead); a próxima rodada tenta de novo.
    if (!out) {
      resultado.ia_falhou = (resultado.ia_falhou ?? 0) + 1;
      continue;
    }
    const mensagens = (out?.mensagens ?? []).map((m) => m.trim()).filter(Boolean);
    const regras = verificarMensagens(mensagens.length ? mensagens : ["[resposta da equipe]"], {
      categoria: p.categoria,
      respondendoAgora: true,
      agora,
    });
    const humano = !out || !mensagens.length || (out.confianca ?? 0) < 0.6 || Boolean(out.precisa_humano);
    if (humano) resultado.humano++;

    const ok = await gravar(d, {
      agente: "copiloto",
      tipo: "resposta_lead",
      chave: `copiloto:${p.pessoa_id}:${p.recebida_em}`,
      negocio_id: p.negocio_id,
      pessoa_id: p.pessoa_id,
      canal: p.canal,
      destino: destino(p.canal, p),
      mensagens,
      arquivo: out?.arquivo ?? null,
      script: out?.intencao ? `intenção: ${out.intencao}` : null,
      contexto: `Última mensagem: ${(p.ultima ?? "").replace(/\s*\[(wa|agente):[^\]]*\]/g, "").slice(0, 280)}${out?.nova_etapa ? ` · nova etapa sugerida: ${out.nova_etapa}` : ""}`,
      regras_verificadas: regras.conferidas,
      bloqueios: [
        ...(humano ? [`Equipe responde: ${out?.precisa_humano ?? "confiança baixa ou IA indisponível"}`] : []),
        ...(mensagens.length ? regras.violacoes.map((v) => `${v.codigo}: ${v.detalhe}`) : []),
      ],
      prioridade: 90,
    });
    if (ok) resultado.propostos++;
  }
  return resultado;
}

/* ───────────── Pós-venda ───────────── */

type PosVenda = {
  negocio_id: string;
  pessoa_id: string;
  nome: string | null;
  empresa: string | null;
  categoria: Categoria | null;
  produto: string | null;
  toque: CodigoScript | null;
  dias: number;
  whatsapp: string | null;
  link_materia: string | null;
  link_post: string | null;
};

const TIPO_POSVENDA: Partial<Record<CodigoScript, string>> = {
  "PU-03": "aviso_no_ar",
  "PO-01": "posvenda_numeros",
  "PO-02": "posvenda_certificado",
  "PO-03": "posvenda_indicacao",
  "PO-04": "posvenda_oferta",
};

export async function agentePosvenda(opts: { lote?: number } = {}) {
  const d = await db();
  const op = await operacaoComercial(d);
  if (op.modo === "desligada") return { propostos: 0, desligada: true };
  const lote = Math.min(Math.max(opts.lote ?? 8, 1), 20);
  const { data, error } = await d.rpc("agente_posvenda_do_dia");
  if (error) throw new Error(error.message);
  const resultado = { propostos: 0 };
  for (const p of ((data ?? []) as PosVenda[]).filter((x) => x.toque)) {
    if (!op.permite(p.pessoa_id)) continue;
    if (resultado.propostos >= lote) break;
    const codigo = p.toque as CodigoScript;
    const script = SCRIPTS[codigo];
    if (script.soPago && p.categoria === "cortesia") continue;
    const plano = /presen/i.test(p.produto ?? "") ? "Plano Autoridade" : "Plano Presença";
    const red = await redigir({
      script,
      categoria: p.categoria,
      conversa: await conversa(d, p.pessoa_id, 10),
      vars: {
        nome: primeiroNome(p.nome),
        empresa: p.empresa,
        link_materia: p.link_materia,
        link_post: p.link_post,
        plano,
      },
    });
    const ok = await gravar(d, {
      agente: "posvenda",
      tipo: TIPO_POSVENDA[codigo] ?? "posvenda",
      chave: `posvenda:${p.negocio_id}:${codigo}`,
      negocio_id: p.negocio_id,
      pessoa_id: p.pessoa_id,
      canal: "whatsapp",
      destino: p.whatsapp,
      mensagens: red.mensagens,
      arquivo: script.arquivo ?? null,
      script: codigo,
      contexto: `Publicada há ${p.dias} dia(s) · ${p.categoria ?? "?"} · ${script.objetivo}`,
      regras_verificadas: red.conferidas,
      bloqueios: [
        ...red.violacoes.map((v) => `${v.codigo}: ${v.detalhe}`),
        ...(script.arquivo ? [`Anexar o arquivo: ${script.arquivo === "numeros_d7" ? "PDF dos números da primeira semana" : "certificado Selo Destaque 2026"}`] : []),
        ...(!p.whatsapp ? ["Lead sem WhatsApp cadastrado"] : []),
      ],
      prioridade: codigo === "PU-03" ? 95 : 50,
    });
    if (ok) resultado.propostos++;
  }
  return resultado;
}

/* ───────────── Publicação: conferência da véspera ───────────── */

/** Confere as matérias de clientes marcadas para amanhã: estão agendadas no site, com capa, e sem
    choque de horário? Qualquer falha vira aviso urgente para o Henrique (U01, U04). */
export async function agenteVespera() {
  const d = await db();
  const agoraBr = new Date(Date.now() - 3 * 3600_000);
  const amanha = new Date(Date.UTC(agoraBr.getUTCFullYear(), agoraBr.getUTCMonth(), agoraBr.getUTCDate() + 1));
  const ini = new Date(amanha.getTime() + 3 * 3600_000).toISOString();
  const fim = new Date(amanha.getTime() + 27 * 3600_000).toISOString();

  const { data: negs, error } = await d
    .from("crm_negocios")
    .select("id, titulo, agendado_para, materia_id, article_id, pessoa_id")
    .eq("ativo", true)
    .gte("agendado_para", ini)
    .lt("agendado_para", fim);
  if (error) throw new Error(error.message);

  const problemas: string[] = [];
  const horarios = new Map<string, string[]>();
  for (const n of (negs ?? []) as { id: string; titulo: string; agendado_para: string; materia_id: string | null; article_id: string | null }[]) {
    const h = n.agendado_para.slice(0, 16);
    horarios.set(h, [...(horarios.get(h) ?? []), n.titulo]);
    const artId = n.materia_id ?? n.article_id;
    if (!artId) {
      problemas.push(`${n.titulo}: sem matéria ligada no site`);
      continue;
    }
    const { data: a } = await d
      .from("articles")
      .select("status, published_at, cover_image_url")
      .eq("id", artId)
      .maybeSingle();
    if (!a) problemas.push(`${n.titulo}: matéria não encontrada no site`);
    else {
      if (a.status !== "published") problemas.push(`${n.titulo}: matéria ainda em rascunho`);
      if (!a.cover_image_url) problemas.push(`${n.titulo}: matéria sem capa`);
      if (a.published_at && a.published_at.slice(0, 16) !== n.agendado_para.slice(0, 16)) {
        problemas.push(`${n.titulo}: horário do site diferente do combinado com o cliente`);
      }
    }
  }
  for (const [h, nomes] of horarios) {
    if (nomes.length > 1) problemas.push(`Choque de horário em ${h.replace("T", " ")}: ${nomes.join(" e ")}`);
  }

  if (problemas.length) {
    await d.rpc("crm_notificar", {
      p_tipo: "agenda",
      p_titulo: `Agenda de amanhã: ${problemas.length} pendência(s)`,
      p_corpo: problemas.slice(0, 6).join(" · "),
      p_url: "/aprovacoes",
      p_publico: "admin",
      p_user: null,
      p_urgente: true,
      p_chave: `vespera:${amanha.toISOString().slice(0, 10)}`,
      p_dados: { problemas },
    });
  }
  return { conferidas: (negs ?? []).length, problemas };
}

/* ───────────── Prospecção (listas do Henrique) ───────────── */

type CandidatoProspeccao = {
  negocio_id: string;
  pessoa_id: string;
  nome: string | null;
  empresa: string | null;
  categoria: Categoria | null;
  gancho: string | null;
  cargo: string | null;
  instagram: string | null;
  whatsapp: string | null;
  email: string | null;
  site: string | null;
  seguidores: number | null;
  canal_preferido: string | null;
  lista: string;
};

/** Canal do primeiro contato: o preferido da lista, se o lead tiver esse contato; senão Direct → e-mail → WhatsApp. */
export function canalProspeccao(c: Pick<CandidatoProspeccao, "canal_preferido" | "instagram" | "email" | "whatsapp">): "instagram" | "email" | "whatsapp" | null {
  const tem = { instagram: !!c.instagram, email: !!c.email, whatsapp: !!c.whatsapp };
  const pref = c.canal_preferido as keyof typeof tem | null;
  if (pref && pref in tem && tem[pref]) return pref;
  if (tem.instagram) return "instagram";
  if (tem.email) return "email";
  if (tem.whatsapp) return "whatsapp";
  return null;
}

export function scriptProspeccao(canal: "instagram" | "email" | "whatsapp", categoria: Categoria | null): CodigoScript {
  if (categoria === "cortesia") return "CO-01";
  if (canal === "email") return "PE-01";
  if (canal === "whatsapp") return "PW-01";
  return "PA-01";
}

/** Variáveis de texto: sem gancho ou sem empresa, a frase fica natural (sem colchetes). */
export function varsProspeccao(c: Pick<CandidatoProspeccao, "nome" | "empresa" | "gancho">) {
  const gancho = c.gancho?.trim().replace(/[.;]+$/, "") || "";
  return {
    nome: primeiroNome(c.nome),
    o_trabalho: c.empresa ? `o trabalho da ${c.empresa}` : "o seu trabalho",
    o_trabalho_de_voces: c.empresa ? `o trabalho da ${c.empresa}` : "o trabalho de vocês",
    com_gancho: gancho ? ` com ${gancho}` : "",
    e_gancho: gancho ? `, e ${gancho} chamou a nossa atenção` : "",
    empresa_ou_nome: c.empresa || primeiroNome(c.nome) || "Vocês",
  };
}

export async function agenteProspeccao(opts: { lote?: number } = {}) {
  const d = await db();
  const op = await operacaoComercial(d);
  if (op.modo === "desligada") return { propostos: 0, pulados: 0, candidatos: 0, sem_contato: 0, desligada: true };
  const lote = Math.min(Math.max(opts.lote ?? 6, 1), 20);
  const hojeIso = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const { data: hoje } = await d
    .from("crm_acoes_propostas")
    .select("canal")
    .eq("tipo", "prospeccao")
    .gte("created_at", `${hojeIso}T03:00:00Z`);
  const usados: Record<string, number> = {};
  for (const r of (hoje ?? []) as { canal: string }[]) usados[r.canal] = (usados[r.canal] ?? 0) + 1;

  const { data, error } = await d.rpc("agente_prospeccao_candidatos", { p_limite: 60 });
  if (error) throw new Error(error.message);
  const resultado = { propostos: 0, pulados: 0, candidatos: (data ?? []).length, sem_contato: 0 };

  for (const c of (data ?? []) as CandidatoProspeccao[]) {
    if (!op.permite(c.pessoa_id)) continue;
    if (resultado.propostos >= lote) break;
    const canal = canalProspeccao(c);
    if (!canal) {
      resultado.sem_contato++;
      continue;
    }
    if ((usados[canal] ?? 0) >= (LIMITE_DIA[canal] ?? 20)) {
      resultado.pulados++;
      continue;
    }
    const codigo = scriptProspeccao(canal, c.categoria);
    const script = SCRIPTS[codigo];
    const contexto = [
      `Lista: ${c.lista}`,
      c.cargo ? `Cargo: ${c.cargo}` : null,
      c.empresa ? `Empresa: ${c.empresa}` : null,
      c.site ? `Site: ${c.site}` : null,
      c.seguidores ? `Seguidores no Instagram: ${c.seguidores}` : null,
      c.gancho ? `Gancho informado pelo Henrique: ${c.gancho}` : "Sem gancho informado: não invente um.",
    ]
      .filter(Boolean)
      .join("\n");
    const red = await redigir({ script, categoria: c.categoria, conversa: `(primeiro contato)\n${contexto}`, vars: varsProspeccao(c) });
    const restantes = red.mensagens.join("\n").match(/\[[a-z_]+\]/g) ?? [];
    const ok = await gravar(d, {
      agente: "prospeccao",
      tipo: "prospeccao",
      chave: `prospeccao:${c.negocio_id}`,
      negocio_id: c.negocio_id,
      pessoa_id: c.pessoa_id,
      canal,
      destino: destino(canal, c),
      mensagens: red.mensagens,
      arquivo: script.arquivo ?? null,
      script: codigo,
      contexto: `E00 → E01 · ${c.categoria ?? "?"} · ${contexto.replace(/\n/g, " · ")}`,
      regras_verificadas: red.conferidas,
      bloqueios: [
        ...red.violacoes.map((v) => `${v.codigo}: ${v.detalhe}`),
        ...(restantes.length ? [`Preencha antes de enviar: ${[...new Set(restantes)].join(", ")}`] : []),
        ...(canal === "instagram" ? ["Envie pelo Direct do @ianews.co (a API do Instagram não inicia conversa)."] : []),
        ...(canal === "whatsapp" ? ["Primeiro contato: envie pelo app do celular (a API exige modelo aprovado para iniciar conversa)."] : []),
      ],
      prioridade: c.categoria === "cortesia" ? 70 : 50,
      validade: new Date(Date.now() + 2 * 24 * 3600_000).toISOString(),
    });
    if (ok) {
      resultado.propostos++;
      usados[canal] = (usados[canal] ?? 0) + 1;
    } else resultado.pulados++;
  }
  return resultado;
}
