import { createServerFn } from "@tanstack/react-start";

import { checar, requireCrmAccess, texto, uuid, uuidObrigatorio } from "./access";
import {
  PLANOS,
  pendenciasContrato,
  totais,
  type DadosContrato,
  type FormaPagamento,
  type MomentoPagamento,
  type PlanoContrato,
} from "./contrato-modelo";

/* Agente de Fechamento no CRM: contrato nº 004/2026 preenchido, aprovação do Henrique (P03),
   links de pagamento do Asaas (criados pelo site quando o contrato é aprovado) e notas fiscais a emitir.
   As regras críticas (cortesia sem contrato, só admin aprova, contrato enviado não muda) ficam no banco. */

export type ContratoLinha = {
  id: string;
  numero: number | null;
  ano: number;
  status: "rascunho" | "aprovado" | "pronto" | "enviado" | "assinado" | "pago" | "cancelado" | "erro";
  negocio_id: string | null;
  pessoa_id: string | null;
  empresa_id: string | null;
  dados: DadosContrato;
  plano: PlanoContrato | null;
  valor_total: number;
  valor_pix: number | null;
  forma_pagamento: FormaPagamento | null;
  parcelas: number;
  link_pix: string | null;
  link_cartao: string | null;
  erro: string | null;
  vence_em: string | null;
  aprovado_em: string | null;
  enviado_em: string | null;
  assinado_em: string | null;
  pago_em: string | null;
  created_at: string;
  negocio_titulo: string | null;
  pessoa_nome: string | null;
};

export type NotaFiscal = {
  id: string;
  negocio_id: string | null;
  contrato_id: string | null;
  tomador: Partial<DadosContrato>;
  valor: number;
  forma: string | null;
  descricao: string;
  aliquota: number;
  status: "a_emitir" | "emitida" | "enviada" | "cancelada";
  numero: string | null;
  created_at: string;
  emitida_em: string | null;
};

export type NegocioFechamento = {
  id: string;
  titulo: string;
  etapa_oficial: string | null;
  categoria: string | null;
  pessoa_id: string | null;
  empresa_id: string | null;
  pessoa_nome: string | null;
  empresa_nome: string | null;
  email: string | null;
  whatsapp: string | null;
  instagram: string | null;
  site: string | null;
  valor_proposto: number | null;
};

export type PainelFechamento = {
  contratos: ContratoLinha[];
  notas: NotaFiscal[];
  negocios: NegocioFechamento[];
};

