import { createServerFn } from "@tanstack/react-start";

import { checar, obrigatorio, requireCrmAccess, uuidObrigatorio } from "./access";
import type { LinhaLead } from "./planilha";

/* Prospecção por lista: só entram leads das planilhas que o Henrique sobe aqui. A importação faz a
   triagem no banco (crm_importar_leads); o agente de prospecção prepara o primeiro contato em
   Aprovações, nos dias úteis de manhã, respeitando os limites por canal. */

export type ListaResumo = {
  id: string;
  nome: string;
  arquivo: string | null;
  canal_preferido: "auto" | "instagram" | "email" | "whatsapp";
  status: "ativa" | "pausada" | "encerrada";
  total: number;
  novos: number;
  existentes: number;
  ignorados: number;
  created_at: string;
  funil: { novo: number; na_fila: number; contatado: number; respondeu: number; avancou: number; aguardando_decisao: number };
};

export type DecisaoPendente = {
  negocio_id: string;
  titulo: string;
  pessoa: string | null;
  instagram: string | null;
  seguidores: number | null;
  lista: string;
};

export type PainelProspeccao = {
  listas: ListaResumo[];
  decisoes: DecisaoPendente[];
  whatsapp: { ativo: boolean; numero: string | null; erro: string | null } | null;
};

export const painelProspeccao = createServerFn({ method: "GET" })
  .middleware([requireCrmAccess])
  .handler(async ({ context }): Promise<PainelProspeccao> => {
    const { db } = context;
    const listas = checar(
      await db.from("crm_listas_prospeccao").select("*").order("created_at", { ascending: false }).limit(50),
    ) as Omit<ListaResumo, "funil">[];
    const ids = listas.map((l) => l.id);
    const etapas = new Map(
      (checar(await db.from("crm_etapas").select("id, nome")) as { id: string; nome: string }[]).map((e) => [e.id, e.nome]),
    );
    const negs = ids.length
      ? (
          checar(
            await db
              .from("crm_negocios")
              .select("id, lista_id, etapa_id, categoria_pendente, titulo, pessoa_id")
              .in("lista_id", ids)
              .limit(5000),
          ) as { id: string; lista_id: string; etapa_id: string; categoria_pendente: boolean; titulo: string; pessoa_id: string | null }[]
        ).map((n) => ({ ...n, etapa_nome: etapas.get(n.etapa_id) ?? "" }))
      : [];
    const naFila = ids.length
      ? (checar(
          await db.from("crm_acoes_propostas").select("negocio_id").eq("tipo", "prospeccao").in("status", ["pendente", "aprovada"]).limit(2000),
        ) as { negocio_id: string }[])
      : [];
    const fila = new Set(naFila.map((f) => f.negocio_id));

    const pendentes = negs.filter((n) => n.categoria_pendente);
    const pessoas = pendentes.length
      ? (checar(
          await db.from("crm_pessoas").select("id, nome, instagram, seguidores_instagram").in("id", pendentes.map((p) => p.pessoa_id).filter(Boolean) as string[]),
        ) as { id: string; nome: string; instagram: string | null; seguidores_instagram: number | null }[])
      : [];
    const pes = new Map(pessoas.map((p) => [p.id, p]));
    const nomeLista = new Map(listas.map((l) => [l.id, l.nome]));

    const { data: wa } = await db.from("crm_integracoes").select("ativo, detalhes").eq("nome", "whatsapp_oficial").maybeSingle();

    return {
      listas: listas.map((l) => {
        const ns = negs.filter((n) => n.lista_id === l.id);
        const conta = (f: (n: (typeof ns)[number]) => boolean) => ns.filter(f).length;
        return {
          ...l,
          funil: {
            novo: conta((n) => n.etapa_nome === "Novo" && !n.categoria_pendente && !fila.has(n.id)),
            na_fila: conta((n) => fila.has(n.id)),
            contatado: conta((n) => n.etapa_nome === "Contatado"),
            respondeu: conta((n) => n.etapa_nome === "Respondeu"),
            avancou: conta((n) => !["Novo", "Contatado", "Respondeu", "Sem resposta", "Remarketing", "Perdido"].includes(n.etapa_nome)),
            aguardando_decisao: conta((n) => n.categoria_pendente),
          },
        };
      }),
      decisoes: pendentes.slice(0, 100).map((n) => {
        const p = n.pessoa_id ? pes.get(n.pessoa_id) : undefined;
        return {
          negocio_id: n.id,
          titulo: n.titulo,
          pessoa: p?.nome ?? null,
          instagram: p?.instagram ?? null,
          seguidores: p?.seguidores_instagram ?? null,
          lista: nomeLista.get(n.lista_id) ?? "",
        };
      }),
      whatsapp: wa
        ? {
            ativo: !!wa.ativo,
            numero: (wa.detalhes as { numero?: string } | null)?.numero ?? null,
            erro: (wa.detalhes as { erro?: string } | null)?.erro ?? null,
          }
        : null,
    };
  });

