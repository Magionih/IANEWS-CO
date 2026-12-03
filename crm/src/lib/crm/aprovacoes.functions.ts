import { createServerFn } from "@tanstack/react-start";

import { checar, requireCrmAccess, texto, uuidObrigatorio } from "./access";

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
};

export type PainelAprovacoes = {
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
    ) as Omit<AcaoProposta, "pessoa_nome" | "etapa_oficial" | "categoria">[];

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

    const inicioHoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10) + "T03:00:00Z";
    const hoje = checar(
      await db.from("crm_acoes_propostas").select("status").in("status", ["enviada", "descartada"]).gte("updated_at", inicioHoje),
    ) as { status: string }[];

    const pendentes: AcaoProposta[] = acoes.map((a) => ({
      ...a,
      pessoa_nome: a.pessoa_id ? (nomes.get(a.pessoa_id) ?? null) : null,
      etapa_oficial: a.negocio_id ? (negs.get(a.negocio_id)?.etapa_oficial ?? null) : null,
      categoria: a.negocio_id ? (negs.get(a.negocio_id)?.categoria ?? null) : null,
    }));
    return {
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