export const painelFechamento = createServerFn({ method: "GET" })
  .middleware([requireCrmAccess])
  .handler(async ({ context }): Promise<PainelFechamento> => {
    const { db } = context;
    const desde = new Date(Date.now() - 120 * 86400_000).toISOString();
    const [contratos, notas, negocios] = await Promise.all([
      db.from("crm_contratos").select("*").gte("created_at", desde).order("created_at", { ascending: false }).limit(150),
      db.from("crm_notas_a_emitir").select("*").neq("status", "cancelada").order("created_at", { ascending: false }).limit(100),
      db
        .from("crm_negocios")
        .select("id, titulo, etapa_oficial, categoria, pessoa_id, empresa_id, valor_proposto")
        .eq("ativo", true)
        .eq("categoria", "pago")
        .in("etapa_oficial", ["E02", "E03", "E04", "E05", "L1"])
        .order("updated_at", { ascending: false })
        .limit(300),
    ]);
    const cs = checar(contratos) as Omit<ContratoLinha, "negocio_titulo" | "pessoa_nome">[];
    const ns = checar(negocios) as Omit<NegocioFechamento, "pessoa_nome" | "empresa_nome" | "email" | "whatsapp" | "instagram" | "site">[];

    const pessoasIds = [...new Set([...cs.map((c) => c.pessoa_id), ...ns.map((n) => n.pessoa_id)].filter(Boolean))] as string[];
    const empresasIds = [...new Set(ns.map((n) => n.empresa_id).filter(Boolean))] as string[];
    const negIds = [...new Set(cs.map((c) => c.negocio_id).filter(Boolean))] as string[];
    const [ps, es, nt] = await Promise.all([
      pessoasIds.length
        ? db.from("crm_pessoas").select("id, nome, email, whatsapp, instagram").in("id", pessoasIds)
        : Promise.resolve({ data: [], error: null }),
      empresasIds.length
        ? db.from("crm_empresas").select("id, nome, site, instagram").in("id", empresasIds)
        : Promise.resolve({ data: [], error: null }),
      negIds.length ? db.from("crm_negocios").select("id, titulo").in("id", negIds) : Promise.resolve({ data: [], error: null }),
    ]);
    const pessoa = new Map((checar(ps) as { id: string; nome: string; email: string | null; whatsapp: string | null; instagram: string | null }[]).map((p) => [p.id, p]));
    const empresa = new Map((checar(es) as { id: string; nome: string; site: string | null; instagram: string | null }[]).map((e) => [e.id, e]));
    const titulo = new Map((checar(nt) as { id: string; titulo: string }[]).map((n) => [n.id, n.titulo]));

    return {
      contratos: cs.map((c) => ({
        ...c,
        valor_total: Number(c.valor_total),
        valor_pix: c.valor_pix == null ? null : Number(c.valor_pix),
        negocio_titulo: c.negocio_id ? (titulo.get(c.negocio_id) ?? null) : null,
        pessoa_nome: c.pessoa_id ? (pessoa.get(c.pessoa_id)?.nome ?? null) : null,
      })),
      notas: (checar(notas) as NotaFiscal[]).map((n) => ({ ...n, valor: Number(n.valor), aliquota: Number(n.aliquota) })),
      negocios: ns.map((n) => {
        const p = n.pessoa_id ? pessoa.get(n.pessoa_id) : undefined;
        const e = n.empresa_id ? empresa.get(n.empresa_id) : undefined;
        return {
          ...n,
          pessoa_nome: p?.nome ?? null,
          empresa_nome: e?.nome ?? null,
          email: p?.email ?? null,
          whatsapp: p?.whatsapp ?? null,
          instagram: p?.instagram ?? e?.instagram ?? null,
          site: e?.site ?? null,
        };
      }),
    };
  });

/* ---------- Receita (CNPJ) e CEP ---------- */

export type DadosCnpj = {
  nome: string;
  nome_fantasia: string | null;
  natureza: string | null;
  endereco: string;
  cep: string;
  cidade: string;
  uf: string;
  email: string | null;
  situacao: string | null;
};

