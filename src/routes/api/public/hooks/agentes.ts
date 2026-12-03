import { createFileRoute } from "@tanstack/react-router";

import { cronUnauthorized, readJson } from "@/lib/cron-auth.server";

/* Rotinas dos agentes comerciais (pg_cron → call_site_hook). Nenhuma envia mensagem: todas
   gravam propostas na fila de aprovação do CRM ou avisos para a equipe.
   Corpo: {"agente": "followup" | "copiloto" | "posvenda" | "vespera" | "prospeccao", "lote": n} */

async function handle(request: Request) {
  const denied = await cronUnauthorized(request);
  if (denied) return denied;
  const url = new URL(request.url);
  const body = await readJson<{ agente?: string; lote?: number }>(request).catch(() => ({}) as { agente?: string; lote?: number });
  const agente = body.agente ?? url.searchParams.get("agente") ?? "";
  const lote = body.lote ?? (Number(url.searchParams.get("lote")) || undefined);
  try {
    const m = await import("@/lib/agentes/fila.server");
    const resultado =
      agente === "followup"
        ? await m.agenteFollowup({ lote })
        : agente === "copiloto"
          ? await m.agenteCopiloto({ lote })
          : agente === "posvenda"
            ? await m.agentePosvenda({ lote })
            : agente === "vespera"
              ? await m.agenteVespera()
              : agente === "prospeccao"
                ? await m.agenteProspeccao({ lote })
                : null;
    if (!resultado) return Response.json({ ok: false, error: "agente desconhecido" }, { status: 400 });
    return Response.json({ ok: true, agente, resultado });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[agentes:${agente}] falhou`, message);
    return Response.json({ ok: false, agente, error: message }, { status: 500 });
  }
}

export const Route = createFileRoute("/api/public/hooks/agentes")({
  server: {
    handlers: { GET: ({ request }) => handle(request), POST: ({ request }) => handle(request) },
  },
});
