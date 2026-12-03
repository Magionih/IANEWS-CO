import { createServerFn } from "@tanstack/react-start";

import { checar, exigirAdmin, requireCrmAccess, texto, uuidObrigatorio } from "./access";

/* Fila de aprovação dos agentes comerciais: tudo que um agente propõe (resposta a lead,
   follow-up, pós-venda) passa pela Renata antes de ir para o cliente. Aprovar = a Renata envia
   pelo canal (WhatsApp, Direct ou e-mail) e o CRM registra no histórico do lead. */

export type AcaoProposta = {
  id: string;
  agente: string;
  tipo: string;
  negocio_id: string | null;
  pessoa_id: string | null;
  canal: string | null;
  destino: string | null;
  mensagens: string[];
  arquivo: string | null;
  contexto: string | null;
  script: string | null;
  bloqueios: string[];
  prioridade: number;
  status: string;
  created_at: string;
  validade: string | null;
  pessoa_nome: string | null;
  etapa_oficial: string | null;
  categoria: string | null;
  /** O lead escreveu pelo WhatsApp nas últimas 24 h (dá para enviar pela API). */
  janela_whatsapp: boolean;
};

export type ModoOperacao = "desligada" | "teste" | "ativa";

export type PainelAprovacoes = {
  whatsappOficial: boolean;
  /** Chave geral: antes da ativação oficial, os agentes só trabalham para os contatos de teste. */
  operacao: { modo: ModoOperacao; contatosTeste: number; isAdmin: boolean };
  pendentes: AcaoProposta[];
  resumo: { pendentes: number; enviadasHoje: number; descartadasHoje: number; comBloqueio: number };
};

export const painelAprovacoes = createServerFn({ method: "GET" })
  .middleware([requireCrmAccess])
  .handler(async ({ context }): Promise<PainelAprovacoes> => {
    const { db } = context;
    const acoes = checar(
      await db
        .from("crm_acoes_propostas")
        .select("id, agente, tipo, negocio_id, pessoa_id, canal, destino, mensagens, arquivo, contexto, script, bloqueios, prioridade, status, created_at, validade")
        .eq("status", "pendente")
        .order("prioridade", { ascending: false })
        .order("created_at", { ascending: true })
        .limit(200),
    ) as Omit<AcaoProposta, "pessoa_nome" | "etapa_oficial" | "categoria" | "janela_whatsapp">[];

    const pessoas = [...new Set(acoes.map((a) => a.pessoa_id).filter(Boolean))] as string[];
    const negocios = [...new Set(acoes.map((a) => a.negocio_id).filter(Boolean))] as string[];
    const nomes = new Map<string, string>();
    const negs = new Map<string, { etapa_oficial: string | null; categoria: string | null }>();
    if (pessoas.length) {
      const ps = checar(await db.from("crm_pessoas").select("id, nome").in("id", pessoas)) as { id: string; nome: string }[];
      ps.forEach((p) => nomes.set(p.id, p.nome));
    }
    if (negocios.length) {
      const ns = checar(
        await db.from("crm_negocios").select("id, etapa_oficial, categoria").in("id", negocios),
      ) as { id: string; etapa_oficial: string | null; categoria: string | null }[];
      ns.forEach((n) => negs.set(n.id, n));
    }

    const { data: wa } = await db.from("crm_integracoes").select("ativo").eq("nome", "whatsapp_oficial").maybeSingle();
    const whatsappOficial = !!wa?.ativo;
    const cfg = checar(
      await db.from("auto_config").select("chave, valor").in("chave", ["operacao_comercial", "teste_pessoas"]),
    ) as { chave: string; valor: unknown }[];
    const modoCfg = cfg.find((c) => c.chave === "operacao_comercial")?.valor;
    const operacao = {
      modo: (modoCfg === "ativa" || modoCfg === "desligada" ? modoCfg : "teste") as ModoOperacao,
      contatosTeste: ((cfg.find((c) => c.chave === "teste_pessoas")?.valor as unknown[] | null) ?? []).length,
      isAdmin: context.isAdmin,
    };
    const pessoasWa = [...new Set(acoes.filter((a) => a.canal === "whatsapp" && a.pessoa_id).map((a) => a.pessoa_id))] as string[];
    const janela = new Set<string>();
    if (whatsappOficial && pessoasWa.length) {
      const rec = checar(
        await db
          .from("crm_atividades")
          .select("pessoa_id")
          .eq("canal", "whatsapp")
          .eq("tipo", "mensagem_recebida")
          .gte("created_at", new Date(Date.now() - (23 * 60 + 50) * 60_000).toISOString())
          .in("pessoa_id", pessoasWa),
      ) as { pessoa_id: string }[];
      rec.forEach((r) => janela.add(r.pessoa_id));
    }

    const inicioHoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10) + "T03:00:00Z";
    const hoje = checar(
      await db.from("crm_acoes_propostas").select("status").in("status", ["enviada", "descartada"]).gte("updated_at", inicioHoje),
    ) as { status: string }[];

    const pendentes: AcaoProposta[] = acoes.map((a) => ({
      ...a,
      pessoa_nome: a.pessoa_id ? (nomes.get(a.pessoa_id) ?? null) : null,
      etapa_oficial: a.negocio_id ? (negs.get(a.negocio_id)?.etapa_oficial ?? null) : null,
      categoria: a.negocio_id ? (negs.get(a.negocio_id)?.categoria ?? null) : null,
      janela_whatsapp: !!a.pessoa_id && janela.has(a.pessoa_id),
    }));
    return {
      whatsappOficial,
      operacao,
      pendentes,
      resumo: {
        pendentes: pendentes.length,
        enviadasHoje: hoje.filter((h) => h.status === "enviada").length,
        descartadasHoje: hoje.filter((h) => h.status === "descartada").length,
        comBloqueio: pendentes.filter((p) => p.bloqueios.length > 0).length,
      },
    };
  });