export const criarLista = createServerFn({ method: "POST" })
  .middleware([requireCrmAccess])
  .inputValidator((input: { nome: string; arquivo?: string | null; canal_preferido?: string }) => ({
    nome: obrigatorio(input?.nome, "o nome da lista", 120),
    arquivo: input?.arquivo ? String(input.arquivo).slice(0, 200) : null,
    canal_preferido: ["auto", "instagram", "email", "whatsapp"].includes(String(input?.canal_preferido)) ? String(input.canal_preferido) : "auto",
  }))
  .handler(async ({ data, context }) => {
    const l = checar(await context.db.from("crm_listas_prospeccao").insert(data).select("id").single()) as { id: string };
    return { id: l.id };
  });

export type ResultadoImportacao = {
  novos: number;
  existentes: number;
  ignorados: number;
  linhas: { linha: string; nome?: string | null; situacao: string; motivo?: string | null }[];
};

export const importarLote = createServerFn({ method: "POST" })
  .middleware([requireCrmAccess])
  .inputValidator((input: { lista_id: string; linhas: LinhaLead[] }) => {
    if (!Array.isArray(input?.linhas) || input.linhas.length > 500) throw new Error("Envie até 500 linhas por vez.");
    const campos = ["nome", "empresa", "instagram", "whatsapp", "email", "site", "seguidores", "cargo", "gancho"] as const;
    return {
      lista_id: uuidObrigatorio(input?.lista_id, "a lista"),
      linhas: input.linhas.map((l) => {
        const o: Record<string, string | number> = { _linha: Number(l._linha) || 0 };
        for (const c of campos) if (l[c]) o[c] = String(l[c]).slice(0, 500);
        return o;
      }),
    };
  })
  .handler(async ({ data, context }): Promise<ResultadoImportacao> => {
    const r = checar(await context.db.rpc("crm_importar_leads", { p_lista: data.lista_id, p_linhas: data.linhas })) as ResultadoImportacao;
    return r;
  });

export const mudarStatusLista = createServerFn({ method: "POST" })
  .middleware([requireCrmAccess])
  .inputValidator((input: { id: string; status: "ativa" | "pausada" | "encerrada" }) => {
    if (!["ativa", "pausada", "encerrada"].includes(input?.status)) throw new Error("Status inválido.");
    return { id: uuidObrigatorio(input?.id, "a lista"), status: input.status };
  })
  .handler(async ({ data, context }) => {
    checar(await context.db.from("crm_listas_prospeccao").update({ status: data.status }).eq("id", data.id));
    return { ok: true };
  });

export const decidirCategoria = createServerFn({ method: "POST" })
  .middleware([requireCrmAccess])
  .inputValidator((input: { negocio_id: string; categoria: "pago" | "cortesia" }) => {
    if (!["pago", "cortesia"].includes(input?.categoria)) throw new Error("Categoria inválida.");
    return { negocio_id: uuidObrigatorio(input?.negocio_id, "o negócio"), categoria: input.categoria };
  })
  .handler(async ({ data, context }) => {
    if (!context.isAdmin) throw new Error("Só o Henrique decide entre pago e cortesia.");
    checar(await context.db.rpc("crm_decidir_categoria", { p_negocio: data.negocio_id, p_categoria: data.categoria }));
    return { ok: true };
  });
