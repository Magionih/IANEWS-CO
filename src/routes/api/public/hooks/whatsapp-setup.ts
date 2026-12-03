import { createFileRoute } from "@tanstack/react-router";

import { cronUnauthorized } from "@/lib/cron-auth.server";
import { EVENTOS_WEBHOOK, numeroOficial, URL_WEBHOOK, ycloud, ycloudKey } from "@/lib/whatsapp/ycloud.server";

/* Liga o WhatsApp oficial (YCloud) ao CRM. Só roda com o token de rotina (o Henrique dispara pelo
   SQL Editor: select call_site_hook('/api/public/hooks/whatsapp-setup')).
   1. Confere a chave e o número na YCloud.
   2. Recria o webhook da IA News com os eventos de mensagem recebida, eco do celular e status.
   3. Guarda o segredo de assinatura (só o servidor lê) e marca a integração como ativa no CRM.
   Ninguém vê nem digita o segredo. */

async function handle(request: Request) {
  const denied = await cronUnauthorized(request);
  if (denied) return denied;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as any;
  const registrar = async (ativo: boolean, detalhes: Record<string, unknown>) =>
    db.from("crm_integracoes").upsert({ nome: "whatsapp_oficial", ativo, detalhes, atualizado_em: new Date().toISOString() });

  if (!ycloudKey()) {
    await registrar(false, { erro: "Falta a variável YCLOUD_API_KEY na Vercel." });
    return Response.json({ ok: false, error: "YCLOUD_API_KEY ausente." }, { status: 500 });
  }
  const numero = numeroOficial();
  if (!numero) {
    await registrar(false, { erro: "Falta a variável YCLOUD_WHATSAPP_NUMERO na Vercel." });
    return Response.json({ ok: false, error: "YCLOUD_WHATSAPP_NUMERO ausente." }, { status: 500 });
  }
  try {
    // 1. O número está na conta?
    const nums = await ycloud<{ items?: { phoneNumber?: string; displayPhoneNumber?: string; status?: string; qualityRating?: string }[] }>(
      "/whatsapp/phoneNumbers?limit=100",
    );
    const alvo = (nums.items ?? []).find((n) => String(n.phoneNumber ?? "").replace(/\D/g, "") === numero.replace(/\D/g, ""));
    if (!alvo) {
      const lista = (nums.items ?? []).map((n) => n.phoneNumber).join(", ") || "nenhum";
      await registrar(false, { erro: `O número ${numero} não está na conta da YCloud (números: ${lista}).` });
      return Response.json({ ok: false, error: "número não encontrado", numeros: lista }, { status: 400 });
    }

    // 2. Recria o webhook da IA News (o segredo só vem na criação)
    const eps = await ycloud<{ items?: { id: string; url: string }[] }>("/webhookEndpoints?limit=100");
    for (const e of (eps.items ?? []).filter((e) => e.url === URL_WEBHOOK)) {
      await ycloud(`/webhookEndpoints/${e.id}`, { method: "DELETE" });
    }
    const novo = await ycloud<{ id: string; secret: string }>("/webhookEndpoints", {
      method: "POST",
      body: { url: URL_WEBHOOK, enabledEvents: [...EVENTOS_WEBHOOK], description: "IA News · CRM (mensagens e ecos do celular)", status: "active" },
    });
    if (!novo?.secret) throw new Error("A YCloud não devolveu o segredo do webhook.");

    // 3. Guarda o segredo e liga a integração
    const { error } = await db
      .from("integracoes_segredos")
      .upsert({ nome: "ycloud_webhook", valor: novo.secret, atualizado_em: new Date().toISOString() });
    if (error) throw new Error(error.message);
    await registrar(true, {
      provedor: "ycloud",
      numero,
      status_numero: alvo.status ?? null,
      qualidade: alvo.qualityRating ?? null,
      webhook_id: novo.id,
      eventos: EVENTOS_WEBHOOK,
    });
    return Response.json({ ok: true, numero, status_numero: alvo.status ?? null, webhook: novo.id, eventos: EVENTOS_WEBHOOK });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await registrar(false, { erro: message.slice(0, 300) });
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}

export const Route = createFileRoute("/api/public/hooks/whatsapp-setup")({
  server: { handlers: { GET: ({ request }) => handle(request), POST: ({ request }) => handle(request) } },
});
