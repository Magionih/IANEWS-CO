import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "crypto";

import { asaasWebhookToken } from "@/lib/asaas.server";
import { capiCompraPalco } from "@/lib/meta-capi.server";

/* Webhook do Asaas (um só para a conta). Confere o cabeçalho asaas-access-token.
   - Cobrança do Palco: marca a inscrição como paga; o gatilho palco_inscricao_status leva o negócio para Confirmado.
   - Link de pagamento do CRM (contratos do Agente de Fechamento): dá baixa em auto_pagamentos; o gatilho
     auto_pagamento_baixa marca o negócio como pago, abre a nota fiscal e avisa o Henrique. */

function igual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const PAGOS = new Set(["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED"]);
const UUID = /^[0-9a-f-]{36}$/i;

export const Route = createFileRoute("/api/public/hooks/asaas")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const esperado = asaasWebhookToken();
        const recebido = request.headers.get("asaas-access-token") ?? "";
        if (!esperado || !igual(recebido, esperado)) return Response.json({ ok: false }, { status: 401 });

        const body = (await request.json().catch(() => ({}))) as { event?: string; payment?: Record<string, any> };
        const p = body.payment ?? {};
        const ref = String(p.externalReference ?? "");
        if (!body.event) return Response.json({ ok: true, ignorado: true });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const db = supabaseAdmin as any;
        const agora = new Date().toISOString();

        // Não é inscrição do Palco: tenta os links de pagamento do CRM (referência = auto_pagamentos.id ou id do link)
        const palco = UUID.test(ref)
          ? (await db.from("palco_inscricoes").select("id").eq("id", ref).maybeSingle()).data
          : null;
        if (!palco) {
          if (!UUID.test(ref) && !p.paymentLink) return Response.json({ ok: true, ignorado: true });
          try {
            const { baixarPagamentoCrm } = await import("@/lib/agentes/fechamento.server");
            return Response.json(await baixarPagamentoCrm(body.event, p));
          } catch (err) {
            console.error("[asaas] baixa do CRM falhou", err instanceof Error ? err.message : err);
            return Response.json({ ok: false }, { status: 500 });
          }
        }

        if (PAGOS.has(body.event)) {
          await db
            .from("palco_inscricoes")
            .update({ status: "pago", pago_em: agora, pagamento_atualizado_em: agora, asaas_payment_id: p.id ?? null })
            .eq("id", ref)
            .neq("status", "pago");
          await capiCompraPalco(db, ref);
        } else if (body.event === "PAYMENT_REFUNDED") {
          await db.from("palco_inscricoes").update({ status: "cancelado", pagamento_atualizado_em: agora }).eq("id", ref);
        } else {
          await db.from("palco_inscricoes").update({ pagamento_atualizado_em: agora }).eq("id", ref);
        }
        return Response.json({ ok: true });
      },
    },
  },
});