function titulo(s: string | null | undefined): string {
  return (s ?? "")
    .toLowerCase()
    .replace(/(^|\s|\/|-)(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
    .replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (m) => m.toLowerCase());
}

export const consultarCnpj = createServerFn({ method: "POST" })
  .middleware([requireCrmAccess])
  .inputValidator((input: { cnpj: string }) => {
    const c = String(input?.cnpj ?? "").replace(/\D+/g, "");
    if (c.length !== 14) throw new Error("CNPJ precisa de 14 dígitos.");
    return { cnpj: c };
  })
  .handler(async ({ data }): Promise<DadosCnpj> => {
    const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${data.cnpj}`, {
      headers: { "user-agent": "ianews-crm" },
      signal: AbortSignal.timeout(12_000),
    }).catch(() => null);
    if (!res || !res.ok) throw new Error("Não consegui consultar a Receita agora. Preencha à mão ou tente de novo.");
    const j = (await res.json()) as Record<string, any>;
    const natureza = String(j.natureza_juridica ?? "")
      .replace(/^\d{3}-\d\s*-\s*/, "")
      .trim()
      .toLowerCase();
    const partes = [
      [titulo(j.descricao_tipo_de_logradouro), titulo(j.logradouro)].filter(Boolean).join(" "),
      j.numero ? `nº ${j.numero}` : null,
      j.complemento ? titulo(j.complemento) : null,
      j.bairro ? `Bairro ${titulo(j.bairro)}` : null,
    ].filter(Boolean);
    return {
      nome: String(j.razao_social ?? "").trim(),
      nome_fantasia: j.nome_fantasia ? titulo(j.nome_fantasia) : null,
      natureza: natureza || null,
      endereco: partes.join(", "),
      cep: String(j.cep ?? "").replace(/\D+/g, ""),
      cidade: titulo(j.municipio),
      uf: String(j.uf ?? "").toUpperCase(),
      email: j.email ? String(j.email).toLowerCase() : null,
      situacao: j.descricao_situacao_cadastral ?? null,
    };
  });

export const consultarCep = createServerFn({ method: "POST" })
  .middleware([requireCrmAccess])
  .inputValidator((input: { cep: string }) => {
    const c = String(input?.cep ?? "").replace(/\D+/g, "");
    if (c.length !== 8) throw new Error("CEP precisa de 8 dígitos.");
    return { cep: c };
  })
  .handler(async ({ data }) => {
    const res = await fetch(`https://viacep.com.br/ws/${data.cep}/json/`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
    const j = res?.ok ? ((await res.json()) as Record<string, any>) : null;
    if (!j || j.erro) throw new Error("CEP não encontrado.");
    return {
      logradouro: String(j.logradouro ?? ""),
      bairro: String(j.bairro ?? ""),
      cidade: String(j.localidade ?? ""),
      uf: String(j.uf ?? "").toUpperCase(),
    };
  });

/* ---------- Contrato ---------- */

const PLANOS_OK = Object.keys(PLANOS) as PlanoContrato[];
const FORMAS: FormaPagamento[] = ["pix_ou_cartao", "pix", "cartao"];
const MOMENTOS: MomentoPagamento[] = ["antecipado", "apos_previa"];

function normalizar(d: Partial<DadosContrato>): DadosContrato {
  const num = (v: unknown) => {
    const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/\./g, "").replace(",", "."));
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
  };
  const plano = PLANOS_OK.includes(d.plano as PlanoContrato) ? (d.plano as PlanoContrato) : "materia";
  const dados: DadosContrato = {
    numero: null,
    ano: Number(String(d.data ?? "").slice(0, 4)) || new Date().getFullYear(),
    data: /^\d{4}-\d{2}-\d{2}$/.test(String(d.data ?? "")) ? String(d.data) : new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10),
    tipo_parte: d.tipo_parte === "pf" ? "pf" : "pj",
    nome: texto(d.nome, 200) ?? "",
    nome_fantasia: texto(d.nome_fantasia, 120),
    natureza: texto(d.natureza, 120),
    documento: String(d.documento ?? "").replace(/\D+/g, "").slice(0, 14),
    inscricao_municipal: texto(d.inscricao_municipal, 40),
    endereco: texto(d.endereco, 300) ?? "",
    cep: String(d.cep ?? "").replace(/\D+/g, "").slice(0, 8),
    cidade: texto(d.cidade, 80) ?? "",
    uf: (texto(d.uf, 2) ?? "").toUpperCase(),
    email: texto(d.email, 200)?.toLowerCase() ?? null,
    telefone: texto(d.telefone, 40),
    representante: texto(d.representante, 160),
    genero: d.genero === "f" ? "f" : "m",
    profissao: texto(d.profissao, 160),
    plano,
    conteudo: texto(d.conteudo, 1500),
    periodo_dias: d.periodo_dias ? Math.min(Math.max(Math.round(Number(d.periodo_dias)), 1), 365) : null,
    instagrams: (Array.isArray(d.instagrams) ? d.instagrams : [])
      .map((s) => String(s).trim().replace(/^@/, ""))
      .filter((s) => /^[A-Za-z0-9._]{2,30}$/.test(s))
      .slice(0, 4),
    site: texto(d.site, 200),
    valor_tabela: num(d.valor_tabela),
    desconto: num(d.desconto),
    forma_pagamento: FORMAS.includes(d.forma_pagamento as FormaPagamento) ? (d.forma_pagamento as FormaPagamento) : "pix_ou_cartao",
    parcelas: Math.min(Math.max(Math.round(Number(d.parcelas) || 6), 1), 12),
    desconto_pix: d.desconto_pix !== false,
    momento_pagamento: MOMENTOS.includes(d.momento_pagamento as MomentoPagamento) ? (d.momento_pagamento as MomentoPagamento) : "antecipado",
    condicoes_especiais: texto(d.condicoes_especiais, 1500),
  };
  return dados;
}