export const marcarAcaoEnviada = createServerFn({ method: "POST" })
  .middleware([requireCrmAccess])
  .inputValidator((input: { id: string; mensagens?: string[] | null }) => ({
    id: uuidObrigatorio(input?.id, "a ação"),
    mensagens: Array.isArray(input?.mensagens)
      ? input.mensagens.map((m) => texto(m, 2000) ?? "").filter(Boolean).slice(0, 6)
      : null,
  }))
  .handler(async ({ data, context }) => {
    checar(await context.db.rpc("crm_acao_enviada", { p_id: data.id, p_mensagens: data.mensagens }));
    return { ok: true };
  });

export const descartarAcao = createServerFn({ method: "POST" })
  .middleware([requireCrmAccess])
  .inputValidator((input: { id: string; motivo?: string | null }) => ({
    id: uuidObrigatorio(input?.id, "a ação"),
    motivo: texto(input?.motivo, 300),
  }))
  .handler(async ({ data, context }) => {
    checar(await context.db.rpc("crm_acao_descartar", { p_id: data.id, p_motivo: data.motivo }));
    return { ok: true };
  });

/** Envia pela API oficial do WhatsApp (o banco chama o site; dentro da janela de 24 h). */
export const enviarPeloWhatsapp = createServerFn({ method: "POST" })
  .middleware([requireCrmAccess])
  .inputValidator((input: { id: string; mensagens?: string[] | null }) => ({
    id: uuidObrigatorio(input?.id, "a ação"),
    mensagens: Array.isArray(input?.mensagens)
      ? input.mensagens.map((m) => texto(m, 2000) ?? "").filter(Boolean).slice(0, 6)
      : null,
  }))
  .handler(async ({ data, context }) => {
    checar(await context.db.rpc("crm_acao_aprovar", { p_id: data.id, p_mensagens: data.mensagens }));
    return { ok: true };
  });

/** Liga, põe em teste ou desliga a operação comercial (só o administrador). */
export const salvarOperacao = createServerFn({ method: "POST" })
  .middleware([requireCrmAccess])
  .inputValidator((input: { modo: ModoOperacao }) => {
    if (!["desligada", "teste", "ativa"].includes(input?.modo)) throw new Error("Modo inválido.");
    return { modo: input.modo };
  })
  .handler(async ({ data, context }) => {
    exigirAdmin(context.isAdmin);
    checar(
      await context.db
        .from("auto_config")
        .update({ valor: data.modo, updated_at: new Date().toISOString() })
        .eq("chave", "operacao_comercial")
        .select("chave"),
    );
    return { ok: true, modo: data.modo };
  });
