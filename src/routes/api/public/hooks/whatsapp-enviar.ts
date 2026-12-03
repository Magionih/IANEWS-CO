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
    .select("id, status, canal, destino, pessoa_id, mensagens, bloqueios")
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
  const { data: aberta } = await db.rpc("crm_whatsapp_janela_aberta", { p_pessoa: a.pessoa_id });
  if (!aberta) return devolver("fora da janela de 24 h da Meta. Envie pelo celular; o CRM registra sozinho.");

  try {
    const { enviarTexto } = await import("@/lib/whatsapp/ycloud.server");
    for (const m of (a.mensagens as string[]).filter((x) => x.trim())) {
      await enviarTexto(a.destino, m);
    }
  } catch (err) {
    return devolver(`a API recusou (${err instanceof Error ? err.message.slice(0, 160) : "erro"}).`);
  }
  const { error } = await db.rpc("crm_acao_enviada", { p_id: id, p_mensagens: null });
  if (error) console.error("[whatsapp-enviar] registro falhou", error.message);
  return Response.json({ ok: true, enviadas: (a.mensagens as string[]).length });
}

export const Route = createFileRoute("/api/public/hooks/whatsapp-enviar")({
  server: { handlers: { POST: ({ request }) => handle(request) } },
});