export const salvarContrato = createServerFn({ method: "POST" })
  .middleware([requireCrmAccess])
  .inputValidator((input: { id?: string | null; negocio_id?: string | null; dados: Partial<DadosContrato> }) => ({
    id: uuid(input?.id),
    negocio_id: uuid(input?.negocio_id),
    dados: normalizar(input?.dados ?? {}),
  }))
  .handler(async ({ data, context }) => {
    const { db } = context;
    const falta = pendenciasContrato(data.dados);
    if (falta.length) throw new Error(`Falta: ${falta.join(", ")}.`);
    const t = totais(data.dados);
    let pessoa_id: string | null = null;
    let empresa_id: string | null = null;
    if (data.negocio_id) {
      const n = checar(
        await db.from("crm_negocios").select("pessoa_id, empresa_id, categoria").eq("id", data.negocio_id).maybeSingle(),
      ) as { pessoa_id: string | null; empresa_id: string | null; categoria: string | null } | null;
      if (!n) throw new Error("Negócio não encontrado.");
      if (n.categoria === "cortesia") throw new Error("Cortesia não recebe contrato nem cobrança (regra P02).");
      pessoa_id = n.pessoa_id;
      empresa_id = n.empresa_id;
    }
    const linha = {
      negocio_id: data.negocio_id,
      pessoa_id,
      empresa_id,
      dados: data.dados,
      ano: data.dados.ano,
      plano: data.dados.plano,
      valor_total: t.total,
      valor_pix: data.dados.forma_pagamento === "cartao" ? null : t.pix,
      forma_pagamento: data.dados.forma_pagamento,
      parcelas: t.parcelas,
    };
    if (data.id) {
      const atual = checar(await db.from("crm_contratos").select("status").eq("id", data.id).maybeSingle()) as { status: string } | null;
      if (!atual) throw new Error("Contrato não encontrado.");
      if (!["rascunho", "erro"].includes(atual.status)) throw new Error("Só dá para editar contrato em rascunho. Cancele e gere outro.");
      checar(await db.from("crm_contratos").update({ ...linha, status: "rascunho" }).eq("id", data.id));
      return { id: data.id };
    }
    const novo = checar(await db.from("crm_contratos").insert(linha).select("id").single()) as { id: string };
    return { id: novo.id };
  });

export const aprovarContrato = createServerFn({ method: "POST" })
  .middleware([requireCrmAccess])
  .inputValidator((input: { id: string }) => ({ id: uuidObrigatorio(input?.id, "o contrato") }))
  .handler(async ({ data, context }) => {
    if (!context.isAdmin) throw new Error("Só o Henrique (admin) aprova contrato e link de pagamento.");
    const c = checar(
      await context.db.from("crm_contratos").select("status, dados").eq("id", data.id).maybeSingle(),
    ) as { status: string; dados: DadosContrato } | null;
    if (!c) throw new Error("Contrato não encontrado.");
    const falta = pendenciasContrato(c.dados);
    if (falta.length) throw new Error(`Falta: ${falta.join(", ")}.`);
    checar(await context.db.from("crm_contratos").update({ status: "aprovado" }).eq("id", data.id));
    return { ok: true };
  });

