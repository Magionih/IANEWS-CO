import { createFileRoute } from "@tanstack/react-router";

import { cronUnauthorized, readJson } from "@/lib/cron-auth.server";

/* Envio pela API oficial (YCloud) de uma ação aprovada em Aprovações ("Enviar pelo WhatsApp").
   O banco chama esta rota quando a ação passa para "aprovada" no canal WhatsApp.
   Regra da Meta: texto livre só dentro de 24 horas da última mensagem do lead. Fora disso, a ação
   volta para a fila com o aviso, e a equipe envia pelo celular (o eco registra no CRM sozinho). */

const UUID = /^[0-9a-f-]{36}$/i;

async function handle(request: Request) {
  const denied = await cronUnauthorized(request);
  if (denied) return denied;
  const body = await readJson<{ acao_id?: string }>(request).catch(() => ({}) as { acao_id?: string });
  const id = body.acao_id ?? "";
  if (!UUID.test(id)) return Response.json({ ok: false, error: "acao_id inválido" }, { status: 400 });

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as any;
  const { data: a } = await db
    .from("crm_acoes_propostas")
    .select("id, status, canal, destino, pessoa_id, mensagens, bloqueios, arquivo")
    .eq("id", id)
    .maybeSingle();
  if (!a || a.status !== "aprovada" || a.canal !== "whatsapp") return Response.json({ ok: true, ignorado: a?.status ?? "não encontrada" });

  const devolver = async (motivo: string) => {
    await db
      .from("crm_acoes_propostas")
      .update({ status: "pendente", bloqueios: [...((a.bloqueios as string[]) ?? []).filter((b) => !b.startsWith("Envio:")), `Envio: ${motivo}`] })
      .eq("id", id);
    return Response.json({ ok: false, motivo });
  };

  if (!a.destino) return devolver("o lead não tem WhatsApp no CRM.");
  // Antes da ativação oficial, a API só envia para os contatos de teste.
  const { operacaoComercial } = await import("@/lib/agentes/fila.server");
  const op = await operacaoComercial(db);
  if (!op.permite(a.pessoa_id)) {
    return devolver(
      op.modo === "desligada"
        ? "a operação comercial está desligada. Ative em Aprovações."
        : "modo teste: a API só envia para os contatos de teste até a ativação oficial em Aprovações.",
    );
  }
  const { data: aberta } = await db.rpc("crm_whatsapp_janela_aberta", { p_pessoa: a.pessoa_id });
  if (!aberta) return devolver("fora da janela de 24 h da Meta. Envie pelo celular; o CRM registra sozinho.");

  // Arquivo da ação (apresentação, planos, briefing...): sai pela API só se houver PDF público ligado
  // em auto_config.whatsapp_arquivos. Sem ele, nada é enviado: a equipe manda pelo celular, na ordem certa.
  // O PDF fica no bucket privado "materiais" e sai por um link assinado de 30 minutos (valores não ficam públicos).
  let doc: { url: string; nome: string } | null = null;
  if (a.arquivo) {
    const chave = String(a.arquivo).startsWith("contrato:") ? "contrato" : String(a.arquivo);
    if (chave === "contrato") return devolver("o PDF do contrato vai junto: envie pelo celular (imprima em Fechamento).");
  }
  if (a.arquivo && /^https:\/\//.test(String(a.arquivo))) {
    // Arquivo já público (ex.: PDF da prévia): vai direto, com o nome do próprio arquivo
    const url = String(a.arquivo);
    doc = { url, nome: decodeURIComponent(url.split("/").pop() ?? "IA News.pdf").replace(/-/g, " ").replace(/^Previa /, "Prévia ") };
  } else if (a.arquivo) {
    const chave = String(a.arquivo).startsWith("contrato:") ? "contrato" : String(a.arquivo);
    const { data: cfg } = await db.from("auto_config").select("valor").eq("chave", "whatsapp_arquivos").maybeSingle();
    const item = (cfg?.valor as Record<string, { caminho?: string; nome?: string }> | null)?.[chave];
    if (!item?.caminho) return devolver(`o arquivo "${chave}" não está ligado ao WhatsApp oficial. Envie pelo celular.`);
    const { data: s } = await db.storage.from("materiais").createSignedUrl(item.caminho, 1800);
    if (!s?.signedUrl) return devolver(`o PDF "${item.caminho}" não está no Storage (bucket materiais). Envie pelo celular.`);
    doc = { url: s.signedUrl, nome: item.nome ?? `IA News - ${chave}.pdf` };
  }

  const ids: string[] = [];
  try {
    const { enviarDocumento, enviarTexto } = await import("@/lib/whatsapp/ycloud.server");
    for (const m of (a.mensagens as string[]).filter((x) => x.trim())) {
      const r = await enviarTexto(a.destino, m);
      ids.push(...[r.id, r.wamid].filter(Boolean).map(String));
    }
    if (doc) {
      const r = await enviarDocumento(a.destino, doc.url, doc.nome);
      ids.push(...[r.id, r.wamid].filter(Boolean).map(String));
    }
  } catch (err) {
    return devolver(`a API recusou (${err instanceof Error ? err.message.slice(0, 160) : "erro"}).`);
  }
  // Guarda os ids da YCloud: se a Meta recusar depois (status "failed"), a ação volta para a equipe
  if (ids.length) await db.from("crm_acoes_propostas").update({ wa_ids: ids }).eq("id", id);
  const { error } = await db.rpc("crm_acao_enviada", { p_id: id, p_mensagens: null });
  if (error) console.error("[whatsapp-enviar] registro falhou", error.message);
  return Response.json({ ok: true, enviadas: (a.mensagens as string[]).length });
}

export const Route = createFileRoute("/api/public/hooks/whatsapp-enviar")({
  server: { handlers: { POST: ({ request }) => handle(request) } },
});
