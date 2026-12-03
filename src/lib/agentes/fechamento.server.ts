/* Agente de Fechamento (fase 2 da especificação).
   O banco chama /api/public/hooks/fechamento quando o Henrique aprova um contrato no CRM. Aqui:
   1. confere a categoria (cortesia nunca recebe cobrança, P02);
   2. cria os links no Asaas (Pix com 5% de desconto e cartão em até 6x sem juros), com o id do
      pagamento como referência externa, e grava em auto_pagamentos;
   3. põe na fila de Aprovações o cartão com o texto do financeiro (P03), que a Renata envia junto
      com o PDF do contrato. "Enviei" no cartão marca o contrato como enviado (gatilho no banco).
   Na baixa, o webhook do Asaas chama baixarPagamentoCrm. */

import { asaas, asaasKey } from "@/lib/asaas.server";

import { saudacao, verificarMensagens } from "./regras";
import { primeiroNome } from "./scripts";

type Db = any;

async function db(): Promise<Db> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as Db;
}

const OBJETO: Record<string, string> = {
  materia: "da sua matéria",
  presenca: "do seu Plano Presença",
  autoridade: "do seu Plano Autoridade",
  patrocinio: "do seu Plano Patrocínio",
  personalizado: "do seu pacote",
};

type Contrato = {
  id: string;
  numero: number | null;
  ano: number;
  status: string;
  negocio_id: string | null;
  pessoa_id: string | null;
  plano: string | null;
  dados: Record<string, any>;
  valor_total: number;
  valor_pix: number | null;
  forma_pagamento: "pix_ou_cartao" | "pix" | "cartao" | null;
  parcelas: number;
  link_pix: string | null;
  link_cartao: string | null;
};

type Link = { id: string; url: string };

async function criarLink(d: Db, c: Contrato, tipo: "pix" | "cartao"): Promise<Link> {
  const valor = tipo === "pix" ? Number(c.valor_pix ?? c.valor_total) : Number(c.valor_total);
  const { data: pg, error } = await d
    .from("auto_pagamentos")
    .insert({ negocio_id: c.negocio_id, contrato_id: c.id, valor, gateway: "asaas", tipo_link: tipo })
    .select("id")
    .single();
  if (error) throw new Error(error.message);

  const codigo = c.numero ? `${String(c.numero).padStart(3, "0")}/${c.ano}` : "";
  const cliente = String(c.dados?.nome_fantasia || c.dados?.nome || "Cliente").slice(0, 60);
  try {
    const link = await asaas<Link>("/paymentLinks", {
      method: "POST",
      body: {
        name: `IA News · ${cliente}${tipo === "pix" ? " · Pix" : " · Cartão"}`.slice(0, 100),
        description: `Contrato nº ${codigo}: serviços de publicidade e produção de conteúdo patrocinado na IA News.`.slice(0, 500),
        billingType: tipo === "pix" ? "PIX" : "CREDIT_CARD",
        chargeType: tipo === "pix" ? "DETACHED" : "INSTALLMENT",
        ...(tipo === "cartao" ? { maxInstallmentCount: Math.min(Math.max(c.parcelas || 6, 1), 12) } : {}),
        value: valor,
        dueDateLimitDays: 5,
        externalReference: pg.id,
        notificationEnabled: false,
      },
    });
    await d.from("auto_pagamentos").update({ external_id: link.id, link: link.url }).eq("id", pg.id);
    return link;
  } catch (err) {
    await d.from("auto_pagamentos").delete().eq("id", pg.id);
    throw err;
  }
}

function destinoDa(p: { whatsapp?: string | null; email?: string | null; instagram?: string | null } | null) {
  if (p?.whatsapp) return { canal: "whatsapp", destino: p.whatsapp };
  if (p?.email) return { canal: "email", destino: p.email };
  if (p?.instagram) return { canal: "instagram", destino: `@${p.instagram.replace(/^@/, "")}` };
  return { canal: null, destino: null };
}