export const mudarStatusContrato = createServerFn({ method: "POST" })
  .middleware([requireCrmAccess])
  .inputValidator((input: { id: string; status: "assinado" | "cancelado" | "enviado" }) => {
    if (!["assinado", "cancelado", "enviado"].includes(input?.status)) throw new Error("Status inválido.");
    return { id: uuidObrigatorio(input?.id, "o contrato"), status: input.status };
  })
  .handler(async ({ data, context }) => {
    const permitidos: Record<string, string[]> = {
      enviado: ["pronto"],
      assinado: ["enviado", "pronto", "pago"],
      cancelado: ["rascunho", "erro", "aprovado", "pronto", "enviado", "assinado"],
    };
    const c = checar(await context.db.from("crm_contratos").select("status").eq("id", data.id).maybeSingle()) as { status: string } | null;
    if (!c) throw new Error("Contrato não encontrado.");
    if (!permitidos[data.status].includes(c.status)) throw new Error(`Não dá para marcar como ${data.status} um contrato ${c.status}.`);
    // Pago e assinado: guarda a data da assinatura sem perder o "pago"
    const mudanca = data.status === "assinado" && c.status === "pago" ? { assinado_em: new Date().toISOString() } : { status: data.status };
    checar(await context.db.from("crm_contratos").update(mudanca).eq("id", data.id));
    return { ok: true };
  });

export const marcarNotaFiscal = createServerFn({ method: "POST" })
  .middleware([requireCrmAccess])
  .inputValidator((input: { id: string; status: "emitida" | "enviada" | "cancelada"; numero?: string | null; chave?: string | null }) => {
    if (!["emitida", "enviada", "cancelada"].includes(input?.status)) throw new Error("Status inválido.");
    const chave = String(input?.chave ?? "").replace(/\D+/g, "");
    if (chave && chave.length !== 50 && chave.length !== 44) throw new Error("A chave de acesso da NFS-e tem 50 dígitos.");
    return { id: uuidObrigatorio(input?.id, "a nota"), status: input.status, numero: texto(input?.numero, 40), chave: chave || null };
  })
  .handler(async ({ data, context }) => {
    const { db } = context;
    const agora = new Date().toISOString();
    const nota = checar(
      await db.from("crm_notas_a_emitir").select("id, negocio_id, tomador, valor, status, nota_fiscal_id").eq("id", data.id).maybeSingle(),
    ) as { id: string; negocio_id: string | null; tomador: Partial<DadosContrato>; valor: number; status: string; nota_fiscal_id: string | null } | null;
    if (!nota) throw new Error("Nota não encontrada.");
    const mud: Record<string, unknown> = { status: data.status };

    if (data.status === "emitida") {
      // A nota emitida entra no registro do Financeiro (crm_notas_fiscais, só admin)
      if (!context.isAdmin) throw new Error("Só o Henrique (admin) registra a nota emitida.");
      if (!data.numero) throw new Error("Informe o número da nota.");
      let empresaId: string | null = null;
      if (nota.negocio_id) {
        const n = checar(await db.from("crm_negocios").select("empresa_id").eq("id", nota.negocio_id).maybeSingle()) as { empresa_id: string | null } | null;
        empresaId = n?.empresa_id ?? null;
      }
      const t = nota.tomador ?? {};
      const cliente = [t.nome_fantasia || t.nome, t.tipo_parte === "pj" && t.representante ? `(${t.representante})` : null].filter(Boolean).join(" ") || "Cliente";
      if (!nota.nota_fiscal_id) {
        const reg = checar(
          await db
            .from("crm_notas_fiscais")
            .insert({
              numero: data.numero,
              negocio_id: nota.negocio_id,
              empresa_id: empresaId,
              cliente,
              valor: Number(nota.valor),
              data: new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10),
              chave: data.chave,
              pagamento_confirmado: true,
              created_by: context.userId,
            })
            .select("id")
            .single(),
        ) as { id: string };
        mud.nota_fiscal_id = reg.id;
      }
      mud.numero = data.numero;
      mud.emitida_em = agora;
      if (nota.negocio_id) checar(await db.from("crm_negocios").update({ nf_numero: data.numero }).eq("id", nota.negocio_id));
    }
    if (data.status === "enviada") mud.enviada_em = agora;
    checar(await db.from("crm_notas_a_emitir").update(mud).eq("id", data.id));
    return { ok: true };
  });
