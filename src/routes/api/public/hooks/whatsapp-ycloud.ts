import { createFileRoute } from "@tanstack/react-router";

import { assinaturaYcloudValida, baixarMidia, numeroOficial, textoDaMensagem, TIPOS_MIDIA } from "@/lib/whatsapp/ycloud.server";

/* Webhook do WhatsApp oficial (YCloud, coexistência). Confere a assinatura YCloud-Signature com o
   segredo criado pela rota whatsapp-setup e registra no CRM, em tempo real:
   - mensagem recebida do lead (whatsapp.inbound_message.received) → mensagem_recebida;
   - mensagem enviada pelo app do celular (whatsapp.smb.message.echoes) → mensagem_enviada.
   Cada mensagem é gravada uma vez (marcador [wa:id]). Uma mensagem recebida acorda o Copiloto. */

let segredoCache: { valor: string | null; em: number } | null = null;

async function segredo(db: any): Promise<string | null> {
  if (segredoCache && Date.now() - segredoCache.em < 5 * 60_000) return segredoCache.valor;
  const { data } = await db.from("integracoes_segredos").select("valor").eq("nome", "ycloud_webhook").maybeSingle();
  segredoCache = { valor: (data?.valor as string) ?? null, em: Date.now() };
  return segredoCache.valor;
}

/** Guarda no CRM (bucket privado whatsapp-midia) a foto, o PDF ou o áudio que o lead mandou.
    Devolve o caminho para a atividade; se falhar, a mensagem entra só com o rótulo. */
async function guardarMidia(db: any, m: Record<string, any>): Promise<string | null> {
  const tipo = String(m?.type ?? "");
  const midia = (TIPOS_MIDIA as readonly string[]).includes(tipo) ? m[tipo] : null;
  if (!midia?.link) return null;
  try {
    const { bytes, tipo: mime } = await baixarMidia(String(midia.link));
    const ext = (String(midia.filename ?? "").match(/\.([a-z0-9]{1,5})$/i)?.[1] ?? String(midia.mime_type ?? mime).split("/")[1]?.split(";")[0] ?? "bin").toLowerCase();
    const id = String(m.wamid ?? m.id ?? Date.now()).replace(/[^A-Za-z0-9]/g, "").slice(-40);
    const caminho = `${String(m.from ?? "sem-numero").replace(/\D/g, "")}/${new Date().toISOString().slice(0, 10)}-${id}.${ext}`;
    const { error } = await db.storage.from("whatsapp-midia").upload(caminho, bytes, { contentType: String(midia.mime_type ?? mime), upsert: true });
    if (error) throw new Error(error.message);
    return caminho;
  } catch (err) {
    console.error("[whatsapp-ycloud] mídia não guardada", err instanceof Error ? err.message : err);
    return null;
  }
}

function horaBrasilia() {
  return (new Date().getUTCHours() + 21) % 24;
}

export const Route = createFileRoute("/api/public/hooks/whatsapp-ycloud")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const corpo = await request.text();
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const db = supabaseAdmin as any;
        const s = await segredo(db);
        if (!s || !assinaturaYcloudValida(corpo, request.headers.get("YCloud-Signature"), s)) {
          segredoCache = null; // segredo pode ter sido trocado agora
          return new Response("Assinatura inválida.", { status: 401 });
        }

        let ev: Record<string, any>;
        try {
          ev = JSON.parse(corpo);
        } catch {
          return Response.json({ ok: true, ignorado: "json" });
        }
        const nosso = numeroOficial()?.replace(/\D/g, "") ?? null;

        try {
          if (ev.type === "whatsapp.inbound_message.received") {
            const m = ev.whatsappInboundMessage ?? {};
            if (nosso && m.to && String(m.to).replace(/\D/g, "") !== nosso) return Response.json({ ok: true, ignorado: "outro número" });
            const arquivo = await guardarMidia(db, m);
            const { data, error } = await db.rpc("auto_whatsapp_recebido", {
              p_telefone: String(m.from ?? ""),
              p_nome: m.customerProfile?.name ?? null,
              p_texto: textoDaMensagem(m) + (arquivo ? ` (arquivo: whatsapp-midia/${arquivo})` : ""),
              p_msg_id: String(m.wamid ?? m.id ?? ev.id),
            });
            if (error) throw new Error(error.message);
            const h = horaBrasilia();
            if (!(data as { repetida?: boolean })?.repetida && h >= 8 && h < 21) {
              // Acorda o Copiloto (assíncrono, pelo banco) para propor a resposta em minutos
              await db.rpc("call_site_hook", { path: "/api/public/hooks/agentes", body: { agente: "copiloto", lote: 3 } });
            }
            return Response.json({ ok: true, tipo: "recebida", resultado: data });
          }

          if (ev.type === "whatsapp.smb.message.echoes") {
            const m = ev.whatsappMessage ?? {};
            const para = String(m.to ?? m.recipient ?? "");
            if (!para) return Response.json({ ok: true, ignorado: "sem destinatário" });
            const { data, error } = await db.rpc("crm_whatsapp_eco", {
              p_telefone: para,
              p_texto: textoDaMensagem(m),
              p_msg_id: String(m.wamid ?? m.id ?? ev.id),
              p_nome: null,
            });
            if (error) throw new Error(error.message);
            return Response.json({ ok: true, tipo: "eco", resultado: data });
          }

          if (ev.type === "whatsapp.message.updated") {
            const m = ev.whatsappMessage ?? {};
            if (m.status === "failed") {
              // A ação aprovada que gerou esta mensagem volta para Aprovações com o motivo
              await db.rpc("crm_whatsapp_falhou", {
                p_ids: [m.id, m.wamid].filter(Boolean).map(String),
                p_motivo: String(m.errorMessage ?? m.errorCode ?? "falha").slice(0, 300),
              });
              await db.rpc("crm_notificar", {
                p_tipo: "whatsapp",
                p_titulo: "WhatsApp: mensagem não entregue",
                p_corpo: `Para ${m.to ?? "?"}: ${String(m.errorMessage ?? m.errorCode ?? "falha").slice(0, 300)}`,
                p_url: "/aprovacoes",
                p_publico: "admin",
                p_user: null,
                p_urgente: false,
                p_chave: `wa-falha:${m.id ?? ev.id}`,
                p_dados: {},
              });
            }
            return Response.json({ ok: true, tipo: "status" });
          }
        } catch (err) {
          console.error("[whatsapp-ycloud] falhou", err instanceof Error ? err.message : err);
          // 500 faz a YCloud reenviar; a gravação é idempotente
          return Response.json({ ok: false }, { status: 500 });
        }
        return Response.json({ ok: true, ignorado: ev.type ?? null });
      },
    },
  },
});