/** Texto do financeiro para enviar com o PDF do contrato (sem valores: V01). */
export function mensagensContrato(c: Pick<Contrato, "plano" | "forma_pagamento" | "parcelas" | "link_pix" | "link_cartao">, nome: string, agora = new Date()): string[] {
  const objeto = OBJETO[c.plano ?? ""] ?? "da sua matéria";
  const abertura = `${saudacao(agora)}${nome ? `, ${nome}` : ""}, tudo bem? Aqui é do financeiro da IA News. Segue o contrato ${objeto} para assinatura pelo gov.br.`;
  const parcelas = Math.min(Math.max(c.parcelas || 6, 1), 12);
  const linhas: string[] = [];
  if (c.link_pix) linhas.push(`Pix, com 5% de desconto:\n${c.link_pix}`);
  if (c.link_cartao) linhas.push(`Cartão, em até ${parcelas}x sem juros:\n${c.link_cartao}`);
  const pagamento = linhas.length > 1 ? `Para o pagamento, você escolhe:\n\n${linhas.join("\n\n")}` : `Para o pagamento:\n\n${linhas[0] ?? "[link]"}`;
  return [abertura, pagamento, "Assim que o pagamento for confirmado, a nota fiscal chega por aqui e a sua data fica reservada."];
}

export async function prepararContrato(contratoId: string) {
  const d = await db();
  const { data: c, error } = (await d.from("crm_contratos").select("*").eq("id", contratoId).maybeSingle()) as {
    data: Contrato | null;
    error: any;
  };
  if (error) throw new Error(error.message);
  if (!c) return { ok: false, motivo: "contrato não encontrado" };
  if (!["aprovado", "erro"].includes(c.status)) return { ok: true, ignorado: `status ${c.status}` };

  const falhar = async (motivo: string) => {
    await d.from("crm_contratos").update({ status: "erro", erro: motivo.slice(0, 500) }).eq("id", c.id);
    await d.rpc("crm_notificar", {
      p_tipo: "fechamento",
      p_titulo: "Contrato sem link de pagamento",
      p_corpo: motivo.slice(0, 380),
      p_url: "/fechamento",
      p_publico: "admin",
      p_user: null,
      p_urgente: true,
      p_chave: `contrato-erro:${c.id}:${Date.now()}`,
      p_dados: { contrato_id: c.id },
    });
    return { ok: false, motivo };
  };

  // P02: cortesia nunca recebe cobrança (o banco já recusa; conferência dupla)
  if (c.negocio_id) {
    const { data: n } = await d.from("crm_negocios").select("categoria").eq("id", c.negocio_id).maybeSingle();
    if (n?.categoria === "cortesia") return falhar("Negócio de cortesia não recebe cobrança (P02).");
  }
  if (!asaasKey()) return falhar("ASAAS_API_KEY não está configurada no site.");

  try {
    const forma = c.forma_pagamento ?? "pix_ou_cartao";
    // Reaproveita links já criados (nova tentativa depois de erro)
    const { data: existentes } = await d
      .from("auto_pagamentos")
      .select("tipo_link, link")
      .eq("contrato_id", c.id)
      .eq("status", "pendente");
    const ja = new Map<string, string>(((existentes ?? []) as { tipo_link: string; link: string | null }[]).filter((e) => e.link).map((e) => [e.tipo_link, e.link!]));
    const linkPix = forma !== "cartao" ? (ja.get("pix") ?? (await criarLink(d, c, "pix")).url) : null;
    const linkCartao = forma !== "pix" ? (ja.get("cartao") ?? (await criarLink(d, c, "cartao")).url) : null;

    await d.from("crm_contratos").update({ status: "pronto", link_pix: linkPix, link_cartao: linkCartao, erro: null }).eq("id", c.id);

    const { data: p } = c.pessoa_id
      ? await d.from("crm_pessoas").select("id, nome, whatsapp, email, instagram").eq("id", c.pessoa_id).maybeSingle()
      : { data: null };
    const nome = primeiroNome(p?.nome) || primeiroNome(c.dados?.representante) || (c.dados?.tipo_parte === "pf" ? primeiroNome(c.dados?.nome) : "");
    const msgs = mensagensContrato({ ...c, link_pix: linkPix, link_cartao: linkCartao }, nome);
    const r = verificarMensagens(msgs, { categoria: "pago", exigeSaudacao: true, respondendoAgora: true });
    const { canal, destino } = destinoDa(p);
    const codigo = c.numero ? `${String(c.numero).padStart(3, "0")}/${c.ano}` : "";
    const bloqueios = [
      ...r.violacoes.map((v) => `${v.codigo}: ${v.detalhe}`),
      ...(destino ? [] : ["G01: o lead não tem WhatsApp, e-mail ou Instagram no CRM"]),
      ...(nome ? [] : ["T02: sem o primeiro nome do cliente; confira a saudação"]),
    ];
    const { error: e2 } = await d.from("crm_acoes_propostas").upsert(
      {
        agente: "fechamento",
        tipo: "contrato_link",
        chave: `contrato:${c.id}`,
        negocio_id: c.negocio_id,
        pessoa_id: p?.id ?? null,
        canal,
        destino,
        mensagens: msgs,
        arquivo: `contrato:${c.id}`,
        contexto: `E04 → E05 · Contrato nº ${codigo} · envie o PDF do contrato junto (baixe em Fechamento) · o Henrique aprovou`,
        script: "FE-05",
        regras_verificadas: r.conferidas,
        bloqueios,
        prioridade: 100,
        status: "pendente",
        validade: new Date(Date.now() + 3 * 24 * 3600_000).toISOString(),
      },
      { onConflict: "chave" },
    );
    if (e2) throw new Error(e2.message);
    return { ok: true, link_pix: !!linkPix, link_cartao: !!linkCartao };
  } catch (err) {
    return falhar(`Asaas: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/* ---------- Baixa (webhook do Asaas) ---------- */

const PAGO = new Set(["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED"]);
const ESTORNO = new Set(["PAYMENT_REFUNDED", "PAYMENT_CHARGEBACK_REQUESTED"]);

/** Pagamento de link do CRM: dá baixa (o gatilho do banco faz o resto) e desativa o outro link no Asaas. */
export async function baixarPagamentoCrm(evento: string, payment: Record<string, any>) {
  const status = PAGO.has(evento) ? "pago" : ESTORNO.has(evento) ? "estornado" : null;
  if (!status) return { ok: true, ignorado: evento };
  const d = await db();
  const { data, error } = await d.rpc("auto_pagamento_status", {
    p_ref: String(payment.externalReference ?? ""),
    p_external: payment.paymentLink ?? payment.id ?? null,
    p_status: status,
    p_valor: Number(payment.value ?? 0),
    p_forma: payment.billingType ?? null,
    p_payload: { event: evento, payment },
  });
  if (error) throw new Error(error.message);
  const r = data as { ok?: boolean; id?: string } | null;
  if (status === "pago" && r?.ok && r.id) {
    const { data: pg } = await d.from("auto_pagamentos").select("negocio_id").eq("id", r.id).maybeSingle();
    if (pg?.negocio_id) {
      const { data: outros } = await d
        .from("auto_pagamentos")
        .select("id, external_id")
        .eq("negocio_id", pg.negocio_id)
        .eq("status", "cancelado")
        .neq("id", r.id)
        .not("external_id", "is", null);
      for (const o of (outros ?? []) as { id: string; external_id: string }[]) {
        await asaas(`/paymentLinks/${o.external_id}`, { method: "DELETE" }).catch(() => null);
      }
    }
  }
  return { ok: !!r?.ok, resultado: r };
}
