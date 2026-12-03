import { createFileRoute } from "@tanstack/react-router";

import { cronUnauthorized, readJson } from "@/lib/cron-auth.server";

/* Agente de Fechamento: o banco chama esta rota (call_site_hook) quando o Henrique aprova um contrato
   no CRM. Cria os links de pagamento no Asaas e o cartão de envio na fila de Aprovações.
   Corpo: {"contrato_id": "<uuid>"} */

const UUID = /^[0-9a-f-]{36}$/i;

async function handle(request: Request) {
  const denied = await cronUnauthorized(request);
  if (denied) return denied;
  const body = await readJson<{ contrato_id?: string }>(request).catch(() => ({}) as { contrato_id?: string });
  const id = body.contrato_id ?? new URL(request.url).searchParams.get("contrato_id") ?? "";
  if (!UUID.test(id)) return Response.json({ ok: false, error: "contrato_id inválido" }, { status: 400 });
  try {
    const { prepararContrato } = await import("@/lib/agentes/fechamento.server");
    return Response.json(await prepararContrato(id));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[fechamento] falhou", message);
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}

export const Route = createFileRoute("/api/public/hooks/fechamento")({
  server: {
    handlers: { POST: ({ request }) => handle(request) },
  },
});
